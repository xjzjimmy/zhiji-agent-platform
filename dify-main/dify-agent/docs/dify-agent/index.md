# 智己 Agent runtime

Dify Agent hosts native Pydantic AI runs behind FastAPI. Implementations remain
under `src/dify_agent`; there is no separate agent composition framework.

Each module declares Pydantic `Config`, `State`, and exactly one native
`Capability` or `Toolset`. The server registry maps a name to a module. Names
identify configuration, state and instances; aliases can use the same module
with independent state. New instances are created for every run.

`ctx.deps.layers[name]` contains JSON `config` and `state`. Config is read-only
within a run and comes from the current request. State belongs to its module;
validated models are copies, so mutations require explicit
`entry["state"] = state.model_dump(mode="json")` writeback. Stateful tools that
read and modify across awaits execute sequentially.

`deps.services` borrows lifespan clients and server settings. `deps.resources`
holds operation leases, shell sessions, temporary credentials and the current
turn's optional REA dependency notice. The notice is never a grant. The
capability that acquires a resource releases it in `wrap_run` using `finally`,
including failures and cancellation. The API owns durable Binding/Workspace
retirement and saves snapshots in the owning session.

Registered production names are `agent_soul_prompt`, `workflow_node_job_prompt`,
`workflow_user_prompt`, `agent_app_user_prompt`, `execution_context`, `runtime`,
`shell`, `config`, `history`, `llm`, `tools`, `core_tools`, `global_memory`, `knowledge`, `output`, `read_media`,
plus `prompt` and `user_prompt` convenience names. HTTP input cannot supply an
import path. Cross-module references live in Config, for example
`execution_context`, `runtime`, and `shell`; the loader validates their targets
before I/O. Instruction ordering is unspecified. Native capability ordering
preserves Runtime → Shell → Config resource scopes.

When the [REA package reader](../../../../ops/rea-dependencies/README.md) is
configured, an authorized REA chat can ask to install its pinned dependencies
after a missing-provider result from the API. Only a standalone command from
the same signed-in account and conversation can consume the private ticket.
Successful installation retries the original package summary once.

An enabled Local runtime requires a nonblank deployment auth token matching
shellctl. When shellctl path isolation is enabled, Landlock setup errors abort
the job before its user script executes. Deployment settings may explicitly
disable path isolation. See the [operations guide](guide/index.md) for setup.

Model, output type, current user content and initial history use explicit runner
assembly and native Agent arguments. Knowledge eager results stay in the user
role through a native model-request hook. Tool dispatch, instructions and
capability hooks use native Pydantic AI interfaces.

Published Agent workbench chats load the signed-in account's saved memory for the
current workspace. The user can ask the Agent to remember or forget a note. Saved
notes are available across conversations and Agents in that workspace. The runtime
fetches the notes at the start of each run and uses them as temporary instructions.

`read_media` attaches image, audio, video or document content only when the model
explicitly calls it with a Dify `file` mapping or a workspace `path`. Tool media
outputs expose copyable handles in text. The LLM config's `supported_modalities`
declares `vision`, `audio`, `video` and/or `document`; an omitted or empty list
disables attachment. Authoritative download-request metadata controls format,
access and size checks. Runtime messages contain URLs or managed references;
managed files are resolved at the API model gateway. Remote URLs pass through
unchanged. Unsupported/inaccessible files become text observations, and a
provider content rejection before the first chunk retries once with text.
Only the latest four attachments remain active within a run; historical
attachments become locator-bearing text when the next run loads history,
including when the model or enabled modules change.

For an explicitly configured Console account, the shell layer can handle
[read-only directory grants](guide/index.md#authorize-a-read-only-directory-in-chat).
It accepts a grant or revocation only from the current user message. Text turns
that require manual workspace approval return a notice immediately. Three
matching non-retryable unavailability failures from a tool in a workspace-enabled
turn stop further attempts and return an explanation.

The sandbox's installed `zhiji-agent` CLI can read the saved Agent Soul system
prompt with `zhiji-agent config prompt pull [--to PATH]`. It writes UTF-8 text to
`./.zhiji_conf/prompt.md` by default and prints the file's absolute path. The text
includes raw, unexpanded mention markers; whitespace and line endings are preserved.
The prompt is fetched separately and is not included in the config manifest.

To persist an edit, use `zhiji-agent config prompt push [PATH|-]`. Omitting PATH
reads the default file; `-` reads stdin. Push fully replaces the prompt and prints
`{"prompt": "saved text"}` as JSON. Empty text clears it. A missing file, invalid
UTF-8, missing prompt field, or JSON null is an error. Local edits alone do not
change Agent configuration.

Authenticated `GET/PUT /agent-stub/config/prompt` exchange `{"prompt": "raw text"}`
with `GET/PUT /inner/api/agent-config/<agent_id>/prompt`. The Stub derives tenant,
agent, user, and version scope solely from the signed execution context. Reads
follow snapshot, shared-draft, and personal build-draft access rules. Writes are
allowed only to the current account's build draft and only replace
`AgentSoulConfig.prompt.system_prompt`. Later requests built from that draft use
the saved prompt and resolve its mentions; already-built requests keep their
prompt. Draft merge and publication retain their existing lifecycle.

See [run lifecycle](concepts/run-lifecycle/index.md),
[resources](concepts/runtime-resources/index.md), and the
[operations guide](guide/index.md).
