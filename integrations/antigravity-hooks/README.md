# Antigravity CLI passive observation

Current path: Antigravity lifecycle hooks (`hooks.json`) → protected activation → independently verified macOS host identity → private mapper → Configurations/Application/Home/desktop.

## Contract & supported events

Based on the Antigravity customization hooks specification (`hooks.json`, `type: "command"`, camelCase protojson stdin/stdout):

- Registered hook key: `"agent-pet-observer"` in `~/.gemini/config/hooks.json` (global) or `<repo>/.agents/hooks.json` (workspace).
- Registered events:
  - `SessionStart`: binds a verified session baseline (`idle`).
  - `PreInvocation`: starts/maintains `working` (`invocationNum === 0` opens a new work ID; follow-up invocations within the same turn do not re-trigger work entry).
  - `Stop`: maps terminal outcomes when `fullyIdle` is true and `continuationActive` is false:
    - `NO_TOOL_CALL` → `completed`
    - `ERROR` → `error`
    - `USER_CANCELED` → `idle` + `cancelled` occurrence
    - Other limit/custom termination reasons → `idle` (never fabricated as success)
- Tool events (`PreToolUse` / `PostToolUse`) are intentionally not registered to follow Agent Pet's standard behavior without tool chatter.

## Privacy & limitations

- `normalize.ts` parses the complete hook JSON locally before selecting the fields sent to the app. The forwarded fact excludes `lastUserInput`, `toolCall`, `transcriptPath`, `artifactDirectoryPath`, `workspacePaths`, `cwd`, `modelName` and raw `error` strings. The local helper can still receive user text.
- The [Stop contract](https://antigravity.google/docs/hooks/#stop) requires `fullyIdle`. The current normalizer defaults missing or non-boolean `fullyIdle` to `true` and `continuationActive` to `false`. Incomplete events can therefore produce a premature terminal state. See [#28](https://github.com/Gogo-Bytes/agent-pet/issues/28) for observed behavior.
- `native-hook-entry.ts` always emits `{}\n` on stdout and exits `0` within a bounded 800ms timeout so observation never blocks `agy`.
- Antigravity `hooks.json` currently has no `SessionEnd` event; host exit is detected by bounded 1-second OS process identity polling.
- Antigravity 2.0 Desktop / IDE hosts share the `hooks.json` format but have distinct executables and lifecycles; CLI support does not imply desktop host support.
