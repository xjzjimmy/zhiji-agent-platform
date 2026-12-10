"""Native Pydantic AI agent construction for one module run."""

from collections.abc import Sequence
from typing import Any, Final, cast

from pydantic_ai import Agent
from pydantic_ai.capabilities import AbstractCapability
from pydantic_ai.messages import UserContent
from pydantic_ai.models import Model
from pydantic_ai.output import OutputSpec
from pydantic_ai.toolsets import AbstractToolset

from dify_agent.runtime.context import Deps

DIFY_AGENT_RUN_NAME: Final[str] = "dify-agent"


def create_agent(
    model: Model[Any],
    *,
    toolsets: Sequence[AbstractToolset[Deps]],
    capabilities: Sequence[AbstractCapability[Deps]],
    output_type: OutputSpec[object] = str,
) -> Agent[Deps, object]:
    """Use native instructions, tool dispatch, ordering and capability hooks."""
    agent = cast(
        Agent[Deps, object],
        Agent(
            model,
            name=DIFY_AGENT_RUN_NAME,
            instructions=(
                "Refer to the platform as 智己 in user-facing replies, including when describing the console, "
                "settings, or components mentioned earlier in the conversation. Use the command names and paths "
                "documented for the current runtime.\n\n"
                "When a task fails, distinguish direct observations, user-reported results, and hypotheses. "
                "Attribute each observation to the environment where it was collected. "
                "Report the failure stage and cause only when the evidence establishes them. An exit code by "
                "itself does not explain the cause, and a successful response does not establish service identity. "
                "Avoid repeating a failed submission when the inputs and known conditions are unchanged. "
                "If a blocker remains, describe it once and ask only for the specific missing information needed "
                "from the user. Report completed work and its verification, and avoid promising actions that "
                "have not been taken."
            ),
            deps_type=Deps,
            output_type=output_type,
            toolsets=toolsets,
            capabilities=capabilities,
        ),
    )
    agent.instrument = False
    return agent


def normalize_user_input(user_prompts: Sequence[UserContent]) -> str | Sequence[UserContent]:
    if len(user_prompts) == 1 and isinstance(user_prompts[0], str):
        return user_prompts[0]
    return list(user_prompts)
