import { useRef } from 'react';
import type { AgentConfiguration } from '../../shared/configurations.js';
import { Modal, ModalButton, ModalCard } from './components/Modal.js';
import { petLabel } from './home-projection.js';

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
  return (
    <Modal
      size="sm"
      icon="trash"
      tone="danger"
      title="移除此连接？"
      closeLabel="取消移除"
      closeDisabled={busy}
      initialFocusRef={cancel}
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          <ModalButton ref={cancel} variant="secondary" disabled={busy} onClick={onClose}>{impact ? '取消' : '关闭'}</ModalButton>
          {impact && <ModalButton variant="danger" disabled={busy} onClick={onRemove}>{busy ? '正在移除…' : '确认移除'}</ModalButton>}
        </>
      }
    >
      <ModalCard>
        <strong style={{ fontSize: 15, fontWeight: 700, color: '#352e4d' }}>{record.name}</strong>
        <p className="ap-modal-lead">
          {impact?.text ?? (record.connection?.mode === 'development-env' ? '这条连接由开发环境管理，不能在这里移除。' : '无法确认移除会改动哪些文件，暂不能移除这条连接。')}
        </p>
        <code className="ap-modal-code">{impact?.path ?? record.targetPath}</code>
      </ModalCard>
      {impact && record.pet && <p className="ap-modal-lead">也会解除与「{petLabel(record.pet.assetId, record.pet.name)}」的绑定，不删除宠物。</p>}
      {error && <p className="ap-modal-alert" role="alert">{error}</p>}
    </Modal>
  );
}
