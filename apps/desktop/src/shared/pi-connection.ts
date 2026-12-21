import type { Finding, TargetCandidate } from './pi-preflight.js';

export interface PiDeploymentPreview {
  id: string;
  executable?: string;
  target: TargetCandidate;
  path: string;
  action: 'create' | 'blocked';
  findings: readonly Finding[];
  createDirectories: readonly string[];
}
export interface PiConnectionState {
  revision: number;
  status: 'not-configured' | 'configured-waiting' | 'connected' | 'disconnected' | 'failed';
  observedSessions?: number;
  mode: 'desktop' | 'development-env';
  busy: boolean;
  canConfigure: boolean;
  preview: PiDeploymentPreview | null;
  deployedPath: string | null;
  canRemove: boolean;
  canResume: boolean;
  receiving: 'active' | 'stopped' | 'unknown';
  saved: 'none' | 'ready' | 'disabled' | 'invalid' | 'uncertain';
  notice: 'none' | 'choose-target' | 'busy' | 'invalid-plan' | 'installation-changed' | 'installation-unverified' | 'preview-failed' | 'stale-plan' |
    'deploy-failed-preserved' | 'start-failed' | 'runtime-failed' | 'removed' | 'already-absent' | 'retained-changed' |
    'retained-unknown' | 'failed-preserved' | 'stopped' | 'saved-invalid' | 'save-failed' | 'resume-required' |
    'resume-missing-target' | 'resume-extension' | 'resume-permissions' | 'resume-occupied' | 'resume-refused' |
    'disabled' | 'stop-failed' | 'stop-save-failed' | 'removed-save-failed';
}
export interface PiConnectionApi {
  getState(): Promise<PiConnectionState>;
  preview(): Promise<PiConnectionState>;
  cancel(): Promise<PiConnectionState>;
  confirm(id: string): Promise<PiConnectionState>;
  resume(): Promise<PiConnectionState>;
  disable(): Promise<PiConnectionState>;
  remove(): Promise<PiConnectionState>;
  subscribe(listener: (state: PiConnectionState) => void): () => void;
}
