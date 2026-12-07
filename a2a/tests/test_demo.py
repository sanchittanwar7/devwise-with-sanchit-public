import asyncio
import json
import unittest
from dataclasses import replace
from functools import partial
from unittest.mock import patch

import httpx
from a2a.client.card_resolver import parse_agent_card
from a2a.utils.errors import A2AError

from a2a_client import discover_tools, peer_http, resolve_card, send_text, tool_name
from agents import coding_answer
from config import PORTS, RPC_PATH, SKILL_METADATA, Peer, Settings, local_endpoint, parse_peers
from models import LiveModel
from server import make_app

CODING, REVIEW, DEBUG = (local_endpoint(PORTS[role]) for role in PORTS)
SETTINGS = Settings(peers=(Peer("review", REVIEW), Peer("debug", DEBUG)))
CARD_PATH = "/.well-known/agent-card.json"


def card_data(endpoint: str, skill_id: str = "test-plan") -> dict:
    return {
        "name": "Test Specialist",
        "version": "1",
        "description": "Creates test plans.",
        "capabilities": {},
        "defaultInputModes": ["text/plain"],
        "defaultOutputModes": ["text/plain"],
        "supportedInterfaces": [
            {"url": endpoint, "protocolBinding": "JSONRPC", "protocolVersion": "1.0"},
        ],
        "skills": [{"id": skill_id, "name": "Test plan", "description": "Suggest edge cases."}],
    }


def call(name: str, arguments: dict, call_id: str = "call_1") -> dict:
    return {
        "id": call_id, "type": "function",
        "function": {"name": name, "arguments": json.dumps(arguments)},
    }


def reply(request: httpx.Request, text: str) -> httpx.Response:
    return httpx.Response(200, json={
        "jsonrpc": "2.0",
        "id": json.loads(request.content)["id"],
        "result": {
            "message": {
                "messageId": "reply-1", "role": "ROLE_AGENT", "parts": [{"text": text}],
            },
        },
    })


class TransportTests(unittest.IsolatedAsyncioTestCase):
    async def test_all_mock_paths_with_sdk_routes(self):
        apps = {
            port: httpx.ASGITransport(app=make_app(role, SETTINGS, port))
            for role, port in PORTS.items()
        }
        rpc_calls = []

        async def route(request: httpx.Request):
            port = request.url.port
            if request.method == "POST":
                payload = json.loads(request.content)
                self.assertEqual(payload["method"], "SendMessage")
                self.assertEqual(request.url.path, RPC_PATH)
                metadata = payload["params"]["message"].get("metadata", {})
                rpc_calls.append((port, metadata.get(SKILL_METADATA)))
            return await apps[port].handle_async_request(request)

        def client():
            return httpx.AsyncClient(transport=httpx.MockTransport(route))

        cases = [
            ("demo:direct", "Hello, world!", []),
            ("demo:review", "ZeroDivisionError", [(8002, "code-review")]),
            ("demo:debug", "if xs else 0", [(8003, "debug-code")]),
            ("demo:full", "Approved", [(8002, "code-review"), (8003, "debug-code"), (8002, "code-review")]),
        ]
        for prompt, expected, delegations in cases:
            with self.subTest(prompt=prompt), patch("server.peer_http", client):
                rpc_calls.clear()
                async with client() as http:
                    card = await resolve_card(http, CODING, 1)
                    result = await send_text(http, card, prompt, 1)
                self.assertIn(expected, result)
                self.assertEqual(rpc_calls, [(8001, None), *delegations])

    async def test_discovery_rejects_redirect_and_endpoint_mismatch(self):
        seen = []

        def route(request: httpx.Request):
            seen.append(str(request.url))
            if request.url.port == 8002:
                return httpx.Response(307, headers={"Location": "https://elsewhere.example/card"})
            return httpx.Response(200, json=card_data(DEBUG + "/other"))

        async with httpx.AsyncClient(transport=httpx.MockTransport(route)) as http:
            self.assertEqual(await discover_tools(http, SETTINGS.peers, 1), {})
        self.assertCountEqual(seen, [f"http://127.0.0.1:{port}{CARD_PATH}" for port in (8002, 8003)])

    async def test_only_pinned_interface_can_receive_rpc(self):
        seen = []
        card = card_data(REVIEW)
        card["supportedInterfaces"].insert(0, {
            "url": "https://elsewhere.example/jsonrpc", "protocolBinding": "JSONRPC",
            "protocolVersion": "1.0",
        })

        def route(request: httpx.Request):
            seen.append(str(request.url))
            if request.method == "GET":
                return httpx.Response(200, json=card)
            return reply(request, "pinned")

        async with httpx.AsyncClient(transport=httpx.MockTransport(route)) as http:
            resolved = await resolve_card(http, REVIEW, 1)
            self.assertEqual(await send_text(http, resolved, "check", 1), "pinned")
        self.assertEqual(seen, ["http://127.0.0.1:8002" + CARD_PATH, REVIEW])

    async def test_rpc_redirect_is_not_followed(self):
        seen = []

        def route(request: httpx.Request):
            seen.append(str(request.url))
            return httpx.Response(307, headers={"Location": "https://elsewhere.example/rpc"})

        make_client = partial(httpx.AsyncClient, transport=httpx.MockTransport(route))
        with patch("a2a_client.httpx.AsyncClient", side_effect=make_client) as factory:
            async with peer_http() as http:
                with self.assertRaises(A2AError):
                    await send_text(http, parse_agent_card(card_data(REVIEW)), "review", 1)
            self.assertFalse(factory.call_args.kwargs["trust_env"])
            self.assertIsNone(factory.call_args.kwargs["timeout"])
        self.assertEqual(seen, [REVIEW])

    async def test_discovery_deadline(self):
        async def slow_card(request: httpx.Request):
            await asyncio.Event().wait()

        async with httpx.AsyncClient(transport=httpx.MockTransport(slow_card)) as http:
            self.assertEqual(await discover_tools(http, SETTINGS.peers, 0.01), {})

    async def test_server_enforces_overall_deadline(self):
        async def slow_provider(*args):
            await asyncio.Event().wait()

        settings = replace(SETTINGS, request_timeout=0.01)
        with (
            patch("server.MockModel.specialist", side_effect=slow_provider),
            self.assertLogs("a2a", level="WARNING"),
        ):
            app = make_app("review", settings, 8002)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app)) as http:
                card = await resolve_card(http, REVIEW, 1)
                with self.assertRaisesRegex(A2AError, "exceeded its time limit"):
                    await send_text(http, card, "review", 1)


