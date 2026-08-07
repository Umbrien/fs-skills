# `@fs-skills/runtime`

A host-neutral filesystem request queue that turns one portable `PROMPT.md`
into an agent-backed service. Business applications publish JSON input, a host
scheduler invokes any stdin/stdout agent CLI, and clients read versioned JSON
responses. The runtime knows nothing about Nouter, skill-state, or any other
domain protocol.

## Runtime root

```text
<runtime-root>/
├── PROMPT.md
├── .runtime.lock
└── requests/
    ├── pending/<request-id>/request.json
    ├── running/<request-id>/{request.json,run.json}
    ├── completed/<request-id>/{request.json,run.json,response.json}
    └── failed/<request-id>/{request.json,run.json,error.json}
```

A root lease serializes execution. Moving a whole request directory is the
durable claim. A crash leaves visible `running` work; `retry` creates a new
request ID while preserving `operationId` for external idempotency. The agent
starts in a fresh temporary directory, receives the current request plus at
most 512 KiB of recent completed history over stdin, and never receives the
runtime-root path.

Keep the runtime root outside paths writable by the agent. The host owns the
agent executable, model, authentication, permissions, sandbox, timeout, and
scheduler. The command after `--` is spawned directly without a shell.

## CLI

```sh
fs-agent-runtime init --root /srv/workflow --prompt ./PROMPT.md
fs-agent-runtime send --root /srv/workflow --input ./input.json
fs-agent-runtime run --root /srv/workflow -- codex exec --ephemeral --sandbox workspace-write -
fs-agent-runtime list --root /srv/workflow
fs-agent-runtime retry --root /srv/workflow --id <request-uuid>
```

`run` processes the oldest pending request and exits, making it suitable for
cron, systemd, launchd, container jobs, or another host scheduler. Claude Code
can be used with `-- claude -p --no-session-persistence --permission-mode
acceptEdits`.

All files use `formatVersion: 1`, canonical UUIDs, UTC RFC 3339 timestamps, and
JSON values. Successful stdout is preserved as JSON when parseable and as a
string otherwise. Requests and stdout are capped at 1 MiB, stderr at 64 KiB,
and the default agent timeout is 15 minutes.

The package deliberately does not provide a watcher, scheduler installer,
provider SDK, database, workflow DAG, model session, transcription, or hidden
memory. Domain protocols remain separate consumers.
