import { useEffect, useRef, useState } from 'react';
import type { ConfigurationsState, DetectedSetupResult } from '../../shared/configurations.js';
import type { ManagementBridge } from './management-store.js';
import { Dialog } from './components/Dialog.js';
import { Icon } from './components/icons.js';

/** Read consent for a Main-resolved target. Closing also revokes in-flight work. */
export function DetectedSetupDialog({ installationId, targetPath, configurationId: selectedConfigurationId, provider = 'pi', standalone, state, bridge, run, onClose, onPrepared, onCancelError }: {
  installationId: string; targetPath: string; configurationId?: string; state: ConfigurationsState; bridge: ManagementBridge;
  standalone?: boolean; provider?: 'pi' | 'claude' | 'codex';
  run(work: () => Promise<ConfigurationsState>): Promise<boolean>;
  onClose(): void; onPrepared(id: string): void;
  onCancelError(message: string): void;
}) {
  const [shared, setShared] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<{ cancel(): void } | null>(null);
  useEffect(() => () => { pending.current?.cancel(); }, []);
  function close() { pending.current?.cancel(); onClose(); }
  async function prepare() {
    if (pending.current) return;
    setChecking(true); setError('');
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
      void bridge.configurations.cancelDetected(requestId).catch(() => onCancelError('检查取消未确认；尚未部署。请重新打开配置详情核对状态后重试。'));
      release({ state, configurationId: null, reason: 'cancelled' });
    } };
    pending.current = job;
    const saved = await run(async () => {
      const result = await Promise.race([provider === 'codex' ? bridge.configurations.prepareDetectedCodex(installationId, requestId, selectedConfigurationId ?? null, shared) : provider === 'claude' ? bridge.configurations.prepareDetectedClaude(installationId, requestId) : bridge.configurations.prepareDetected(installationId, requestId), cancellation]);
      if (!cancelled) { configurationId = result.configurationId; reason = result.reason; }
      return result.state;
    });
    if (pending.current === job) pending.current = null;
    if (cancelled) return;
    setChecking(false);
    if (reason === 'installation-changed') setError(`扫描时的 ${label} 安装或版本已改变。请取消并重新扫描。`);
    else if (reason === 'installation-unverified') setError(`无法再核验扫描时的 ${label} 程序。请检查安装后重新扫描。`);
    else if (reason === 'scan-expired') setError('扫描结果已失效。请取消并重新扫描。');
    else if (reason === 'not-directory') setError('配置路径经过符号链接或非目录。请取消后手动选择实际配置文件夹。');
    else if (reason === 'timeout') setError('检查花的时间太长了，还没有添加文件。可以取消或稍后重试。');
    else if (saved && configurationId) onPrepared(configurationId);
    else if (!saved) setError('检查未完成，尚未确认结果。请重试或取消后重新扫描。');
  }
  const label = provider === 'codex' ? 'Codex CLI' : provider === 'claude' ? 'Claude Code' : 'pi';
  return <Dialog label={`连接 ${label}`} className="cfg-page cfg-dialog cfg-compact-dialog" onClose={close}>
    <div className="cfg-dialog-shell"><header className="cfg-dialog-header"><div className="cfg-dialog-title"><span className="cfg-dialog-emblem"><Icon name={provider === 'codex' ? 'command' : provider === 'claude' ? 'flower' : 'pi'} /></span><h2>连接 {label}</h2></div><button className="cfg-dialog-close" aria-label="取消配置检查" onClick={close}><Icon name="close" /></button></header>
      <section className="cfg-dialog-body"><code className="cfg-file-path" title={targetPath}>{targetPath}</code>
        {standalone && <label><input type="checkbox" checked={shared} disabled={checking} onChange={e => setShared(e.target.checked)} />同时连接此配置的共享 app-server</label>}
        {checking && <p role="status">正在检查…</p>}{error && <p role="alert">{error}</p>}
      </section><footer className="cfg-dialog-footer"><div><button className="co-secondary" onClick={close}>{checking ? '取消检查' : '取消'}</button><button className="co-primary" disabled={checking} onClick={() => void prepare()}>读取并预览<Icon name="right" /></button></div></footer>
    </div>
  </Dialog>;
}
