import { useEffect, useRef, useState } from 'react';
import type { AgentConfiguration, ConfigurationProvider, ConfigurationsState } from '../../shared/configurations.js';
import type { ManagementBridge } from './management-store.js';
import type { Inspection } from '../../shared/pi-preflight.js';
import type { LocationSelection } from '../../shared/configuration-locations.js';
import { findingSummary } from './connection-copy.js';
import { Dialog } from './components/Dialog.js';
import { Icon } from './components/icons.js';
import { providerLabels } from './home-projection.js';

export function ManualConnectionDialog({ existing, records, bridge, onClose, onSaved, run, busy, error }: {
  existing: AgentConfiguration | null; records: AgentConfiguration[]; bridge: ManagementBridge;
  onClose: () => void; onSaved: (id: string) => void; run: (action: () => Promise<ConfigurationsState>) => Promise<boolean>; busy: boolean; error: string;
}) {
  const [step, setStep] = useState(0);
  const [path, setPath] = useState(existing?.targetPath ?? '');
  const [approved, setApproved] = useState(false);
  const [provider, setProvider] = useState<ConfigurationProvider | ''>(existing?.provider ?? '');
  const [name, setName] = useState(existing?.name ?? '个人配置');
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [checking, setChecking] = useState(false);
  const [localError, setLocalError] = useState('');
  const generation = useRef(0);
  const savedId = useRef(existing?.id ?? '');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [step]);
  const duplicate = records.some(record => record.id !== existing?.id && record.provider === provider && record.targetPath === path);
  const ready = approved && !!provider && !duplicate && (provider !== 'pi' || !!inspection);
  function acceptFolder(choice: LocationSelection): choice is string {
    if (choice === null) return false;
    if (typeof choice !== 'string') {
      setPath(''); setApproved(false); setInspection(null); setStep(0);
      setLocalError('请选择配置文件夹本身，不要选择文件或链接。');
      return false;
    }
    setPath(choice); setApproved(true); setStep(1);
    return true;
  }
  async function choose() {
    const request = ++generation.current; setChecking(true); setLocalError('');
    try {
      const choice = await bridge.locations.choose();
      if (request === generation.current && acceptFolder(choice)) setInspection(null);
    } catch { if (request === generation.current) setLocalError('没能选中这个文件夹。'); }
    finally { if (request === generation.current) setChecking(false); }
  }
  async function validate() {
    const request = ++generation.current; setChecking(true); setLocalError('');
    try {
      const selected = approved ? path : await bridge.locations.authorize(path);
      if (request !== generation.current || !acceptFolder(selected)) return;
      if (provider === 'pi') {
        const result = await bridge.locations.inspect(selected, provider);
        if (request === generation.current) setInspection(result);
      }
    } catch { if (request === generation.current) setLocalError('无法检查这个文件夹。'); }
    finally { if (request === generation.current) setChecking(false); }
  }
  const labels = ['选择配置文件夹', '选择 Agent', '命名连接'];
  return <Dialog label={existing ? '更换配置位置' : '手动添加'} className="cfg-page cfg-dialog" onClose={onClose}>
    <div className="cfg-dialog-shell"><header className="cfg-dialog-header"><div className="cfg-dialog-title"><span className="cfg-dialog-emblem"><Icon name="folder" /></span><h2 id="manual-step-title" ref={heading} tabIndex={-1}>{labels[step]}</h2></div><button className="cfg-dialog-close" aria-label="关闭手动配置" onClick={onClose}><Icon name="close" /></button></header>
      <section className="cfg-dialog-body">
        {step === 0 && path && <div><code className="cfg-file-path">{path}</code><button className="co-secondary" disabled={checking} onClick={() => void choose()}>换个文件夹</button></div>}
        {step === 1 && <><p className="cfg-dialog-path">{path}</p>
          <select id="manual-provider" aria-labelledby="manual-step-title" value={provider} disabled={!!existing || checking} onChange={event => { setProvider(event.target.value as ConfigurationProvider); setInspection(null); }}><option value="">选择 Agent 类型</option>{Object.entries(providerLabels).map(([id, label]) => <option key={id} value={id}>{label}{!['pi', 'claude', 'codex', 'antigravity'].includes(id) ? '（暂不支持）' : ''}</option>)}</select>
          {checking ? <p role="status">正在检查文件夹…</p> : duplicate ? <p role="alert">这个文件夹已经添加过了。</p> : inspection?.findings.map(finding => <p key={finding}>{findingSummary[finding]}</p>)}
          {provider === 'pi' && <button className="co-secondary" disabled={checking} onClick={() => void validate()}>{inspection ? '重新检查' : '检查位置'}</button>}
        </>}
        {step === 2 && <div className="cfg-name-field"><input aria-labelledby="manual-step-title" id="manual-name" maxLength={40} value={name} onChange={event => setName(event.target.value)} /></div>}
        {(localError || error) && <p role="alert">{localError || error}</p>}
      </section>
      <footer className="cfg-dialog-footer"><div>{step > 0 && <button className="co-secondary" disabled={busy || checking} onClick={() => { generation.current++; setChecking(false); setStep(value => value - 1); }}>上一步</button>}
        <button className="co-primary" disabled={busy || checking || (step > 0 && !ready) || (step === 2 && !name.trim())} onClick={() => {
          if (step === 0) void (path ? validate() : choose()); else if (step === 1) setStep(2); else void run(async () => {
            if (existing) { const result = await bridge.configurations.changeTarget(existing.id, path); if (result.notice !== 'none') return result; return bridge.configurations.rename(existing.id, name); }
            const result = await bridge.configurations.create({ name, provider: provider as ConfigurationProvider, targetPath: path });
            savedId.current = result.records.find(record => record.provider === provider && record.targetPath === path)?.id ?? '';
            return result;
          }).then(saved => { if (saved) onSaved(savedId.current); });
        }}>{step === 0 ? path ? '使用这个文件夹' : '选择文件夹' : step === 1 ? '下一步' : existing ? '保存' : '添加连接'}<Icon name={step === 2 ? 'check' : 'right'} /></button>
      </div></footer>
    </div>
  </Dialog>;
}