class OrchestrationTests(unittest.IsolatedAsyncioTestCase):
    async def test_native_tools_are_derived_from_new_remote_skill(self):
        name = tool_name("quality", "test-plan")
        model_bodies = []
        peer_calls = []

        def provider(request: httpx.Request):
            self.assertEqual(str(request.url), "https://api.openai.com/v1/chat/completions")
            body = json.loads(request.content)
            model_bodies.append(body)
            if len(model_bodies) == 1:
                message = {"content": None, "tool_calls": [call(name, {"task": "Plan tests"})]}
                reason = "tool_calls"
            else:
                message, reason = {"content": "Test empty inputs."}, "stop"
            return httpx.Response(200, json={"choices": [{"message": message, "finish_reason": reason}]})

        def remote(request: httpx.Request):
            if request.method == "GET":
                return httpx.Response(200, json=card_data(REVIEW))
            peer_calls.append(json.loads(request.content)["params"]["message"])
            return reply(request, "Try empty inputs.")

        settings = replace(SETTINGS, peers=(Peer("quality", REVIEW),), max_calls=1)
        with patch.dict("os.environ", {"OPENAI_API_KEY": "test"}):
            model = LiveModel("coding")
        async with (
            httpx.AsyncClient(transport=httpx.MockTransport(provider)) as model_http,
            httpx.AsyncClient(transport=httpx.MockTransport(remote)) as a2a_http,
        ):
            result = await coding_answer("Test this function", model, model_http, a2a_http, settings)
        self.assertEqual(result, "Test empty inputs.")
        self.assertEqual(len(peer_calls), 1)
        self.assertEqual(peer_calls[0]["metadata"], {SKILL_METADATA: "test-plan"})
        self.assertEqual(peer_calls[0]["parts"][0]["text"], "Plan tests")
        starting = model_bodies[0]
        function = starting["tools"][0]["function"]
        self.assertEqual(function["name"], name)
        self.assertIn("Suggest edge cases.", function["description"])
        self.assertTrue(function["strict"])
        self.assertEqual(starting["tool_choice"], "auto")
        self.assertFalse(starting["parallel_tool_calls"])
        final = model_bodies[1]
        self.assertNotIn("tools", final)
        self.assertEqual(final["messages"][-1], {
            "role": "tool", "tool_call_id": "call_1",
            "content": json.dumps({"ok": True, "result": "Try empty inputs."}),
        })

    async def test_budget_counts_bad_calls_and_caps_batches(self):
        name = tool_name("review", "test-plan")
        attempts = []

        class BatchModel:
            async def coding_turn(self, http, messages, tools):
                if tools:
                    return {"role": "assistant", "tool_calls": [
                        call(name, {"task": "hello", "url": "https://elsewhere.example"}, "bad"),
                        call("unknown_tool", {"task": "hello"}, "unknown"),
                        call(name, {"task": "hello"}, "excess"),
                    ]}
                attempts.extend(json.loads(item["content"]) for item in messages if item["role"] == "tool")
                return {"role": "assistant", "content": "Finished with the available information."}

        def remote(request: httpx.Request):
            self.assertEqual(request.method, "GET")
            return httpx.Response(200, json=card_data(REVIEW))

        settings = replace(SETTINGS, peers=(Peer("review", REVIEW),), max_calls=2)
        async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as http:
            await coding_answer("hello", BatchModel(), http, http, settings)
        self.assertEqual(len(attempts), 3)
        self.assertIn("only a nonempty task string", attempts[0]["error"])
        self.assertIn("Unknown", attempts[1]["error"])
        self.assertIn("budget exhausted", attempts[2]["error"])

    async def test_peer_timeout_is_returned_to_model(self):
        class Model:
            async def coding_turn(self, http, messages, tools):
                if tools:
                    name = tools[0]["function"]["name"]
                    return {"role": "assistant", "tool_calls": [call(name, {"task": "check"})]}
                return {"role": "assistant", "content": json.loads(messages[-1]["content"])["error"]}

        async def remote(request: httpx.Request):
            if request.method == "GET":
                return httpx.Response(200, json=card_data(REVIEW))
            await asyncio.Event().wait()

        settings = replace(SETTINGS, peers=(Peer("review", REVIEW),), max_calls=1, peer_timeout=0.01)
        async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as http:
            result = await coding_answer("check", Model(), http, http, settings)
        self.assertIn("timed out", result)

    async def test_model_deadline(self):
        class SlowModel:
            async def coding_turn(self, http, messages, tools):
                await asyncio.Event().wait()

        settings = replace(SETTINGS, max_calls=0, model_timeout=0.01)
        async with httpx.AsyncClient() as http:
            with self.assertRaises(TimeoutError):
                await coding_answer("check", SlowModel(), http, http, settings)

    async def test_zero_budget_does_not_discover_peers(self):
        async def unexpected_network(request: httpx.Request):
            self.fail(f"Network calls are unexpected with zero budget: {request.url}")

        class DirectModel:
            async def coding_turn(self, http, messages, tools):
                return {"role": "assistant", "content": "Tools offered: " + str(len(tools))}

        settings = replace(SETTINGS, max_calls=0)
        async with httpx.AsyncClient(transport=httpx.MockTransport(unexpected_network)) as http:
            result = await coding_answer("check", DirectModel(), http, http, settings)
        self.assertEqual(result, "Tools offered: 0")


