import asyncio
import hashlib
import logging
import re
from contextlib import aclosing
from dataclasses import dataclass

import httpx
from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_message_text, get_text_parts, new_text_message
from a2a.types import AgentCard, Role, SendMessageRequest, TaskState
from a2a.utils.errors import A2AError

from config import MAX_TEXT, SKILL_METADATA, TEXT, Peer

logger = logging.getLogger(__name__)


class PeerError(Exception):
    """An unavailable or incompatible A2A peer."""


def peer_http() -> httpx.AsyncClient:
    # Discovery and sends each have a wall-clock deadline.
    return httpx.AsyncClient(timeout=None, follow_redirects=False, trust_env=False)


async def resolve_card(http: httpx.AsyncClient, endpoint: str, timeout: float) -> AgentCard:
    origin = str(httpx.URL(endpoint).copy_with(path="/"))
    async with asyncio.timeout(timeout):
        card = await A2ACardResolver(httpx_client=http, base_url=origin).get_agent_card()
    for interface in card.supported_interfaces:
        if (
            interface.url == endpoint
            and interface.protocol_binding == "JSONRPC"
            and interface.protocol_version in {"1.0", "1.0.0"}
        ):
            # Give the SDK only the checked interface, even if the card prefers another one.
            del card.supported_interfaces[:]
            card.supported_interfaces.append(interface)
            return card
    raise PeerError("The card does not advertise the configured A2A 1.0 JSON-RPC endpoint.")


async def send_text(
    http: httpx.AsyncClient,
    card: AgentCard,
    prompt: str,
    timeout: float,
    skill_id: str = "",
) -> str:
    message = new_text_message(prompt, media_type=TEXT, role=Role.ROLE_USER)
    if skill_id:
        message.metadata.update({SKILL_METADATA: skill_id})
    config = ClientConfig(
        streaming=False, httpx_client=http, supported_protocol_bindings=["JSONRPC"],
        accepted_output_modes=[TEXT],
    )
    async with asyncio.timeout(timeout):
        client = await create_client(card, client_config=config)
        try:
            async with aclosing(client.send_message(SendMessageRequest(message=message))) as replies:
                async for reply in replies:
                    if reply.HasField("message"):
                        if text := get_message_text(reply.message).strip():
                            return text
                    if reply.HasField("task"):
                        task = reply.task
                        if task.status.state != TaskState.TASK_STATE_COMPLETED:
                            state = TaskState.Name(task.status.state)
                            raise PeerError(f"The peer returned {state}.")
                        text = "\n".join(
                            part for artifact in task.artifacts for part in get_text_parts(artifact.parts)
                        ).strip()
                        text = text or get_message_text(task.status.message).strip()
                        if text:
                            return text
        finally:
            await client.close()
    raise PeerError("The peer returned no text.")


def tool_name(alias: str, skill_id: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", skill_id.lower()).strip("_")[:23] or "skill"
    suffix = hashlib.blake2s(f"{alias}:{skill_id}".encode(), digest_size=4).hexdigest()
    return f"delegate_{alias}_{slug}_{suffix}"


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    peer: Peer
    card: AgentCard
    skill_id: str

    def definition(self) -> dict:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "strict": True,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "task": {
                            "type": "string",
                            "description": "A self-contained request with the relevant code and context.",
                        },
                    },
                    "required": ["task"],
                    "additionalProperties": False,
                },
            },
        }

    async def call(self, http: httpx.AsyncClient, prompt: str, timeout: float) -> str:
        result = await send_text(http, self.card, prompt, timeout, self.skill_id)
        if len(result) > MAX_TEXT:
            return result[:MAX_TEXT] + "\n[Peer response truncated]"
        return result


async def discover_tools(
    http: httpx.AsyncClient, peers: tuple[Peer, ...], timeout: float
) -> dict[str, Tool]:
    async def discover(peer: Peer) -> list[Tool]:
        try:
            card = await resolve_card(http, peer.endpoint, timeout)
        except (A2AError, httpx.HTTPError, PeerError, TimeoutError) as exc:
            logger.warning("Discovery skipped %s (%s)", peer.alias, type(exc).__name__)
            return []

        tools = {}
        for skill in card.skills:
            inputs = skill.input_modes or card.default_input_modes
            outputs = skill.output_modes or card.default_output_modes
            if not skill.id.strip() or len(skill.id) > 128 or not skill.description.strip():
                continue
            if not {TEXT, "text"}.intersection(inputs) or not {TEXT, "text"}.intersection(outputs):
                continue
            name = tool_name(peer.alias, skill.id)
            description = " ".join(f"{skill.name}. {skill.description}".split())[:400]
            tools.setdefault(name, Tool(name, description, peer, card, skill.id))
            if len(tools) == 4:
                break
        logger.info("Discovered %s: %s", peer.alias, ", ".join(tools) or "no text skills")
        return list(tools.values())

    groups = await asyncio.gather(*(discover(peer) for peer in peers))
    return {tool.name: tool for group in groups for tool in group}
