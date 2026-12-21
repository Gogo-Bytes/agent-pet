# Codex CLI passive observation

Current path: native command hooks → protected activation → independently verified
macOS host identity → private mapper → Configurations/Application/Home/desktop.
Standalone setup pins the selected CLI. Selecting shared app-server delivery also pins the managed host resolved from the selected configuration. No CLI/daemon version pair is required. Preview lists the actual programs; restore uses only recorded paths (a legacy daemon-only receipt does not authorize a guessed standalone sibling). Live ancestry must match a pinned executable. A rejected sender is not evidence about any claimed session: no card state, command text or process path is published. Registering an optional hook does not guarantee delivery. New connections to the macOS desktop bundle use the expanded task profile. Discovery checks the signed file; the receiver checks the live host PID against the OpenAI signing requirement and rechecks process identity before accepting the event. Neither profile infers the client UI from the payload. Local desktop delivery was observed with project hooks in [#45](https://github.com/Gogo-Bytes/agent-pet/issues/45). Task priorities are in the [MVP entry](../../docs/MVP-EXECUTION-PLAN.md).

## Model requests

New CLI connections use the resolved host release to choose optional hooks.
[0.170](https://github.com/openai/codex/blob/rust-v0.170.0/codex-rs/hooks/src/events/model_request.rs)
lacks the request and attempt identity in
[0.171](https://github.com/openai/codex/blob/rust-v0.171.0/codex-rs/hooks/src/events/model_request.rs#L109-L134).
From 0.171 the plan adds `PreModelRequest` and `PostModelRequest` to the ten CLI events.
This does not change CLI admission. Ownership v1 keeps the reviewed event set across
restore and rebind. Ownership v2 records the expanded plan. To opt in on an old
connection, remove it, preview a new connection, then review the hooks in Codex.

Only root `sampling` can signal working. A verified request start with a new
turn ID can open that turn if no submit was delivered. An end cannot open a
turn in an existing session. Previous turn IDs stay retired. The mapper tracks
the highest attempt per request (up to 1024 request IDs per turn) and ignores stale
ends from earlier attempts. A matching end clears working. The connection shows
the request outcome, never a task verdict or an unread result. Root Interrupt takes
precedence. Stop or disconnect during an outstanding request leaves its result
unconfirmed. A missing end alone cannot establish failure. Native IDs, error details
and response content stay out of shared observations.

## Reply notifications

A [root Stop](https://github.com/openai/codex/blob/rust-v0.175.0/codex-rs/hooks/src/events/stop.rs#L21-L35)
for the current turn can produce a reply notification. The observer checks only whether
`last_assistant_message` is a nonempty string and sends a boolean. No text is forwarded.
The [turn can still continue](https://github.com/openai/codex/blob/rust-v0.175.0/codex-rs/core/src/session/turn.rs#L832-L889).
A new sampling request, tool result or matching interrupt clears the notification.
A submission alone preserves it. Repeated Stop events without observed intervening
activity share one notification. The 64 KiB input ceiling applies to the entire hook.
Older observers without the flag retain their prior behavior. To enable replies, remove
and re-add the connection after preview, review the rules in Codex and start a fresh session.

## Connection setup: scan once, never pick a program file

Main owns revalidatable installation discovery evidence, not an executable picker or
Renderer-supplied program path. The resolver survives preview cancellation while its
scan identity, entry/standalone layout and target remain valid. Preview and confirmation
recheck CLI/host paths and layout; this does not bind program inode identity or detect a
replacement at the same accepted path/layout, and is not binary attestation. A stale
scan/window, changed resolved program path/layout or proven target/hooks change requires
rescan. Hook-plan directory/file identity and bytes are checked before private setup and
again after asynchronous observer initialization; unreadable/uncertain failures are not
reported as proven stale evidence.

An existing unconfigured record continues read consent and exact hook preview, not just
“view configuration”. Custom-target preparation accepts only the opaque configuration ID;
Main binds it to the scan's captured target and rejects wrong-provider/removed/changed IDs.
It never substitutes the default target. Configured records restore validated saved
executable evidence without mandatory rescan or duplicate installation.

After a CLI upgrade, pause the connection and scan for the replacement. The preview shows
both the old and proposed programs. Cancellation keeps the old binding paused. Confirmation
rechecks the selected entry, host and owned hooks before replacing private binding and
activation records. It does not edit `hooks.json`. If the replacement needs different
hook registrations, remove the old connection and preview a fresh setup instead.

Automatic discovery targets CODEX_HOME (normally `~/.codex`). For a
[trusted project](https://learn.chatgpt.com/docs/hooks), manually select
the project's `.codex` directory to scope the rules to that project.
The shared app-server option requires a managed host in the selected configuration.

With a verified standalone CLI and the signed ChatGPT bundle, a single connection
can pin both paths and install one set of twelve task and lifecycle hooks.
Older session-only registrations keep their original scope. Each verified
program has independent session labels and numbering. The bundle can also run
from a terminal, so its signature alone cannot identify the client UI.

A signed bundled `SessionStart` with `source: fork` and no nonempty
`transcript_path` can generate a separate sequence of submits, sampling and
interrupts. The receiver excludes that ID for the verified host run before
counting sessions or publishing activity. This rule depends on receiving
the start first. A user fork with the same signals would also be excluded.
A fork with a transcript remains independent, regardless of duration. The
observer checks only the presence of a nonempty string, never decodes the
path and never opens the transcript.

Read consent permits only bounded target hooks.json (64KiB) and ancestor/program metadata;
separate confirmation appends only the planned event groups. The confirmation shows the selected program, the file to create or append to, and what the pet can observe with this host. The event list, redacted command placeholder and fixed timeout are not shown in this dialog; the underlying hook plan and its validation do not change. Neither existing
private hooks nor activation/token paths are sent to Renderer. Existing JSON values/unrelated bytes,
config.toml, login and shell remain unchanged. Codex's native `/hooks` trust review is
independent: Agent Pet does not write trust, run Codex or approve tasks.

`protected-json-file.ts` and `codex-user-hook.ts` reject duplicate keys, unsafe links/
permissions, pending writes, ambiguous or modified own references. Only complete unchanged
owned groups are withdrawn. `codex-registration-store.ts` keeps0700/0600 private state,
receipt and original-hook backup; writes compare the first receipt-validated bytes, never
adopt a concurrent edit as a new overwrite baseline. No full backup restore over user edits.
Unknown/partial files remain; shared-file rename is not external-editor CAS. A change found
before private setup creates no registration/runtime material. If evidence changes or setup
fails after initialization, observation stops but disabled registration/runtime evidence is
retained; rescan does not authorize cleanup or adoption of those residues.

`codex-connection.ts` owns explicit confirm/cancel/resume/pause/removal. Resume validates
original hooks, program and private materials; paused state persists. Exit stops observation,
not Agent. Removal preserves runtime material that already-loaded hooks may still use.
Main owns one-use plans/generations; Renderer gets no execution API or private activation.
Common preservation and authorization rules: [security boundaries](../../docs/SECURITY-BOUNDARIES.md).

## Startup and host identity

`native-hook-entry.ts` rereads the fixed private activation on every invocation; normal
startup needs no connection environment variables. `hook-runtime/private-activation.ts`
checks schema/provider/address,700/600/current owner, complete bounded ancestor metadata,
no-follow/nonblock, one link, size and before/after identity. Observer failure silently
exits0 without emitting hook decisions or interfering with Agent output.

`native-host.ts` validates the hook executable and exact host through at most16 ancestors,
UID/PID/birth time/full executable path and a second full-chain check. No process-list,
argv/env/cwd/transcript read or name-based match. Default daemon executable can differ
from the CLI: Main's `codex-executable.ts` resolves the fixed version's packages/app-server-daemon
entry and bounded legacy layout metadata, never background log bodies. Upgrade/path
mismatch requires revalidation, not accepting an arbitrary “codex” process.

`native-receiver.ts` authenticates loopback route/headers/authority and bounded input,
with 16 peers/queued checks and a 1500 ms socket deadline. For the signed
desktop executable, a receipt acknowledges queueing after the ancestry check.
The hook can exit while Main verifies the live signature, which can take
longer than the hook’s one-second wait. Main allows at most 16 pending desktop
events. It checks signatures independently with a five-second timeout, rechecks
each host identity in receipt order and only then publishes. Checks that fail,
expire or finish after shutdown cannot update the pet.

`native-presence.ts` admits up to 32 concurrent host runs per configuration. Each has
its own observation state, up to 32 sessions and 1024 event IDs. Retiring a host stops
its timers and releases its slot; the native receiver separately remembers the last
64 retired host identities. Event-ID saturation retires the run rather than dropping IDs. Every event is independently host-verified. Host death/PID reuse
clears it; daemon liveness alone does not prove any CLI window or Session is online.

A first verified non-startup fact may establish an unknown baseline and seed its native
turn ID if supplied. This admits a previously unobserved session; it does not replace
an existing session's turn or fabricate SessionStart or success. An empty CLI does not promise an immediate Pet. For0.163.0,
SessionStart is [queued at session creation](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/session/session.rs#L1954)
and [drained in the first turn](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/session/turn.rs#L333),
with a [first-turn ordering test](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/tests/suite/hooks.rs#L1580).
Waiting longer at an empty thread is not a valid startup-hook test. SessionEnd can follow
archival/deletion or idle-session cleanup, not necessarily terminal closure; see
[official lifecycle](https://learn.chatgpt.com/docs/hooks#sessionend). Shared-daemon sessions
and host lifetimes are distinct.

The signed desktop host can reuse a conversation ID after archival. Within
the same verified host run, a fresh `SessionStart` with source `resume` reopens
that conversation. If this signal is missing, a root sampling `PreModelRequest`
can reopen it directly into working on attempt 1 of a previously unseen turn.
The fallback requires room in the session's turn history. Submissions, retries,
late results and known turns cannot reopen an ended session.
A successful hook receipt alone does not prove that signature verification
and the final host check succeeded.

The mapper keeps the session alias, revision, unread reply and turn history,
but detaches the old turn and request outcome. Archiving an active turn counts
as an interruption only if a matching `Interrupt` arrives. See [#45](https://github.com/Gogo-Bytes/agent-pet/issues/45).

## Facts and privacy

`normalize.ts` accepts bounded JSON and returns only native identity and enum facts.
Prompts, paths, tool arguments/results, message text and model names are discarded;
unknown events are ignored, malformed known events rejected, input never logged.
`observations.ts` keeps native session/turn/tool IDs private and publishes random aliases
in the configuration namespace. Each session retains at most256 turns/1024 tool tombstones;
saturation refuses new facts rather than permitting replay. Old/unseen/child facts never
attach to a guessed current turn. SessionEnd/retire/stop clear timers; throwing/rejected
consumers cannot interrupt remaining cleanup. Publication is best-effort, not a transaction.

The following are adapter facts, not automatic pet actions. The desktop and home views do not announce tool results, compaction or cancellation.

- `Bash` and `apply_patch` result names give 2-second recent executing/writing feedback,
  not proof of success, continued execution or the emitting runtime's identity. Other names stay `other`.
- In standalone 0.163.0, [manual `/compact` creates a new turn with no prompt input](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/session/handlers.rs#L247-L254), and [pre-sampling auto-compaction runs before input hooks](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/session/turn.rs#L189-L204). Like UserPromptSubmit, a root PreCompact
  for a new turn starts a fresh work ID, not an activity signal. PostCompact or Interrupt
  with that turn ID belongs to the new work, never the previous task. A subsequent submit
  for the same turn keeps its work ID and does not reset cancellation or feedback.
- PostCompact gives 2-second recent compaction feedback at most once per current root turn;
  there is no separate compaction ID. Neither PostCompact nor Interrupt switches turns.
  For example, with A current, a PostCompact for B arriving before PreCompact or submit
  for B is dropped, not buffered: turn IDs establish identity, not chronology. After
  switching to B, a late PreCompact, PostCompact or submit for A cannot revive A.
- Explicit root Interrupt produces a cancellation occurrence; session exit does not.
- A root PermissionRequest shows one “已请求确认” indicator until subsequent sampling,
  tool return, Stop, Interrupt, turn replacement or disconnect. It does not count
  as unread and cannot confirm a visible approval dialog.
- Submission, PreToolUse, approval checks, compaction requests and Stop do not establish
  sustained working/waiting/compacting or completed-unread. Tool return is not task success.
- No reliable general command/model error, read/search, thinking/responding or retry fact
  is synthesized. Missing result/timeout is not an error signal. See [versioned error
  boundary](../../docs/CODEX-ERROR-FEEDBACK-LIMIT.md) and [fine capability limits](../../docs/PROVIDER-ANIMATION-EVIDENCE.md).
- Missing animations follow the shared optional catalog; a fact does not prove a clip exists.

Transport reuses the authenticated hook runtime with a separate provider codec/route and
external trusted run gate. Sender narrows before sending, receiver validates again;
short-lived hook closure is not Agent exit. Legacy environment-based command/hook generators
remain library/test seams, not the ordinary-start connection path.

### What `PostToolUse.tool_name` distinguishes in standalone 0.163.0

| Tool path | What a matching command hook can receive |
| --- | --- |
| [View image](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/handlers/view_image.rs#L72-L80) and [core resource handlers](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/spec_plan.rs#L1289-L1304) | When enabled and dispatched, `view_image`, `read_mcp_resource`, `list_mcp_resources` and `list_mcp_resource_templates` retain their plain names. The last three are Codex functions, not names of server-supplied MCP tools. A [view-image result includes inline image data](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/handlers/view_image.rs#L237-L253); the whole event may exceed our 64 KiB input limit. |
| Shell and file edits | `exec_command` and the [final `write_stdin` poll](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/handlers/unified_exec/write_stdin.rs#L151-L158) use [one canonical `Bash` name](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/handlers/unified_exec.rs#L78-L94), not separate command names. `shell_command` is a [legacy model shell-type alias](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/protocol/src/openai_models.rs#L319), not another hook name. [ApplyPatch](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/handlers/apply_patch.rs#L417-L432) emits `apply_patch`; [`Write` and `Edit` select matchers only](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/hook_names.rs#L28-L38). |
| Search | The [router](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/router.rs#L275-L308) does not dispatch hosted `WebSearchCall` as a local tool. Client `tool_search` has a `ToolSearch` payload, not the `Function` required by the [default post-hook projection](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/registry.rs#L116-L147). The separate `web.run` extension function flattens to `webrun`; its [query/open/find actions](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/ext/web-search/src/tool.rs#L219-L245) cannot be distinguished by that name. |

**Why no new read/list mappings:** the registry projects ordinary functions to a [single hook name](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/registry.rs#L943-L952), dropping the default namespace or [concatenating namespace and name](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/mod.rs#L44-L60) without a separator. [Dynamic functions](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/handlers/dynamic.rs#L155-L179) use that same projection. The [registry rejects duplicate keys](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/registry.rs#L468-L496), but does not reserve the four read/list names when their built-ins are absent. [Command stdin](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/hooks/src/events/post_tool_use.rs#L144-L166) contains neither the runtime kind nor the original structured name. Verifying the host does not identify the client. To add these mappings without inspecting content, the hook needs a dispatcher-issued built-in tool ID, or equivalent origin and identity metadata. The two existing name matches are not origin checks either.

**Errors:** the [dispatcher drops failed calls or absent payloads](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/registry.rs#L799-L833); it does not serialize its logging-success flag. Unified exec [reports logging success](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/context.rs#L409-L411) and [projects output, not exit status](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/tools/context.rs#L424-L446). Neither a returned hook nor a missing one supplies a body-free tool error enum.

## Unsupported observation alternatives

Do not start a new App Server/SDK to claim attachment to an existing CLI. Connecting to
an existing daemon is also not the current production observation protocol: a client
`includeTurns=false` can still receive Thread.preview; model sandbox=read-only is not a
read-only protocol permission. Merely dropping body fields after IPC receipt does not mean
“never read content”. [Status broadcast](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/app-server/src/thread_status.rs#L223)
and [message scope](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/app-server/src/outgoing_message.rs#L747)
require independent privacy/authentication review before any new observer.

[legacy notify](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/hooks/src/legacy_notify.rs#L13)
contains input/assistant bodies, while [tool telemetry](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/otel/src/events/session_telemetry.rs#L1256)
can contain arguments/output despite disabling prompt logging. Neither, nor rollout/SQLite
or process scans, is a substitute for the current bounded hook surface.

## Development checks

Official [hooks](https://learn.chatgpt.com/docs/hooks) are rolling documentation; fixed
source links above use0.163.0 commit83086188ae0614bd882818ff1aa23f3194962012, not proof
of installed binary identity.

```sh
pnpm exec vitest run integrations/codex-hooks --maxWorkers=1
```

Tests cover synthetic normalization, real self-owned subprocess/loopback delivery,
host fixtures, tombstones, concurrency and shared presentation. Main-side setup regressions
are source-named `codex-connection`, `codex-executable`, `configuration-ipc` and preload tests.
These do not certify real Codex/native UI/GPU or every install mode.

`test-support/` contains explicit native probes, mock model, trust/account/network helpers.
Their old fixed profiles/commands are not reusable approval: inspect exact target and
credential/network scope and obtain authorization before execution; never install a
blocking test hook into daily use or bypass native trust. A local mock or continue:false
does not itself guarantee zero external traffic during native initialization/prewarm.
