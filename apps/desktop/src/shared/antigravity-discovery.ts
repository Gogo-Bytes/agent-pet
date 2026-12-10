/** Metadata hints only; neither a signature nor an online/runtime version claim. */
export interface AntigravityInstallation {
  id: string;
  entryPath: string;
  executable: string;
  kind: 'native' | 'unknown';
  version: string | null;
  compatibility: 'verified' | 'unverified';
}

export interface AntigravityDiscoveryState {
  installations: AntigravityInstallation[];
  targetPath: string;
  scan: 'complete' | 'limited';
  notice: 'none' | 'busy' | 'failed' | 'cancelled';
}
