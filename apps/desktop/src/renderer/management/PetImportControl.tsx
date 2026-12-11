import { useEffect, useRef, useState } from 'react';
import type { PetAssetsApi, PetImportPreview } from '../../shared/pet-assets.js';
import { GlassButton } from '../shared/ui/Glass.js';
import { Modal, ModalButton, ModalCard } from './components/Modal.js';
import { Icon } from './components/icons.js';
import './pet-import.css';

const failures: Record<string, string> = {
  duplicate: '收藏中已有相同 id 的宠物。', limit: '宠物收藏已达到数量上限。',
  busy: '暂时无法选择文件夹，请稍后重试。', 'saved-invalid': '收藏记录无法读取，已停止导入。',
  'not-supported': '当前环境不支持宠物导入。',
  'not-directory': '无法使用所选位置，请重新选择宠物文件夹。',
  'missing-manifest': '请确认所选文件夹中有可读取的 pet.json（不超过 64 KiB）。',
  'invalid-manifest': '请检查 pet.json 的格式和必填项。',
  'invalid-asset-id': 'pet.json 的 id 限 1–64 个小写英文字母、数字或连字符，不能以连字符开头。',
  'missing-model': '请确认所选文件夹中有可读取的 pet.glb（不超过 64 MiB）。',
  'invalid-model': '请将 pet.json 的 model 设为 pet.glb，并使用不依赖外部文件的 GLB 模型。',
  'inspection-failed': '未能检查宠物文件夹，请重新选择。',
};
const previewFailed = '未能预览这个宠物，请重新选择文件夹。';

export function PetImportControl({ api, disabled, onImported }: {
  api: PetAssetsApi; disabled: boolean; onImported: (id: string) => void;
}) {
  const [preview, setPreview] = useState<PetImportPreview | null>(null);
  const [busy, setBusy] = useState<'choosing' | 'confirming' | 'cancelling' | null>(null);
  const [error, setError] = useState('');
  const mounted = useRef(false);
  const working = useRef<typeof busy>(null);
  const pending = useRef<PetImportPreview | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const value = pending.current; pending.current = null;
      if (value) void api.cancel(value.token).catch(() => {});
    };
  }, [api]);
  useEffect(() => {
    if (returnFocus.current && !preview && !busy && !disabled) {
      trigger.current?.focus({ preventScroll: true }); returnFocus.current = false;
    }
  }, [preview, busy, disabled]);
  async function close() {
    // A confirmed install cannot be undone by dismissing the dialog.
    if (working.current === 'confirming' || working.current === 'cancelling') return;
    if (pending.current) {
      working.current = 'cancelling'; setBusy('cancelling');
      try { await api.cancel(pending.current.token); pending.current = null; }
      catch { if (mounted.current) setError('没能取消预览。也可以关闭管理窗口。'); return; }
      finally { working.current = null; if (mounted.current) setBusy(null); }
    }
    if (mounted.current) { setPreview(null); setError(''); }
  }
  async function choose() {
    if (working.current || disabled) return;
    returnFocus.current = true;
    working.current = pending.current ? 'cancelling' : 'choosing'; setBusy(working.current); setError('');
    try {
      if (pending.current) {
        try { await api.cancel(pending.current.token); }
        catch { if (mounted.current) setError('没能取消上一次预览，请重试。'); return; }
        pending.current = null; if (mounted.current) setPreview(null);
      }
      if (!mounted.current) return;
      working.current = 'choosing'; setBusy('choosing');
      const result = await api.choose();
      if (!mounted.current) {
        if (result.ok) await api.cancel(result.preview.token);
        return;
      }
      if (result.ok) { pending.current = result.preview; setPreview(result.preview); }
      else if (result.reason !== 'cancelled') setError(failures[result.reason] ?? previewFailed);
    } catch { if (mounted.current) setError(previewFailed); }
    finally { working.current = null; if (mounted.current) setBusy(null); }
  }
  async function confirm() {
    const value = pending.current;
    if (!value || working.current || disabled) return;
    working.current = 'confirming'; setBusy('confirming'); setError('');
    try {
      const result = await api.confirm(value.token);
      if (!mounted.current) return;
      if ('reason' in result) {
        setError(result.reason === 'expired' ? '预览已过期，请重新选择文件夹。' : '导入未完成。原有文件没有被覆盖，新写入的文件可能还在。');
      } else if (result.records.some(asset => asset.id === value.manifest.id)) {
        onImported(value.manifest.id);
      } else setError('收藏中没有找到这只宠物。');
    } catch {
      if (mounted.current) setError('未能确认导入结果，请先查看收藏。');
    } finally {
      pending.current = null; working.current = null;
      if (mounted.current) { setBusy(null); setPreview(null); }
    }
  }
  const confirming = busy === 'confirming';
  const locked = confirming || busy === 'cancelling';
  const licenseLabel = preview && preview.manifest.license && preview.manifest.license !== 'LicenseRef-UserSupplied-Unverified'
    ? preview.manifest.license
    : '自定义素材';
  return <>
    <GlassButton ref={trigger} className="pet-import-open" disabled={disabled || !!busy} onClick={() => void choose()}><Icon name="plus" />{busy === 'choosing' ? '正在读取…' : '添加宠物'}</GlassButton>
    {!preview && error && <p className="pet-import-error" role="alert">{error}</p>}
    {preview && (
      <Modal
        size="sm"
        icon="pet"
        title="导入宠物"
        closeLabel="关闭导入弹窗"
        closeDisabled={locked}
        initialFocusRef={cancelButton}
        onClose={() => void close()}
        footer={
          <>
            <ModalButton ref={cancelButton} variant="secondary" disabled={locked} onClick={() => void close()}>取消</ModalButton>
            <ModalButton variant="primary" disabled={disabled || !!busy} onClick={() => void confirm()}>
              {confirming ? '正在导入…' : '加入收藏'}
            </ModalButton>
          </>
        }
      >
        <ModalCard>
          <div className="ap-modal-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              <span className="ap-modal-emblem" style={{ width: 42, height: 42, borderRadius: 13 }} aria-hidden="true">
                <Icon name="pet" size={22} />
              </span>
              <div style={{ minWidth: 0 }}>
                <strong style={{ display: 'block', fontSize: 15, fontWeight: 700, color: '#352e4d', overflowWrap: 'anywhere' }}>{preview.manifest.id}</strong>
                <span style={{ fontSize: 12, color: '#746b8c' }}>
                  模型大小 {preview.modelBytes < 1024 * 1024 ? `${Math.ceil(preview.modelBytes / 1024)} KB` : `${(preview.modelBytes / 1024 / 1024).toFixed(1)} MB`} · {licenseLabel}
                </span>
              </div>
            </div>
            <ModalButton size="sm" variant="secondary" disabled={disabled || !!busy} onClick={() => void choose()}>重新选择</ModalButton>
          </div>
          <p className="ap-modal-lead">复制到收藏，不改原文件夹，也不更换 Agent 的宠物。</p>
        </ModalCard>
        {error && <p className="ap-modal-alert" role="alert">{error}</p>}
      </Modal>
    )}
  </>;
}
