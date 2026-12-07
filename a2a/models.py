import os
import re

import httpx


DEFAULT_MODELS = {
    "coding": ("OPENAI_API_KEY", "gpt-4.1-mini"),
    "review": ("ANTHROPIC_API_KEY", "claude-sonnet-5-5"),
    "debug": ("GEMINI_API_KEY", "gemini-3.8-flash"),
}
MAX_OUTPUT_TOKENS = 4096


class ModelError(Exception):
    """A provider request failed or returned an unusable response."""


class LiveModel:
    def __init__(self, role: str):
        key_name, default_model = DEFAULT_MODELS[role]
        self.role = role
        self.api_key = os.getenv(key_name, "").strip()
        self.model = os.getenv(f"{role.upper()}_MODEL", default_model)
        if not self.api_key:
            raise ValueError(f"Set {key_name} for the {role} agent or use MOCK_MODE=1.")
        if not re.fullmatch(r"[A-Za-z0-9_.-]+", self.model):
            raise ValueError(f"Use a provider model ID in {role.upper()}_MODEL.")

    async def coding_turn(self, http: httpx.AsyncClient, messages: list, tools: list) -> dict:
        body = {
            "model": self.model,
            "messages": messages,
            "max_completion_tokens": MAX_OUTPUT_TOKENS,
        }
        if tools:
            body.update(tools=tools, tool_choice="auto", parallel_tool_calls=False)
        data = await self._post(
            http, "https://api.openai.com/v1/chat/completions",
            {"Authorization": f"Bearer {self.api_key}"}, body,
        )
        try:
            choice = data["choices"][0]
            message = choice["message"]
            if choice["finish_reason"] not in {"stop", "tool_calls"}:
                raise ModelError("GPT returned an incomplete answer.")
            return {
                "role": "assistant",
                "content": message.get("content"),
                **({"tool_calls": message["tool_calls"]} if message.get("tool_calls") else {}),
            }
        except (AttributeError, KeyError, IndexError, TypeError):
            raise ModelError("GPT returned an invalid response.") from None

    async def specialist(self, http: httpx.AsyncClient, system: str, prompt: str) -> str:
        try:
            if self.role == "review":
                data = await self._post(
                    http, "https://api.anthropic.com/v1/messages",
                    {"x-api-key": self.api_key, "anthropic-version": "2023-06-01"},
                    {
                        "model": self.model,
                        "max_tokens": MAX_OUTPUT_TOKENS,
                        "system": system,
                        "messages": [{"role": "user", "content": prompt}],
                    },
                )
                if data.get("stop_reason") != "end_turn":
                    raise ModelError("Claude returned an incomplete answer.")
                text = "\n".join(part["text"] for part in data["content"] if part["type"] == "text")
            else:
                data = await self._post(
                    http,
                    f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent",
                    {"x-goog-api-key": self.api_key},
                    {
                        "systemInstruction": {"parts": [{"text": system}]},
                        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                        "generationConfig": {"maxOutputTokens": MAX_OUTPUT_TOKENS},
                    },
                )
                candidate = data["candidates"][0]
                if candidate.get("finishReason") != "STOP":
                    raise ModelError("Gemini returned an incomplete answer.")
                text = "\n".join(
                    part.get("text", "") for part in candidate["content"]["parts"]
                    if not part.get("thought")
                )
        except (AttributeError, KeyError, IndexError, TypeError):
            raise ModelError("The specialist returned an invalid response.") from None
        if not text.strip():
            raise ModelError("The specialist returned no text.")
        return text

    async def _post(self, http: httpx.AsyncClient, url: str, headers: dict, body: dict) -> dict:
        try:
            response = await http.post(url, headers=headers, json=body)
            response.raise_for_status()
            data = response.json()
            if isinstance(data, dict):
                return data
        except httpx.HTTPStatusError as exc:
            raise ModelError(f"{self.role} provider returned HTTP {exc.response.status_code}.") from None
        except (httpx.RequestError, ValueError) as exc:
            raise ModelError(f"{self.role} provider request failed ({type(exc).__name__}).") from None
        raise ModelError(f"{self.role} provider returned an invalid response.")
