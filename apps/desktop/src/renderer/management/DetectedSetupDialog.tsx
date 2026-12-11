import { useEffect, useRef, useState } from 'react';
import type { ConfigurationsState, DetectedSetupResult } from '../../shared/configurations.js';
import type { ManagementBridge } from './management-store.js';
import { Dialog } from './components/Dialog.js';
import { Icon } from './components/icons.js';

/** Read consent for a Main-resolved target. Closing also revokes in-flight work. */
export function DetectedSetupDialog({ installationId, targetPath, configurationId: selectedConfigurationId, provider = 'pi', standalone, state, bridge, run, onClose, onPrepared, onCancelError, onRescan, onManual }: {
  installationId: string; targetPath: string; configurationId?: string; state: ConfigurationsState; bridge: ManagementBridge;
  standalone?: boolean; provider?: 'pi' | 'claude' | 'codex' | 'antigravity';
  run(work: () => Promise<ConfigurationsState>): Promise<boolean>;
  onClose(): void; onPrepared(id: string): void;
  onCancelError(message: string): void; onRescan(): void; onManual(): void;
}) {
  const [shared, setShared] = useState(false);
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState<DetectedSetupResult['reason'] | 'failed'>();
  const pending = useRef<{ cancel(): void } | null>(null);
  useEffect(() => () => { pending.current?.cancel(); }, []);
  function close() { pending.current?.cancel(); onClose(); }
  async function prepare() {
    if (pending.current) return;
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
    if (saved && configurationId) onPrepared(configurationId);
    else setFailure(reason ?? 'failed');
  }
  const label = provider === 'antigravity' ? 'Antigravity CLI' : provider === 'codex' ? 'Codex CLI' : provider === 'claude' ? 'Claude Code' : 'pi';
  const title = `检查 ${label} 配置`;
  const errors = { 'installation-changed': `刚找到的 ${label} 程序已变更。`, 'installation-unverified': `无法确认刚找到的 ${label} 程序。`,
    'scan-expired': '这次扫描结果已过期。', 'not-directory': '这个位置不是有效文件夹。', timeout: '检查超时，尚未修改任何文件。', failed: '没能完成这次检查。', cancelled: '' };
  const rescan = failure === 'installation-changed' || failure === 'installation-unverified' || failure === 'scan-expired';
  return <Dialog label={title} className="cfg-page cfg-dialog cfg-compact-dialog" onClose={close}>
    <div className="cfg-dialog-shell"><header className="cfg-dialog-header"><div className="cfg-dialog-title"><span className="cfg-dialog-emblem"><Icon name={provider === 'antigravity' ? 'sparkles' : provider === 'codex' ? 'command' : provider === 'claude' ? 'flower' : 'pi'} /></span><h2>{title}</h2></div><button className="cfg-dialog-close" aria-label="取消配置检查" onClick={close}><Icon name="close" /></button></header>
      <section className="cfg-dialog-body"><code className="cfg-file-path">{targetPath}</code>
        <p>将检查这个配置目录是否可用，不会修改任何文件。</p>
        {standalone && <label><input type="checkbox" checked={shared} disabled={checking} onChange={e => setShared(e.target.checked)} />同时连接此配置的共享 app-server</label>}
        {failure && errors[failure] && <p role="alert">{errors[failure]}</p>}
      </section><footer className="cfg-dialog-footer"><div><button className="co-secondary" onClick={close}>{checking ? '取消检查' : '取消'}</button>
        {failure === 'not-directory' ? <button className="co-primary" onClick={selectedConfigurationId ? () => onPrepared(selectedConfigurationId) : onManual}>{selectedConfigurationId ? '返回连接' : '手动选择文件夹'}</button>
          : <button className="co-primary" disabled={checking} onClick={rescan ? onRescan : () => void prepare()}>{rescan ? '重新扫描' : checking ? '正在检查…' : '读取并预览'}<Icon name={rescan ? 'replay' : 'right'} /></button>}</div></footer>
    </div>
  </Dialog>;
}
