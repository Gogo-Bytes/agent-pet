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

- The helper receives up to 64 KiB of hook input. [fields.ts](fields.ts) walks the JSON structure as bytes and decodes top-level keys and six selected scalar values. User input, raw errors, tool payloads and paths are skipped without decoding their contents. The helper clears the combined buffer after normalization. The host may still deliver those bytes.
- The [Stop contract](https://antigravity.google/docs/hooks/#stop) requires a boolean `fullyIdle`. The optional `continuationActive` defaults to `false` only when absent. Invalid flags reject the event before it reaches the mapper. See [#28](https://github.com/Gogo-Bytes/agent-pet/issues/28) for observed behavior.
- In two [agy 1.6.1 interactive sessions](https://github.com/Gogo-Bytes/agent-pet/issues/32), Esc produced `Interrupted` in the terminal, but the observer saw no `Stop` before the CLI exited. The pet kept showing work. Only a delivered `USER_CANCELED` with the idle conditions above confirms cancellation. Silence and process exit do not.
- `native-hook-entry.ts` always emits `{}\n` on stdout and exits `0` within a bounded 800ms timeout so observation never blocks `agy`.
- Antigravity `hooks.json` currently has no `SessionEnd` event; host exit is detected by bounded 1-second OS process identity polling.
- During an update, macOS may report the running executable as `agy.<timestamp>.old`. Polling and hook verification keep the existing session only when the PID, user, start time and original file identity still match. The renamed file cannot establish a new host. The configured installation path stays unchanged. See [#32](https://github.com/Gogo-Bytes/agent-pet/issues/32).
- Antigravity 2.0 Desktop / IDE hosts share the `hooks.json` format but have distinct executables and lifecycles; CLI support does not imply desktop host support.
