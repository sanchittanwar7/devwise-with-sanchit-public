import argparse
import asyncio
import os
import sys

import httpx
from a2a.utils.errors import A2AError

from a2a_client import PeerError, peer_http, resolve_card, send_text
from config import MAX_TEXT, PORTS, Settings, local_endpoint, trusted_endpoint


async def submit(prompt: str, endpoint: str, settings: Settings) -> str:
    async with peer_http() as http:
        card = await resolve_card(http, endpoint, settings.discovery_timeout)
        return await send_text(http, card, prompt, settings.request_timeout + 5)


def main() -> None:
    parser = argparse.ArgumentParser(description="Send a text task to the coding agent over A2A.")
    parser.add_argument("prompt", help="Use - to read the task from standard input.")
    args = parser.parse_args()
    prompt = sys.stdin.read(MAX_TEXT + 1) if args.prompt == "-" else args.prompt
    if not prompt.strip() or len(prompt) > MAX_TEXT:
        parser.error(f"Provide a task of 1 to {MAX_TEXT} characters.")
    try:
        settings = Settings.from_env()
        endpoint = trusted_endpoint(os.getenv("CODING_URL", local_endpoint(PORTS["coding"])))
        print(asyncio.run(submit(prompt.strip(), endpoint, settings)))
    except (ValueError, A2AError, httpx.HTTPError, PeerError, TimeoutError) as exc:
        parser.exit(1, f"A2A request failed ({type(exc).__name__}): {exc}\n")


if __name__ == "__main__":
    main()
