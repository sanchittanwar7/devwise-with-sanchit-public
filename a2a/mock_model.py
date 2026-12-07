import json

from a2a_client import tool_name
from config import SKILL_IDS

BUGGY = "def average(xs):\n    return sum(xs) / len(xs)"
FIXED = "def average(xs):\n    return sum(xs) / len(xs) if xs else 0"
REQUIREMENT = "The average function must return 0 for an empty list."


class MockModel:
    """Scripted model turns for the four key-free examples."""

    def __init__(self, role: str):
        self.role = role

    async def coding_turn(self, http, messages: list, tools: list) -> dict:
        scenario = messages[1]["content"].strip().lower()
        results = [json.loads(item["content"]) for item in messages if item["role"] == "tool"]
        if scenario == "demo:direct":
            return {"role": "assistant", "content": "print('Hello, world!')"}
        plans = {
            "demo:review": ("review",),
            "demo:debug": ("debug",),
            "demo:full": ("review", "debug", "review"),
        }
        if scenario not in plans:
            return {"role": "assistant", "content": "Try demo:direct, demo:review, demo:debug, or demo:full."}

        plan = plans[scenario]
        if results and not results[-1]["ok"]:
            return {"role": "assistant", "content": f"Mock delegation ended: {results[-1]['error']}"}
        if len(results) == len(plan):
            text = results[-1]["result"]
            if scenario == "demo:full":
                text = f"```python\n{results[1]['result']}\n```\n\nClaude mock review: {text}"
            return {"role": "assistant", "content": text}

        role = plan[len(results)]
        name = tool_name(role, SKILL_IDS[role])
        if name not in {tool["function"]["name"] for tool in tools}:
            return {"role": "assistant", "content": f"Mock delegation ended before the {role} step."}
        code = results[1]["result"] if len(results) == 2 else BUGGY
        task = f"{REQUIREMENT}\n\n```python\n{code}\n```"
        if len(results) == 1:
            task += f"\n\nReview finding: {results[0]['result']}"
        return {
            "role": "assistant",
            "content": None,
            "tool_calls": [{
                "id": f"mock_call_{len(results) + 1}",
                "type": "function",
                "function": {"name": name, "arguments": json.dumps({"task": task})},
            }],
        }

    async def specialist(self, http, system: str, prompt: str) -> str:
        if self.role == "debug":
            return FIXED
        if "if xs else 0" in prompt:
            return "Approved. Empty input returns 0."
        return "Needs changes. Empty input raises ZeroDivisionError."
