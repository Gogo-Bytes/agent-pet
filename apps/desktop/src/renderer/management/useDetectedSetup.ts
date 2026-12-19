import { useEffect, useRef, useState } from 'react';
import type { ConfigurationsState, DetectedSetupResult, InstallationScan } from '../../shared/configurations.js';
import type { ManagementBridge } from './management-store.js';

export interface DiscoveryActions {
  visible: boolean;
  busy: boolean;
  state: ConfigurationsState;
  bridge: ManagementBridge;
  run(work: () => Promise<ConfigurationsState>): Promise<boolean>;
  onSelect(id: string): void;
  onCancelError(message: string): void;
  onRescan(): void;
  onManual(): void;
}

/** Only the result card's explicit read action may start a check. */
export function useDetectedSetup(provider: keyof InstallationScan, { visible, busy, state, bridge, run, onSelect, onCancelError }: DiscoveryActions) {
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState<DetectedSetupResult['reason'] | 'failed'>();
  const pending = useRef<{ cancel(): void } | null>(null);
  function cancel() {
    pending.current?.cancel();
    pending.current = null;
    setChecking(false);
  }
  useEffect(() => () => { pending.current?.cancel(); }, []);
  useEffect(() => { if (!visible) cancel(); }, [visible]);
  async function prepare(installationId: string, selectedConfigurationId: string | undefined, shared: boolean | string) {
    if (pending.current || busy || !visible) return;
    setChecking(true); setFailure(undefined);
    const requestId = crypto.randomUUID();
    let cancelled = false;
    let configurationId: string | null = null;
    let reason: DetectedSetupResult['reason'];
    let release!: (value: DetectedSetupResult) => void;
    const cancellation = new Promise<DetectedSetupResult>(resolve => { release = resolve; });
    const job = { cancel() {
      if (cancelled) return;
      cancelled = true;
      // Release the visible request independently of a delayed IPC reply. Main revokes the same id.
      void bridge.configurations.cancelDetected(requestId).catch(() => onCancelError('没能确认检查已取消。尚未写入连接文件。'));
      release({ state, configurationId: null, reason: 'cancelled' });
    } };
    pending.current = job;
    const saved = await run(async () => {
      const result = await Promise.race([
        provider === 'antigravity'
          ? bridge.configurations.prepareDetectedAntigravity(installationId, requestId, selectedConfigurationId ?? null)
          : provider === 'codex'
            ? bridge.configurations.prepareDetectedCodex(installationId, requestId, selectedConfigurationId ?? null, shared)
            : provider === 'claude'
              ? bridge.configurations.prepareDetectedClaude(installationId, requestId)
              : bridge.configurations.prepareDetected(installationId, requestId),
        cancellation,
      ]);
      if (!cancelled) { configurationId = result.configurationId; reason = result.reason; }
      return result.state;
    });
    if (pending.current === job) pending.current = null;
    if (cancelled) return;
    setChecking(false);
    if (saved && configurationId) onSelect(configurationId);
    else if (reason !== 'cancelled') setFailure(reason ?? 'failed');
  }
  return { prepare, checking, cancel, failure, clearFailure: () => setFailure(undefined) };
}
