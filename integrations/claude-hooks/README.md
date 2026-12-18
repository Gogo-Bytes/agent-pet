# Claude Code passive observation

Current path: normal-start hooks → OS-bound `native-presence.ts` → Main-private
`observations.ts` → Configurations/Application → shared pet presentation. Supported
installation layouts on **macOS** are npm Claude Code with native `bin/claude.exe`,
official standalone installs under `~/.local/share/claude/versions/<version>`, and
Homebrew Cask installs under `/opt/homebrew/Caskroom/claude-code*/<version>/claude`
(or `/usr/local/Caskroom/...`). The package/layout and selected entry are checked again
before confirmation. A paused registration can preview a replacement executable without
rewriting Claude settings. Restore pins the confirmed program. An unverified sender cannot
update a connection card or identify a session. Official standalone and Homebrew layouts
lack an npm `package.json` to prove the `>= 2.1.157` skills-plugin auto-loader, so new
default-directory connections with those layouts use `settings.json` hooks instead (their
live session delivery has not yet been verified on a real installation). Desktop/remote/background
hosts are not admitted merely because discovery finds a path. Task priorities
and native checks are tracked through the [MVP entry](../../docs/MVP-EXECUTION-PLAN.md).

## Setup, discovery and restart

Configure once, then run `claude` normally. The selected configuration is normally
`~/.claude`, or a project's `.claude` for that project; setup does not change HOME,
CLAUDE_CONFIG_DIR, shell/PATH, cwd or Agent arguments. Main never launches/reloads Claude.
Automatic discovery supplies a revalidated Main-owned installation candidate; multiple
entries for the same native program are deduplicated. Custom targets retain a manual
flow. Discovery reads bounded metadata, not configuration, credentials or sessions,
and does not execute candidates. GUI discovery does not fix a terminal's PATH.

