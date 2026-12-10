# 智己 Agent

智己 Agent runs Pydantic AI with native capabilities and toolsets. Module
configuration and session state are JSON data; infrastructure services and
operation resources have explicit owners.

In the sandbox, `zhiji-agent config prompt pull` exports the raw system prompt to
`./.zhiji_conf/prompt.md`; `zhiji-agent config prompt push` saves local edits to the
current account's build draft. Only later requests built from that draft use
the saved prompt. See the runtime documentation for access rules and stdin usage.

Console operators can opt in to [one-time approvals for local workspace files](docs/dify-agent/guide/index.md#approve-one-host-workspace-operation).

See [runtime documentation](docs/dify-agent/index.md) and the
[operations guide](docs/dify-agent/guide/index.md). Run `make docs` to build docs.
