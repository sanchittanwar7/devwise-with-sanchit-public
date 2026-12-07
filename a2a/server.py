import argparse
import asyncio
import logging

import httpx
import uvicorn
from a2a.helpers import new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill
from a2a.utils.errors import InternalError, InvalidParamsError, UnsupportedOperationError
from starlette.applications import Starlette

from a2a_client import peer_http
from agents import PROMPTS, coding_answer
from config import (
    HOST, MAX_TEXT, PORTS, RPC_PATH, SKILL_IDS, SKILL_METADATA, TEXT, Settings, local_endpoint,
)
from mock_model import MockModel
from models import LiveModel, ModelError

SKILLS = {
    "coding": ("Write code", "Implement or explain small programming tasks."),
    "review": ("Review code", "Check supplied code for defects, edge cases and defensive fixes."),
    "debug": ("Debug code", "Diagnose application errors from supplied code and suggest a fix."),
}


class DemoExecutor(AgentExecutor):
    def __init__(self, role: str, settings: Settings):
        self.role = role
        self.settings = settings
        self.model = MockModel(role) if settings.mock else LiveModel(role)

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        prompt = context.get_user_input().strip()
        if not prompt or len(prompt) > MAX_TEXT:
            raise InvalidParamsError(message=f"Send a text prompt of 1 to {MAX_TEXT} characters.")
        skill = context.message.metadata.fields.get(SKILL_METADATA) if context.message else None
        if skill is not None and skill.string_value != SKILL_IDS[self.role]:
            raise InvalidParamsError(message="This agent does not advertise that skill.")

        try:
            async with asyncio.timeout(self.settings.request_timeout):
                async with httpx.AsyncClient(timeout=self.settings.model_timeout) as model_http:
                    if self.role == "coding":
                        async with peer_http() as a2a_http:
                            answer = await coding_answer(
                                prompt, self.model, model_http, a2a_http, self.settings,
                                allow_delegation=skill is None,
                            )
                    else:
                        async with asyncio.timeout(self.settings.model_timeout):
                            answer = await self.model.specialist(model_http, PROMPTS[self.role], prompt)
        except TimeoutError:
            raise InternalError(message="The agent exceeded its time limit.") from None
        except ModelError as exc:
            raise InternalError(message=str(exc)) from None
        await event_queue.enqueue_event(new_text_message(answer, media_type=TEXT))

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise UnsupportedOperationError(message="This agent returns a single synchronous reply.")


def make_app(role: str, settings: Settings, port: int) -> Starlette:
    name, description = SKILLS[role]
    card = AgentCard(
        name=f"{role.title()} Agent",
        description=description,
        version="3.0.0",
        capabilities=AgentCapabilities(streaming=False),
        supported_interfaces=[
            AgentInterface(url=local_endpoint(port), protocol_binding="JSONRPC", protocol_version="1.0"),
        ],
        default_input_modes=[TEXT],
        default_output_modes=[TEXT],
        skills=[AgentSkill(id=SKILL_IDS[role], name=name, description=description, tags=[role])],
    )
    handler = DefaultRequestHandler(
        agent_executor=DemoExecutor(role, settings),
        task_store=InMemoryTaskStore(),
        agent_card=card,
    )
    return Starlette(routes=[
        *create_agent_card_routes(card),
        *create_jsonrpc_routes(handler, rpc_url=RPC_PATH),
    ])


def main() -> None:
    parser = argparse.ArgumentParser(description="Run one of the three A2A demo agents.")
    parser.add_argument("role", choices=PORTS)
    parser.add_argument("--port", type=int, help="Override the role's default port.")
    args = parser.parse_args()
    port = PORTS[args.role] if args.port is None else args.port
    if not 1 <= port <= 65535:
        parser.error("Port must be between 1 and 65535.")
    try:
        settings = Settings.from_env()
        app = make_app(args.role, settings, port)
    except ValueError as exc:
        parser.error(str(exc))
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    logging.getLogger("a2a.client.card_resolver").setLevel(logging.WARNING)
    uvicorn.run(app, host=HOST, port=port)


if __name__ == "__main__":
    main()
