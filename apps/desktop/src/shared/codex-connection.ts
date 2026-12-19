/** Redacted append shape, never an executable command or an existing user's hook. */
export type CodexHookAddition = { hooks: { type: 'command'; command: string; timeout: number }[] };
/** Public connection metadata only; no activation, native IDs or original hook contents. */
export interface CodexConnectionState {
  revision: number;
  status: 'not-configured' | 'waiting' | 'observing' | 'disabled' | 'failed';
  busy: boolean;
  configured: boolean;
  registeredHooksPath?: string;
  observedSessions: number;
  lastUnconfirmedSession?: string;
  canConfigure: boolean;
  canRebind?: boolean;
  canResume: boolean;
  notice: 'none' | 'scan-required' | 'rescan-required' | 'unsupported-installation' | 'host-missing' | 'host-unverified' | 'hook-profile-changed' | 'hooks-disabled' | 'preview-failed' | 'stale-preview' | 'save-failed' | 'data-directory' | 'saved-invalid' | 'retained';
  preview: { id: string; cli?: string; pairedDesktop?: boolean; previous?: string[]; hooksDisabled?: boolean; executable: string; path: string; canApply: boolean; exists: boolean; events: readonly string[]; addition: CodexHookAddition | null } | null;
}
