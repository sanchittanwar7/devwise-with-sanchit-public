# A2A V3 · Coding, review, and debug

Three Python processes expose Agent Cards and JSON-RPC endpoints with the official
[A2A Python SDK 1.4.0](https://github.com/a2aproject/a2a-python/releases/tag/v1.4.0)
and the [A2A 1.0 protocol](https://a2a-protocol.org/v1.0.0/specification/).

| Agent | Model default | Local port |
| --- | --- | --- |
| Coding | OpenAI GPT-4.1 mini | 8001 |
| Review | Anthropic Claude Sonnet 5.5 | 8002 |
| Debug | Google Gemini 3.8 Flash | 8003 |

GPT receives one native function definition per discovered text skill. It can
answer directly, call either specialist, or use one specialist's result to
decide what to ask next. The CLI talks to the coding agent over A2A, and the
coding agent calls peers over A2A as GPT requests them.

## Run the mock demo

From `15-a2a/demo`, using Python 3.11 or newer:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
```

Run each agent in its own terminal from the same directory and virtual environment:

```bash
python server.py review
python server.py debug
python server.py coding
```

In a fourth terminal, send one or more tasks:

```bash
python cli.py demo:direct
python cli.py demo:review
python cli.py demo:debug
python cli.py demo:full
```

The paths are direct, review only, debug only, and review → debug → review.
`demo:full` catches the empty-list bug in a Python average function and returns
the corrected code. Watch the coding server logs for discovered skills and
delegation decisions. Mock mode uses scripted model responses with real Agent
Card discovery and JSON-RPC traffic. It needs no provider keys.

```bash
curl -s http://127.0.0.1:8002/.well-known/agent-card.json
```

## Run with live models

Set `MOCK_MODE=0` in `.env`, populate `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, and
`GEMINI_API_KEY`, and restart all three servers. Each server uses its provider's
key. Set the corresponding `*_MODEL` variable if your account uses another
model ID. The coding model must support strict function tools on the OpenAI
[Chat Completions API](https://developers.openai.com/api/docs/api-reference/chat/create).

```bash
python cli.py "Write an average(xs) function that returns 0 for empty lists. Ask for a review if it helps."
python cli.py "Diagnose why sum(xs) / len(xs) fails for an empty list."
```

Use `python cli.py -` to send a multiline prompt from standard input. Live
delegation paths vary with the task and the model's decisions. Agents work with
text and do not execute the supplied code.

## Discovery and limits

- Set `A2A_TRUSTED_AGENTS` to comma-separated `alias=JSON_RPC_URL` pairs. The
  coding agent fetches each card from the configured URL's origin at
  `/.well-known/agent-card.json`. It registers up to four text skills per card.
  Adding a compatible peer or skill changes the available live GPT tools on
  the next request. A blank list disables discovery. For a local port override,
  use `server.py ROLE --port PORT` and update the corresponding configured URL.
- The card must advertise the configured JSON-RPC URL exactly, including its
  path. HTTP is accepted on loopback and other hosts require HTTPS. Peer
  requests use no redirects or environment proxies. This demo trusts the
  configured host operators and uses normal HTTPS certificate validation for
  remote peers. Its own servers listen on loopback without authentication.
- Each tool accepts a single `task` string. The harness selects the endpoint
  and skill ID from its registry and includes the ID as the optional
  `devwise.skill_id` message metadata. A remote agent can use the metadata for
  routing or respond to the task text. The demo expects a synchronous text
  message or a completed task with text.
- `A2A_MAX_CALLS` defaults to three attempts per request, including invalid calls.
  At the limit, GPT gets one final turn with no delegation tools. Discovery,
  each peer call, each model turn and the overall server request have separate
  deadlines in `.env.example`. Unavailable cards are skipped, and failed peer
  calls return a tool error to GPT. The demo sends only the task text the model
  selects to each trusted peer, where that peer may forward it to its provider.

## Tests

```bash
python -m unittest discover -s tests -v
```

The tests use real SDK JSON-RPC encoding and routing in process, with simulated
provider replies and transport failures. They cover the four mock paths, a
previously unknown card skill, endpoint and redirect checks, timeout handling
and the delegation budget.
