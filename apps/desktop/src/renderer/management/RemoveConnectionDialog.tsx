import { useRef } from 'react';
import type { AgentConfiguration } from '../../shared/configurations.js';
import { Dialog } from './components/Dialog.js';
import { Icon } from './components/icons.js';

function removalImpact(record: AgentConfiguration): { path: string; text: string } | null {
  const recordOnly = { path: record.targetPath, text: '只移除这条连接记录，不改动本地文件。' };
  const { connection: pi, claude, codex, antigravity } = record;
  if (pi) {
    if (pi.deployedPath && pi.canRemove) return { path: pi.deployedPath,
      text: '移除这条连接，并撤回为它添加的 pi 扩展。' };
    return pi.canConfigure && pi.mode === 'desktop' && pi.saved === 'none' && pi.receiving === 'stopped' ? recordOnly : null;
  }
  const agent = claude ?? codex ?? antigravity;
  if (!agent) return record.availability === 'unsupported' ? recordOnly : null;
  if (!agent.configured) return agent.canConfigure ? recordOnly : null;
  if (claude?.mode === 'legacy-launcher') return { path: record.targetPath,
    text: '停用并移除这条连接记录，不改动本地配置。' };
  if (claude?.registeredTarget?.kind === 'plugin') return { path: claude.registeredTarget.path,
    text: '移除这条连接，并删除对应的观察插件。' };
  const rulesPath = claude?.registeredTarget?.kind === 'rules' ? claude.registeredTarget.path : codex?.registeredHooksPath ?? antigravity?.registeredHooksPath;
  return rulesPath ? { path: rulesPath,
    text: '移除这条连接，并撤回自动添加的观察规则，其他设置不受影响。' } : null;
}

export function RemoveConnectionDialog({ record, busy, error, onClose, onRemove }: {
  record: AgentConfiguration; busy: boolean; error: string; onClose(): void; onRemove(): void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const impact = removalImpact(record);
  return <Dialog label="移除此连接？" initialFocusRef={cancel} className="cfg-page cfg-dialog cfg-compact-dialog cfg-removal" onClose={() => { if (!busy) onClose(); }}>
    <div className="cfg-dialog-shell">
      <header className="cfg-dialog-header"><div className="cfg-dialog-title"><span className="cfg-dialog-emblem"><Icon name="trash" /></span><h2>移除此连接？</h2></div><button className="cfg-dialog-close" aria-label="取消移除" disabled={busy} onClick={onClose}><Icon name="close" /></button></header>
      <section className="cfg-dialog-body">
        <div className="cfg-remove-target"><strong>{record.name}</strong>
          <p>{impact?.text ?? (record.connection?.mode === 'development-env' ? '这条连接由开发环境管理，不能在这里移除。' : '无法确认移除会改动哪些文件，暂不能移除这条连接。')}</p>
          <code>{impact?.path ?? record.targetPath}</code>
        </div>
        {impact && record.pet && <p>也会解除与「{record.pet.name}」的绑定，不删除宠物。</p>}
        {error && <p role="alert">{error}</p>}
      </section>
      <footer className="cfg-dialog-footer"><div><button ref={cancel} className="cfg-secondary" disabled={busy} onClick={onClose}>{impact ? '取消' : '关闭'}</button>{impact && <button className="cfg-primary cfg-danger" disabled={busy} onClick={onRemove}>{busy ? '正在移除…' : '确认移除'}</button>}</div></footer>
    </div>
  </Dialog>;
}
