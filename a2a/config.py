import math
import os
import re
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from dotenv import load_dotenv

HOST = "127.0.0.1"
PORTS = {"coding": 8001, "review": 8002, "debug": 8003}
SKILL_IDS = {"coding": "write-code", "review": "code-review", "debug": "debug-code"}
RPC_PATH = "/a2a/jsonrpc"
TEXT = "text/plain"
SKILL_METADATA = "devwise.skill_id"
MAX_TEXT = 16_000


def local_endpoint(port: int) -> str:
    return f"http://{HOST}:{port}{RPC_PATH}"


def trusted_endpoint(value: str) -> str:
    # This is operator configuration. Cards must match the resulting URL exactly.
    if any(char.isspace() or ord(char) < 32 or char in "\\?#" for char in value):
        raise ValueError("An A2A endpoint must be an absolute URL without query or fragment.")
    try:
        url = httpx.URL(value)
    except httpx.InvalidURL as exc:
        raise ValueError("Invalid A2A endpoint URL.") from exc
    if not url.is_absolute_url or not url.host or "@" in urlsplit(value).netloc:
        raise ValueError("An A2A endpoint requires a host and must omit user credentials.")
    if url.scheme != "https" and not (
        url.scheme == "http" and url.host in {"127.0.0.1", "::1", "localhost"}
    ):
        raise ValueError("Use HTTPS for A2A endpoints outside loopback.")
    return str(url)


@dataclass(frozen=True)
class Peer:
    alias: str
    endpoint: str


def parse_peers(value: str) -> tuple[Peer, ...]:
    peers = []
    for entry in value.split(",") if value.strip() else ():
        alias, separator, endpoint = entry.strip().partition("=")
        if not separator or not re.fullmatch(r"[a-z][a-z0-9_]{0,19}", alias):
            raise ValueError("Use alias=URL pairs in A2A_TRUSTED_AGENTS.")
        peers.append(Peer(alias, trusted_endpoint(endpoint.strip())))
    if len(peers) > 8 or len({peer.alias for peer in peers}) != len(peers):
        raise ValueError("A2A_TRUSTED_AGENTS accepts up to eight distinct aliases.")
    return tuple(peers)


def seconds(name: str, default: float) -> float:
    value = float(os.getenv(name, str(default)))
    if not math.isfinite(value) or value <= 0:
        raise ValueError(f"{name} must be a finite positive number.")
    return value


@dataclass(frozen=True)
class Settings:
    mock: bool = True
    peers: tuple[Peer, ...] = ()
    max_calls: int = 3
    discovery_timeout: float = 3
    peer_timeout: float = 35
    model_timeout: float = 30
    request_timeout: float = 120

    @classmethod
    def from_env(cls) -> "Settings":
        load_dotenv(Path(__file__).with_name(".env"))
        mock = os.getenv("MOCK_MODE", "1")
        if mock not in {"0", "1"}:
            raise ValueError("MOCK_MODE must be 0 or 1.")
        max_calls = int(os.getenv("A2A_MAX_CALLS", "3"))
        if not 0 <= max_calls <= 8:
            raise ValueError("A2A_MAX_CALLS must be between 0 and 8.")
        default_peers = ",".join(
            f"{role}={local_endpoint(PORTS[role])}" for role in ("review", "debug")
        )
        return cls(
            mock=mock == "1",
            peers=parse_peers(os.getenv("A2A_TRUSTED_AGENTS", default_peers)),
            max_calls=max_calls,
            discovery_timeout=seconds("A2A_DISCOVERY_TIMEOUT", 3),
            peer_timeout=seconds("A2A_PEER_TIMEOUT", 35),
            model_timeout=seconds("A2A_MODEL_TIMEOUT", 30),
            request_timeout=seconds("A2A_REQUEST_TIMEOUT", 120),
        )