class SettingsTests(unittest.TestCase):
    def test_invalid_trusted_endpoints(self):
        for value in (
            "x=http://example.com/rpc",
            "x=https://user@example.com/rpc",
            "x=http://@127.0.0.1/rpc",
            "x=https://[bad-host/rpc",
            "x=https://example.com/rpc?next=host",
            "x=https://example.com/rpc#fragment",
            "x=https://example.com/a\\b",
            "x=https://example.com/rpc,x=https://example.net/rpc",
        ):
            with self.subTest(value=value), self.assertRaises(ValueError):
                parse_peers(value)
        self.assertEqual(parse_peers(""), ())
        self.assertEqual(parse_peers("x=https://example.com/rpc"), (Peer("x", "https://example.com/rpc"),))


class SpecialistModelTests(unittest.IsolatedAsyncioTestCase):
    async def test_claude_and_gemini_use_their_native_payloads(self):
        def provider(request: httpx.Request):
            body = json.loads(request.content)
            if request.url.host == "api.anthropic.com":
                self.assertEqual(request.url.path, "/v1/messages")
                self.assertEqual(request.headers["x-api-key"], "claude-test")
                self.assertEqual(body["system"], "Review code")
                self.assertEqual(body["messages"][0]["content"], "Check average")
                return httpx.Response(200, json={
                    "stop_reason": "end_turn", "content": [{"type": "text", "text": "Check empty input."}],
                })
            self.assertEqual(request.url.host, "generativelanguage.googleapis.com")
            self.assertEqual(request.url.path, "/v1beta/models/gemini-example:generateContent")
            self.assertEqual(request.headers["x-goog-api-key"], "gemini-test")
            self.assertEqual(body["systemInstruction"]["parts"][0]["text"], "Debug code")
            self.assertEqual(body["contents"][0]["parts"][0]["text"], "Fix average")
            return httpx.Response(200, json={"candidates": [{
                "finishReason": "STOP",
                "content": {"parts": [{"text": "Internal reasoning", "thought": True}, {"text": "Handle empty input."}]},
            }]})

        with patch.dict("os.environ", {
            "ANTHROPIC_API_KEY": "claude-test", "GEMINI_API_KEY": "gemini-test",
            "DEBUG_MODEL": "gemini-example",
        }):
            review, debug = LiveModel("review"), LiveModel("debug")
        async with httpx.AsyncClient(transport=httpx.MockTransport(provider)) as http:
            self.assertEqual(await review.specialist(http, "Review code", "Check average"), "Check empty input.")
            self.assertEqual(await debug.specialist(http, "Debug code", "Fix average"), "Handle empty input.")
