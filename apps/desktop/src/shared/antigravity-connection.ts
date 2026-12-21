/** Redacted hook preview entry; never includes an executable command or user hook contents. */
export type AntigravityHookAddition = { type: 'command'; command: string; timeout: number };

/** Public connection metadata only; no activation, native IDs or original hook contents. */
export interface AntigravityConnectionState {
  revision: number;
  status: 'not-configured' | 'waiting' | 'observing' | 'disabled' | 'failed';
  busy: boolean;
  configured: boolean;
  registeredHooksPath?: string;
  observedSessions: number;
  canConfigure: boolean;
  canRebind?: boolean;
  canResume: boolean;
  notice:
    | 'none'
    | 'scan-required'
    | 'rescan-required'
    | 'unsupported-installation'
    | 'preview-failed'
    | 'stale-preview'
    | 'save-failed'
    | 'data-directory' | 'saved-invalid'
    | 'retained';
  preview: {
    id: string;
    cli?: string;
    previous?: string[];
    executable: string;
    path: string;
    canApply: boolean;
    exists: boolean;
    events: readonly string[];
    addition: AntigravityHookAddition | null;
  } | null;
}
