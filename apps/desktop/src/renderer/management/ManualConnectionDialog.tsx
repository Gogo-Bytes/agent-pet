import { useEffect, useRef, useState } from 'react';
import type { AgentConfiguration, ConfigurationProvider, ConfigurationsState } from '../../shared/configurations.js';
import type { ManagementBridge } from './management-store.js';
import type { Inspection } from '../../shared/pi-preflight.js';
import { findingSummary } from './connection-copy.js';
import { Dialog } from './components/Dialog.js';
import { Icon } from './components/icons.js';
import { providerLabels } from './home-projection.js';

export function ManualConnectionDialog({ existing, path, records, bridge, onChoose, onClose, onSaved, run, busy, error }: {
  existing: AgentConfiguration | null; path: string; records: AgentConfiguration[]; bridge: ManagementBridge;
  onChoose(): void; onClose(): void; onSaved(id: string): void; run: (action: () => Promise<ConfigurationsState>) => Promise<boolean>; busy: boolean; error: string;
}) {
  const [naming, setNaming] = useState(false);
  const [provider, setProvider] = useState<ConfigurationProvider | ''>(existing?.provider ?? '');
  const [name, setName] = useState('个人配置');
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState('');
  const generation = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [naming]);
  useEffect(() => { setInspection(null); setCheckError(''); }, [path]);
  const duplicate = records.some(record => record.id !== existing?.id && record.provider === provider && record.targetPath === path);
  const checked = inspection?.target.path === path;
  const ready = !!provider && path !== existing?.targetPath && !duplicate && (provider !== 'pi' || checked);
  const locked = busy || checking;
  async function inspect() {
    const request = ++generation.current; setChecking(true); setCheckError(''); setInspection(null);
    try { const result = await bridge.locations.inspect(path, 'pi'); if (request === generation.current) setInspection(result); }
    catch { if (request === generation.current) setCheckError('无法检查这个文件夹。'); }
    finally { if (request === generation.current) setChecking(false); }
  }
  async function next() {
    if (!ready || locked || !provider) return;
    if (!existing && !naming) { setNaming(true); return; }
    let id = existing?.id;
    const saved = await run(async () => {
      if (existing) return bridge.configurations.changeTarget(existing.id, path);
      const result = await bridge.configurations.create({ name, provider, targetPath: path });
      id = result.records.find(record => record.provider === provider && record.targetPath === path)?.id;
      return result;
    });
    if (saved && id) onSaved(id);
  }
  const title = existing ? `更换「${existing.name}」的配置位置` : naming ? '命名连接' : '选择 Agent';
  return <Dialog label={title} className="cfg-page cfg-dialog cfg-compact-dialog" onClose={() => { if (!busy) onClose(); }}>
    <div className="cfg-dialog-shell"><header className="cfg-dialog-header"><div className="cfg-dialog-title"><Icon name="folder" /><h2 id="manual-step-title" ref={heading} tabIndex={-1}>{title}</h2></div>
      <button className="cfg-dialog-close" aria-label="关闭手动配置" disabled={busy} onClick={onClose}><Icon name="close" /></button></header>
      <section className="cfg-dialog-body">
        {naming ? <div className="cfg-name-field"><input disabled={locked} aria-labelledby="manual-step-title" id="manual-name" maxLength={40} value={name} onChange={event => setName(event.target.value)} /></div> : <>
          <dl className="cfg-write-target">{existing && <><dt>原位置</dt><dd><code>{existing.targetPath}</code></dd></>}
            <dt>{existing ? '新位置' : '配置文件夹'}</dt><dd><code>{path}</code></dd></dl>
          <button className="cfg-text-button" disabled={locked} onClick={onChoose}>换个文件夹</button>
          {!existing && <select id="manual-provider" aria-labelledby="manual-step-title" value={provider} disabled={locked} onChange={event => { setProvider(event.target.value as ConfigurationProvider); setInspection(null); setCheckError(''); }}><option value="">选择 Agent 类型</option>{Object.entries(providerLabels).map(([id, label]) => <option key={id} value={id}>{label}{!['pi', 'claude', 'codex', 'antigravity'].includes(id) ? '（仅保存记录）' : ''}</option>)}</select>}
          {duplicate ? <p role="alert">这个文件夹已经添加过了。</p> : provider === 'pi' && <>
            <p>读取 settings.json 和扩展清单，检查扩展入口和忽略文件。</p>
            <button className="co-secondary" disabled={locked} onClick={() => void inspect()}>{checking ? '正在检查…' : checked ? '重新检查' : '检查位置'}</button>
            {checked && [...new Set(inspection.findings.map(finding => findingSummary[finding]))].map(message => <p key={message}>{message}</p>)}
          </>}
        </>}
        {(checkError || error) && <p role="alert">{checkError || error}</p>}
      </section>
      <footer className="cfg-dialog-footer"><div>{naming ? <button className="co-secondary" disabled={locked} onClick={() => setNaming(false)}>上一步</button> : <button className="co-secondary" disabled={busy} onClick={onClose}>取消</button>}
        <button className="co-primary" disabled={locked || !ready || (naming && !name.trim())} onClick={() => void next()}>{existing ? '更换位置' : naming ? '添加连接' : '下一步'}</button>
      </div></footer>
    </div>
  </Dialog>;
}