For new connections to the default user directory, Agent Pet previews and installs a
local `skills/agent-pet-observer/.claude-plugin/plugin.json` with the observer hooks.
It neither edits `settings.json` nor runs a marketplace command. A pre-existing plugin
at that location is not adopted or replaced. Restore and removal check the saved file
and directory identities and exact manifest; incomplete or edited trees are preserved.
Claude Code [introduced automatic loading of skills-directory plugins in 2.1.157](https://github.com/anthropics/claude-code/releases/tag/v2.1.157).
Only connections using this plugin require that loader. Agent Pet checks the selected npm package before offering or applying the setup, and before rebinding or restoring a plugin registration. An older or unreadable version cannot authorize a plugin write or replace the saved binding. Discovery and `settings.json` hook registrations do not use this version floor, including existing settings-based connections in the default directory.
[Managed settings can block this source](https://code.claude.com/docs/en/plugins/loading).
An isolated session of Claude Code 2.1.332 installed via npm loaded the plugin
automatically. The bound pet appeared on Home and disappeared when the CLI exited.
See [#25](https://github.com/Gogo-Bytes/agent-pet/issues/25)
for installation-specific evidence and [#32](https://github.com/Gogo-Bytes/agent-pet/issues/32)
for WebFetch verification.

Custom targets still preview `settings.json` changes and confirm only owned hooks.
Existing registrations are restored in place, never migrated. Task mode registers 12 groups by default. New registrations with a known stable version
from 2.1.335 onward add Interrupt, PostToolBatch and MessageDisplay (15 groups).
Removing and re-adding after preview opts an older task connection into the extra groups. Legacy presence-only
records retain one SessionStart until an explicit upgrade; resume never silently
updates observer source or adds task hooks. New setup/upgrade requires a new Claude
session. An already-running process without a startup callback to the new receiver
is not automatically adopted.

App restart validates materials/hooks and resumes unpaused observation, rotating
private receiver information. Explicit pause stays paused. Pause/app exit stops
observation, not Claude. Removal withdraws only exact unchanged owned hooks and product
metadata; runtime files stay available to already-loaded hook snapshots. Changed or
ambiguous references preserve both hook and product record for review.

## File ownership and shared settings

`claude-user-hook.ts` parses at most64KiB UTF-8 JSON and splices owned entries without
rewriting unrelated bytes, ordering, large numbers or existing hook semantics. Duplicate
keys, disableAllHooks, unsafe identity/permissions/links, changed targets and pending
writes fail closed. Target/ancestor evidence is rechecked around exclusive pending,
fsync and checked rename; original shared-file permissions are retained. Comparison
and rename are not atomic CAS against an external editor: do not concurrently save
settings during installation. Never restore an entire backup over later edits.

Private `userData/claude-normal-<configurationUUID>` is0700 with0600 observer.cjs,
activation.json, hook.json, settings-before.json and receipt.json. Original settings
bytes (literal null for an absent file) may contain secrets: never send them to
Renderer/logs/Git. Upgrade preserves SessionStart and adds11 owned groups only after
saving `upgrade-before.json`, prospective ownership and replacement observer/activation/
receipt; uncertain failure preserves materials. Withdrawal requires all owned groups
unambiguous and unchanged, not partial removal reported as success.

Shared rules: [security boundaries](../../docs/SECURITY-BOUNDARIES.md).
Durable identity/migration: [architecture](../../docs/ARCHITECTURE-DESIGN.md#durable-connection-identity-and-restart).

## Native presence and private identities

`native-hook-entry.ts` reads its protected activation and at most64KiB stdin,
normalizes before sending and silently exits0 on observation failure. Main verifies
the reported hook PID's complete bounded ancestor chain using `native-process-probe.c`:
UID, exact executable, PID/PPID and microsecond birth identity, followed by a full
chain recheck. It then polls only confirmed Claude identities each second, at most32
runs. No process-list, argv/env/cwd/transcript access, process-name guess or ps fallback.
PID reuse, disappearance or failed identity queries clear observation; hook exit,
SessionEnd and Stop do not prove native-process exit. Multiple runs remain independent.

The macOS libproc helper is version-sensitive. Before listening it performs one bounded
3-second self-identity readiness check; actual ancestry checks retain250ms and peer
limits. Cold startup can exceed readiness and must fail closed, not relax Agent checks.
Dev/build compile the helper with existing clang; this is not cross-platform certification.

Schema1 supplies presence only. Schema2 pins current native session identity and rejects
retired sessions; up to32 session IDs/run,16 pending verification tasks,1024 recent event
IDs. Full-body arrival ordering is not native causal ordering. `observations.ts` privately
correlates session/prompt/tool IDs and gives Application random aliases scoped by
configuration/run. Each session retains at most256 prompts/1024 resolved-tool tombstones;
saturation stops new task facts rather than evicting replay protection. Missing/old/child
identities never attach to a guessed latest prompt.

## Facts and prohibited inferences

`normalize.ts` returns only bounded IDs, enum categories and booleans, never input logs,
paths, prompt/assistant text, tool parameters/results, raw errors or permission decisions.
Unknown event/notification names are ignored. Optional fields absent in the native version
remain unknown. Root agent_type is not child identity; SubagentStop/TaskCompleted cannot
complete the parent.

| Native input | Current projection / constraint |
| --- | --- |
| SessionStart | Bind root Session; compact/resume/clear are not new OS processes |
| UserPromptSubmit | Associate the root prompt. Extended observers show a submission notice for up to 8 seconds without confirming execution. |
| PreToolUse / PermissionRequest | Requested tool / approval check; no fabricated tool ID or running state |
| Notification.permission_prompt | Only promote a pending same-prompt permission request to waiting with the 15-group plan. Ignore idle_prompt. |
| MessageDisplay / PostToolBatch | First non-final text batch or resolved tool batch starts working. Single-batch replies may skip this state. Skip delta and results in bytes. |
| Interrupt | Retire current activity and reply and suppress further facts until the next root prompt. |
| PostToolUse / PostToolUseFailure | A matching result can confirm the new prompt ran. Tool type and outcome do not trigger pet actions, including with older senders. Neither proves whole-turn failure, cancellation or success. |
| StopFailure | A matching known prompt gives an unread error. Only recognized authentication, access, billing, rate limit, service, request and model categories refine the recovery hint. Other categories remain generic. No body parsing. |
| Stop | A matching root prompt with a confirmed reply can raise a reply notification. Another hook can continue the turn. |
| PreCompact | No sustained compaction signal |
| PostCompact | No pet action or session update. Finishing compaction does not finish a task or replace an unread result. |
| SessionEnd / OS exit / pause | Clear feedback/observation at the appropriate identity layer, not success/failure/cancellation |

Overlapping PermissionRequest events share one indicator with no unread count.
Each request adds one pending item. Permission notifications only change the
indicator to waiting. Each distinct tool result removes one item. The last result,
a finished batch, streaming, stop, failure, interrupt, prompt switch or disconnection
clears the indicator. PermissionRequest lacks a tool ID, so an unrelated automatic
result in a mixed batch can still clear it early. No completion, thinking or
business retry is inferred from these precursors. `max_output_tokens` is accepted by
the normalizer but not classified as output_limited; [version/source boundary](../../docs/PROVIDER-ANIMATION-EVIDENCE.md).
For [Stop](https://code.claude.com/docs/en/hooks#stop), the observer sends only a boolean
indicating whether `last_assistant_message` is a nonempty string. The 64 KiB hook limit
still applies. A matching follow-up tool result clears the reply, and StopFailure
supersedes it with an error. Repeated Stop events without observed intervening activity
are coalesced. Older observers have no reply flag. To opt in, remove and re-add the
connection after preview, then start a new session. The original 12 groups lack Interrupt.

A [submission](https://code.claude.com/docs/en/hooks#userpromptsubmit) can still be blocked. The notice shares any previous unread bubble and leaves its identity and count intact. Expiry only clears the notice. The next observed state or disconnection cancels the timer. The first matching execution, approval, interrupt or response fact gives the new prompt its own work ID. Stop proves a response ran, not that it succeeded or is still running. Old presence-only records stay task-unknown.

Session cleanup continues even if a consumer throws or rejects. Replacement rechecks closed/run/current after disconnect callbacks so
reentry cannot revive a stopped mapper or overwrite a newer Session. Publication is
best-effort, not transactions, ACK/retry or repair of partially delivered notifications.

## Transport and compatibility helpers

`transport.ts` / shared hook runtime use ephemeral127.0.0.1, a private token, strict
route/authority/headers/body bounds, no browser Origin, redirects or response instructions.
The receiver independently validates narrowed metadata and requires an external trusted
run binding (`acceptRun === true`); requests cannot register themselves. Retired bindings
are checked before deduplication. `onFact` commits synchronously and returns undefined;
failed/async commits are not acknowledged/cached. Bounded event deduplication is not
exactly-once delivery. Hook-client closure is not Agent exit.

Legacy `command-entry.ts` uses only its three explicit AGENT_PET_CLAUDE connection
variables and bounded stdin; normal production uses private activation instead.
`runClaudeHook` exclusively owns its input, pauses/destroys it after settlement and keeps
an error guard through queued close delivery; custom emitClose:false asynchronous streams
are unsupported. Only dedicated entry modules exit the process; never import them in Main.
`plugin-source.ts` generates inert plugin documents, not installation or trust.

`launcher.ts` / `launcher-entry.ts` / `presence-channel.ts` are retained user-terminal
compatibility helpers, not current onboarding or Main Agent-launch authority. They bind
a direct child with per-invocation UUID/token, strip inherited AGENT_PET_* credentials,
retain stdio/argv and stop observation without killing Claude. Detached/re-exec descendants
and background mode are unsupported; do not turn them into an automatic fallback.

## Sources and development checks

[Official hooks](https://code.claude.com/docs/en/hooks), [plugins](https://code.claude.com/docs/en/plugins)
and [setup](https://code.claude.com/docs/en/setup) are rolling references, not proof that
all fields/install modes work in2.1.301. [Release notes](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#2178)
record StopFailure introduction, not the exact native classification contract.

Source-named tests cover normalization, transport, native binding, observations and
Main registration/upgrade/withdrawal. For isolated module regression:

```sh
pnpm exec vitest run integrations/claude-hooks --maxWorkers=1
```

Synthetic inputs/self-owned processes do not establish real hook loading, native timing,
GPU animation or full deployment acceptance. Real targets and test-support launchers
require a fresh exact preview and authorization; no old command grants that permission.
