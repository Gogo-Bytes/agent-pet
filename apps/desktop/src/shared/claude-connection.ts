/** Public metadata only. Receiver URLs, tokens and activation contents never cross IPC. */
export interface ClaudeConnectionPreview {
  id: string;
  executable: string;
  directory: string;
  files: readonly string[];
  settings?: { kind: 'plugin' | 'rules'; path: string; exists: boolean; canApply: boolean; reason: string };
  operation?: 'configure' | 'upgrade' | 'rebind';
  previousExecutable?: string;
  events?: readonly string[];
}
export interface ClaudeConnectionState {
  revision: number;
  scope: 'presence-only' | 'task-events';
  mode?: 'normal-start' | 'legacy-launcher';
  registeredTarget?: { kind: 'rules' | 'plugin'; path: string };
  status: 'not-configured' | 'waiting' | 'observing' | 'disconnected' | 'disabled' | 'failed';
  busy: boolean;
  configured: boolean;
  observedRuns: number;
  launchers: number;
  preview: ClaudeConnectionPreview | null;
  launchCommand: string | null;
  canConfigure: boolean;
  canResume: boolean;
  canUpgrade?: boolean;
  notice: 'none' | 'choose-executable' | 'unsupported-installation' | 'skills-plugin-too-old' | 'skills-plugin-unverified' | 'hooks-disabled' | 'changed-executable' | 'preview-failed' | 'stale-preview' |
    'save-failed' | 'start-failed' | 'resume-required' | 'retained' | 'disabled' | 'disconnected' | 'saved-invalid';
}
