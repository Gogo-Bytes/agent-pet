import { useEffect, useRef, useState } from 'react';
import type { AgentConfiguration, ConfigurationProvider, ConfigurationsState } from '../../shared/configurations.js';
import type { ManagementBridge } from './management-store.js';
import type { Inspection } from '../../shared/pi-preflight.js';
import { findingSummary } from './connection-copy.js';
import { Modal, ModalButton, ModalCard, ModalSelect } from './components/Modal.js';
import { providerLabels } from './home-projection.js';

// A folder name is only a suggestion. Checking it and deploying still require explicit actions.
function suggestedProvider(path: string): ConfigurationProvider | '' {
  if (path.endsWith('/.pi/agent')) return 'pi';
  if (path.endsWith('/.claude')) return 'claude';
  if (path.endsWith('/.codex')) return 'codex';
  if (path.endsWith('/.agents') || path.endsWith('/.gemini/config')) return 'antigravity';
  return '';
}

function suggestedName(provider: ConfigurationProvider, records: AgentConfiguration[]): string {
  const label = providerLabels[provider];
  const names = new Set(records.map(record => record.name));
  let name = label;
  for (let n = 2; names.has(name); n++) name = `${label} ${n}`;
  return name;
}

export function ManualConnectionDialog({ existing, path, records, bridge, onChoose, onClose, onSelect, run, busy, error }: {
  existing: AgentConfiguration | null; path: string; records: AgentConfiguration[]; bridge: ManagementBridge;
  onChoose(): void; onClose(): void; onSelect(id: string): void; run: (action: () => Promise<ConfigurationsState>) => Promise<boolean>; busy: boolean; error: string;
}) {
  const [naming, setNaming] = useState(false);
  const [choice, setChoice] = useState<{ path: string; provider: ConfigurationProvider | '' } | null>(null);
  const provider = existing?.provider ?? (choice?.path === path ? choice.provider : suggestedProvider(path));
  const [customName, setCustomName] = useState<string | null>(null);
  const name = customName ?? (provider ? suggestedName(provider, records) : '');
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState('');
  const generation = useRef(0);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => {
    if (naming) {
      nameInput.current?.focus({ preventScroll: true });
      nameInput.current?.select();
    }
  }, [naming]);
  useEffect(() => { setInspection(null); setCheckError(''); }, [path]);
  const duplicate = records.find(record => record.id !== existing?.id && record.provider === provider && record.targetPath === path);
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
    if (saved && id) onSelect(id);
  }
  const title = existing ? `更换「${existing.name}」的配置位置` : naming ? '命名连接' : '手动添加连接';
  return (
    <Modal
      size="md"
      icon="folder"
      title={title}
      closeLabel="关闭手动配置"
      closeDisabled={busy}
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          {naming ? (
            <ModalButton variant="secondary" disabled={locked} onClick={() => setNaming(false)}>上一步</ModalButton>
          ) : (
            <ModalButton variant="secondary" disabled={busy} onClick={onClose}>取消</ModalButton>
          )}
          {duplicate && !existing && !naming ? (
            <ModalButton variant="primary" disabled={locked} onClick={() => onSelect(duplicate.id)}>查看已有连接</ModalButton>
          ) : <ModalButton variant="primary" disabled={locked || !ready || (naming && !name.trim())} onClick={() => void next()}>
            {existing ? '更换位置' : naming ? '添加连接' : '下一步'}
          </ModalButton>}
        </>
      }
    >
      {naming ? (
        <ModalCard>
          <div>
            <span className="ap-modal-label">{provider && providerLabels[provider]}</span>
            <code className="ap-modal-code">{path}</code>
          </div>
          <div>
            <label className="ap-modal-label" htmlFor="manual-name">连接名称</label>
            <input
              ref={nameInput}
              className="ap-modal-input"
              disabled={locked}
              id="manual-name"
              maxLength={40}
              value={name}
              onChange={event => setCustomName(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && name.trim()) {
                  event.preventDefault();
                  void next();
                }
              }}
            />
          </div>
        </ModalCard>
      ) : (
        <>
          <ModalCard>
            {existing && (
              <div>
                <span className="ap-modal-label">原位置</span>
                <code className="ap-modal-code">{existing.targetPath}</code>
              </div>
            )}
            <div className="ap-modal-row">
              <div>
                <span className="ap-modal-label">{existing ? '新位置' : '配置文件夹'}</span>
                <code className="ap-modal-code">{path}</code>
              </div>
              <ModalButton size="sm" variant="secondary" disabled={locked} onClick={onChoose}>换个文件夹</ModalButton>
            </div>
          </ModalCard>
          {!existing && (
            <div>
              <label className="ap-modal-label" htmlFor="manual-provider">Agent 类型</label>
              <ModalSelect
                id="manual-provider"
                aria-label="选择 Agent 类型"
                value={provider}
                disabled={locked}
                onChange={event => { setChoice({ path, provider: event.target.value as ConfigurationProvider | '' }); setInspection(null); setCheckError(''); }}
              >
                <option value="">选择 Agent 类型</option>
                {Object.entries(providerLabels).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}{!['pi', 'claude', 'codex', 'antigravity'].includes(id) ? '（仅保存记录）' : ''}
                  </option>
                ))}
              </ModalSelect>
            </div>
          )}
          {duplicate ? (
            <p className="ap-modal-alert" role="alert">这个文件夹已经添加过了。</p>
          ) : provider === 'pi' && (
            <ModalCard tinted>
              <div className="ap-modal-row">
                <div>
                  <span className="ap-modal-label" style={{ marginBottom: 0 }}>
                    {checked ? '已完成位置检查' : '添加 pi 前需要先检查文件夹'}
                  </span>
                </div>
                <ModalButton size="sm" variant="ghost" disabled={locked} onClick={() => void inspect()}>
                  {checking ? '正在检查…' : checked ? '重新检查' : '检查位置'}
                </ModalButton>
              </div>
              {checked && [...new Set(inspection.findings.map(finding => findingSummary[finding]))].map(message => (
                <p className="ap-modal-lead" key={message}>{message}</p>
              ))}
            </ModalCard>
          )}
        </>
      )}
      {(checkError || error) && <p className="ap-modal-alert" role="alert">{checkError || error}</p>}
    </Modal>
  );
}
