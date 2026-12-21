# Desktop development

Use Node.js 22.12 or newer. The development command runs Electron's installer
before electron-vite starts. It downloads the binary on first use and reuses
the installed version on subsequent launches. Run from the repository root:

```sh
pnpm --filter @agent-pet/desktop dev
pnpm typecheck
pnpm --filter @agent-pet/desktop build
```

The normal development app may use existing preferences and connections. Use an
isolated profile for acceptance; do not replace or restart the user's running app.
Real configuration access, model requests, login items and publishing require
their own scope and consent.

See [product requirements](../../PRODUCT-REQUIREMENTS.md),
[architecture](../../docs/ARCHITECTURE-DESIGN.md),
[security and data retention](../../docs/SECURITY-BOUNDARIES.md), and
[current priorities](../../docs/MVP-EXECUTION-PLAN.md). Provider behavior and
supported versions are documented for [pi](../../integrations/pi-extension/README.md),
[Claude Code](../../integrations/claude-hooks/README.md),
[Codex](../../integrations/codex-hooks/README.md), and
[Antigravity CLI](../../integrations/antigravity-hooks/README.md). Current task status belongs in
the linked Issue.

## Inspect animation starts in development

In the renderer's DevTools Console, filter for `[pet-animation:start]` (Info level). Compare `timeMs` (Unix milliseconds) across windows; `surface` separates `desktop`, `home` and asset `preview`. Each entry is one Three.js playback start, including restarts, with the resolved action, actual clip name and phase (`in`, `loop`, `out` or `once`). A loop repeating naturally adds no entry. A start is not proof of visible frames or an unread bubble: compare the animation with what you see and check the notification list separately. Production builds omit the log.

## Application structure

- `index.html` and `main.tsx` start the desktop pet. `management.html` and
  `management/main.tsx` start the management window.
- Main owns windows, configuration, private assets and IPC authorization. The
  sandboxed preload exposes typed operations to the renderer. Application owns
  Session and unread state. Production does not load the browser review bridge.
- Home and the desktop show pets only for online configurations with a bound pet.
  A configuration's Sessions remain separate bubbles. The Home and Pets pages
  share a Canvas; HTML controls provide keyboard access to the same actions.
- Main owns desktop hit regions and window behavior. Pet hover uses the pet
  viewport, while Home hover uses model raycasts. macOS pet panels remain
  nonactivating. The management window uses native macOS traffic lights.
- The [glass components](src/renderer/shared/ui/Glass.tsx) are shared by desktop
  controls. `PreferenceRenderLoop` applies the selected frame-rate and resolution
  settings; hidden scenes and reduced-motion settings affect rendering.

## Connections and preferences

`Configurations` and `ConfigurationsStore` manage named configuration records.
Installation discovery, configuration availability and connection state are separate.
Discovery checks a bounded set of installation locations; reading a target requires
separate consent. The Provider guides define supported versions and setup steps.

Preferences are stored separately from connection credentials. Resetting preferences
preserves connections, assets, bindings and pet names. On startup, normal pi, Claude,
Codex and Antigravity CLI connections attempt to restore unpaused observation
after validation. Manually paused connections stay paused. See
[connection identity and restart](../../docs/ARCHITECTURE-DESIGN.md#durable-connection-identity-and-restart)
for persistence and recovery.

## Browser review

```sh
pnpm demo:connections
# http://127.0.0.1:4175/connection-scenes.html
pnpm exec vite --config apps/desktop/vite.management-review.config.ts
# http://127.0.0.1:4175/management-review.html?case=online
```

Use one server on port 4175. These pages render the application's UI with
in-memory example data. They are useful for layout, copy and interaction review.
Verify native windows, actual Agent connections and configuration changes in the
desktop app.

## Local macOS package

```sh
AGENT_PET_BUILD_DIR=/tmp/agent-pet-build-unique pnpm package:mac
```

On macOS this produces two local bundles: `mac-arm64/Agent Pet.app` for Apple Silicon
and `mac/Agent Pet.app` for Intel. The script refuses a nonempty output directory
and checks the native architecture of the main executable, Electron framework and
process probe in both bundles. The packager uses the installed Electron version.
Electron 43 requires macOS 12.0 or newer. Packaging does not install, publish, use a Developer ID
certificate or request notarization.

### Manual replacement and removal

Put the matching bundle in a stable location before configuring connections. Claude
and Codex observer commands contain the absolute path to the executable inside
`Agent Pet.app`. Launching each new build from a different temporary directory is
not an in-place upgrade, even when the app name and bundle identifier match.

To upgrade, quit Agent Pet (closing its window is not enough), replace only the
`.app` at the same path, then open that copy. Keep the existing user data: it holds
preferences, imported assets, bindings and connection records outside the bundle.
Check those records before setting anything up again. A saved connection is not
proof of delivery; confirm it with a new event. If restore reports changed files,
leave them in place rather than reinstalling a hook over them.

To uninstall and withdraw observation, first remove the intended connections from
Agent Pet while it is still at the configured path. If removal reports retained
material, do not treat it as a complete withdrawal. Quitting or deleting the app
alone does not remove external hooks or pi extensions. Do not delete the entire
user data directory to clean up a single connection.

## Native window acceptance

Check the version and relevant changes before repeating an earlier acceptance.
For a real target, agree on the paths, reads, writes and cleanup before starting.
Automatic scanning requests one confirmation before checking the installation
locations for pi, Claude Code, Codex CLI and Antigravity CLI. Scans from an
existing Codex or Antigravity connection cover only that provider. Cancelling
the prompt returns to the connection view. Target inspection and configuration
changes still require separate confirmation.

Use the intended app's full path, then verify its process, isolated data paths
and management window URL. Refresh the accessibility tree after each action and
verify saved screenshots. Capture the intended result, including any consent or
preview required by the task.

An error or unchanged snapshot does not establish whether an action ran. Wait for
the UI to update, then compare a fresh tree and screenshot before retrying or
asking for help. In particular, avoid repeating a confirmation while its outcome
is unknown. If the window remains inaccessible after a bounded check, record the
error and stopping point.

On macOS 26.1 with Electron 36.9.5, a fresh app copy with a distinct bundle ID and
name, plus `--disable-backgrounding-occluded-windows`, allowed accessibility
controls to work in some runs. Coordinate clicks and snapshots still failed or
lagged in others. Treat this as a workaround, not a confirmed fix.

Before exit, record the app and child process identities and relevant listeners.
Request a normal exit and check those identities and endpoints afterwards.
Temporary evidence can expire; preserve approved evidence needed for later review.

## Operator tools

The optional pi development route uses `AGENT_PET_PI_ENDPOINT` and
`AGENT_PET_PI_TOKEN`. Follow the [pi extension guide](../../integrations/pi-extension/README.md#explicit-development-loading)
when explicitly using it.

`scripts/pi-extension-update.mjs` updates or restores a managed pi extension.
Its target and operation require an explicit preview. The tool checks ownership,
saves a private backup and preserves uncertain files. See the script for its inputs.

For authorized development observation, `AGENT_PET_DEV_EVIDENCE_DIR` points to
a pre-created `0700` directory. Output is created exclusively with `0600`
permissions, capped at 128 KiB, and contains event categories and salted aliases.
Packaged apps ignore this setting.
