import { useEffect, useRef, useState } from 'react';
import type { AgentConfiguration, PetBinding } from '../../shared/configurations.js';
import type { PetAssetsApi, PetAssetsState } from '../../shared/pet-assets.js';
import { PetImportControl } from './PetImportControl.js';
import { GlassAction, GlassSurface, GlassToolbar } from '../shared/ui/Glass.js';
import { Icon, type IconName } from './components/icons.js';
import { Dialog } from './components/Dialog.js';
import { GlassDrawer } from './components/GlassDrawer.js';
import { petActions } from './ScenePet.js';
import { normalizePetAction } from '@agent-pet/pet-runtime';
import { providerSubtitle } from './home-projection.js';

export function PetsView({ visible, records, assets, importApi, avatarUrls, selectedAssetId, onSelectAsset, name, clips, action, busy, onName, onBind, onAction, onRemoveAsset, onOpenConnections, error, reduced }: {
  visible: boolean; records: AgentConfiguration[] | null; assets: PetAssetsState; importApi: PetAssetsApi; avatarUrls: Record<string, string>; selectedAssetId: string; onSelectAsset: (id: string) => void; name: string; clips: string[]; action: string; busy: boolean;
  onName: (value: string) => Promise<boolean>; onBind: (id: string, pet: PetBinding | null) => void;
  onAction: (value: string) => void; onRemoveAsset: (id: string) => Promise<boolean>; onOpenConnections: () => void;
  error: string; reduced: boolean;
}) {
  const [panel, setPanel] = useState<'pets' | 'agents' | null>(null);
  const [blockedAssetId, setBlockedAssetId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [motionsOpen, setMotionsOpen] = useState(false);
  const [petQuery, setPetQuery] = useState('');
  const [motionQuery, setMotionQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const motionTrigger = useRef<HTMLButtonElement>(null);
  const motionPickerRef = useRef<HTMLDivElement>(null);
  const nameTrigger = useRef<HTMLButtonElement>(null);
  const deleteCancelRef = useRef<HTMLButtonElement>(null);
  const nameAttempt = useRef(0);
  useEffect(() => () => { nameAttempt.current++; }, []);
  function endNameEdit() {
    nameAttempt.current++;
    setEditing(false);
    requestAnimationFrame(() => nameTrigger.current?.focus({ preventScroll: true }));
  }
  async function saveName() {
    const value = draft.trim();
    if (!value) { setNotice('名称不能为空。'); return; }
    const attempt = ++nameAttempt.current;
    try {
      const saved = await onName(value);
      if (attempt !== nameAttempt.current) return;
      if (saved) { setNotice(''); endNameEdit(); }
    } catch { if (attempt === nameAttempt.current) setNotice('名称保存失败，请重试。'); }
  }
  const motions = petActions.filter(value => clips.some(clip => normalizePetAction(clip) === value.id));
  const normalizedMotionQuery = motionQuery.trim().toLowerCase();
  const normalizedPetQuery = petQuery.trim().toLowerCase();
  const matchingMotions = motions.filter(motion => motion.label.toLowerCase().includes(normalizedMotionQuery));
  const matchingPets = assets.records.filter(asset => (asset.id === 'starter' ? name : asset.manifest.id).toLowerCase().includes(normalizedPetQuery));
  const normalizedAction = normalizePetAction(action);
  const bindingId = blockedAssetId ?? selectedAssetId;
  const bindingName = bindingId === 'starter' ? name : bindingId;
  const blockers = blockedAssetId ? records?.filter(record => record.pet?.assetId === blockedAssetId) : null;
  const boundRecords = records?.filter(record => record.pet?.assetId === selectedAssetId) ?? [];
  const selectedIndex = Math.max(0, assets.records.findIndex(asset => asset.id === selectedAssetId));
  function cycleAsset(delta: number) {
    if (assets.records.length < 2) return;
    onSelectAsset(assets.records[(selectedIndex + delta + assets.records.length) % assets.records.length]!.id);
  }
  const providerIcon = (provider: AgentConfiguration['provider']): IconName => provider === 'antigravity' ? 'sparkles' : provider === 'codex' ? 'command' : provider === 'claude' ? 'flower' : provider === 'pi' ? 'pi' : 'code';
  useEffect(() => { if (!visible) { setPanel(null); setConfirmDeleteId(null); setMotionsOpen(false); setMotionQuery(''); setEditing(false); } }, [visible]);
  useEffect(() => {
    if (!motionsOpen) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setMotionsOpen(false); setMotionQuery(''); motionTrigger.current?.focus(); } };
    const outside = (event: PointerEvent) => {
      if (motionPickerRef.current && !motionPickerRef.current.contains(event.target as Node)) { setMotionsOpen(false); setMotionQuery(''); }
    };
    window.addEventListener('keydown', close);
    window.addEventListener('pointerdown', outside);
    return () => { window.removeEventListener('keydown', close); window.removeEventListener('pointerdown', outside); };
  }, [motionsOpen]);
  function openPanel(value: 'pets' | 'agents') { setBlockedAssetId(null); setConfirmDeleteId(null); setPanel(value); setMotionsOpen(false); setMotionQuery(''); setPetQuery(''); }
  function closeBindings() { setPanel(blockedAssetId ? 'pets' : null); }
  function requestRemoval(id: string) {
    if (busy || !records) return;
    if (records.some(record => record.pet?.assetId === id)) { setBlockedAssetId(id); return; }
    setBlockedAssetId(null);
    setConfirmDeleteId(id);
  }
  async function confirmRemoval() {
    if (!confirmDeleteId || busy) return;
    const id = confirmDeleteId;
    setConfirmDeleteId(null);
    await onRemoveAsset(id);
  }
  return <>
    <div className="pet-identity">
      {editing ? <form className="pet-rename" onSubmit={event => { event.preventDefault(); if (!busy) void saveName(); }}>
        <label htmlFor="default-pet-name">默认宠物名</label>
        <input autoFocus id="default-pet-name" value={draft} disabled={busy} maxLength={40} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); endNameEdit(); } }} />
        <button disabled={busy || !draft.trim()}>保存</button><button type="button" onClick={endNameEdit}>取消</button>
      </form> : <div className="pet-title-row"><h1 className="pet-asset-name">{selectedAssetId === 'starter' ? name : selectedAssetId}</h1>
        {selectedAssetId === 'starter' && <button ref={nameTrigger} className="pet-name-edit" aria-label="修改宠物名称" title="修改宠物名称" disabled={busy}
          onClick={() => { setDraft(name); setNotice(''); setEditing(true); }}><Icon name="edit" size={16} /></button>}</div>}
      <div className={`pet-binding-tags${boundRecords.length > 5 ? ' is-collapsed' : ''}`} aria-label="使用这个宠物的 Agent">
        {boundRecords.map(record => <GlassSurface as="span" className="pet-binding-tag" key={record.id} title={[record.name, providerSubtitle(record)].filter(Boolean).join(' · ')}>
          <i><Icon name={providerIcon(record.provider)} size={16} /></i><span>{record.name}</span><button disabled={busy} aria-label={`解除「${record.name}」与此宠物的绑定`} onClick={() => onBind(record.id, null)}><Icon name="close" /></button>
        </GlassSurface>)}
        <button className="pet-tag-add flat-icon-button" onClick={() => records?.length ? openPanel('agents') : onOpenConnections()}><Icon name={records ? 'plus' : 'link'} />{!records ? '查看连接' : records.length ? '选 Agent' : '去添加连接'}</button>
      </div>
    </div>
    <GlassToolbar className="pet-cycle" aria-label="宠物切换"><GlassAction iconOnly aria-label="上一个宠物" disabled={assets.records.length < 2} onClick={() => cycleAsset(-1)}><Icon name="left" /></GlassAction>
      <GlassAction className="pet-grid-open" aria-label="打开宠物收藏" onClick={() => openPanel('pets')}><Icon name="grid" /><small>{assets.records.length ? `${selectedIndex + 1} / ${assets.records.length}` : '0 / 0'}</small></GlassAction>
      <GlassAction iconOnly aria-label="下一个宠物" disabled={assets.records.length < 2} onClick={() => cycleAsset(1)}><Icon name="right" /></GlassAction></GlassToolbar>
    <div ref={motionPickerRef} className="pet-animation-picker"><GlassToolbar className="pet-animation-toolbar" aria-label="动画预览"><GlassAction iconOnly disabled={!motions.length} aria-label="重新播放当前动画" onClick={() => onAction(action)}><Icon name="replay" /></GlassAction>
      <button ref={motionTrigger} className="glass-action" disabled={!motions.length} aria-label="选择动画" aria-expanded={motionsOpen} aria-controls="motion-palette" onClick={() => setMotionsOpen(value => { if (value) setMotionQuery(''); return !value; })}><Icon name="play" />{motions.find(value => value.id === normalizePetAction(action))?.label ?? (motions.length ? '选择动作' : '静态展示')}<Icon name={motionsOpen ? 'up' : 'down'} /></button></GlassToolbar>
      {motionsOpen && <GlassSurface material="panel" as="section" className="motion-palette" id="motion-palette" aria-label="选择动画">
        {motions.length > 6 && <label className="surface-search glass-inset"><Icon name="search" /><input aria-label="搜索动画" value={motionQuery} placeholder="搜索动作" onChange={event => setMotionQuery(event.target.value)} /></label>}
        <div className="motion-list">{matchingMotions.map(value => <button className="glass-choice" key={value.id} aria-pressed={normalizedAction === value.id} onClick={() => onAction(value.id)}><span>{value.label}</span><Icon name={normalizedAction === value.id ? 'check' : 'play'} /></button>)}</div>
        {motionQuery && !matchingMotions.length && <p className="collection-empty" role="status">没有找到匹配的动作</p>}
      </GlassSurface>}
    </div>
    {!panel && (notice || error) && <p className="pet-notice" role={error ? 'alert' : 'status'}>{error || notice}</p>}
    {panel === 'pets' && <GlassDrawer label="宠物收藏" reduced={reduced} onClose={() => setPanel(null)}>
      {assets.records.length > 4 && <label className="collection-search glass-inset"><Icon name="search" /><input autoFocus aria-label="搜索宠物" placeholder="搜索宠物" value={petQuery} onChange={event => setPetQuery(event.target.value)} /></label>}
      <div className="pet-avatar-grid">{matchingPets.map(asset =>
        <div className="pet-card" key={asset.id}>
          <button type="button" className="pet-card-select" aria-pressed={asset.id === selectedAssetId} onClick={() => { onSelectAsset(asset.id); setNotice(''); setBlockedAssetId(null); }}><span className="pet-card-icon">{avatarUrls[asset.id] ? <img src={avatarUrls[asset.id]} alt="" /> : <Icon name="pet" size={28} />}</span><span className="avatar-name">{asset.id === 'starter' ? name : asset.manifest.id}</span></button>
          {asset.source === 'imported' && records && <button type="button" className="pet-card-delete" disabled={busy} aria-label={`从收藏删除「${asset.id}」`} onClick={() => requestRemoval(asset.id)}><Icon name="close" size={16} /></button>}
        </div>)}
      </div>
      {!matchingPets.length && <p className="collection-empty" role="status">没有找到宠物</p>}
      {!!blockers?.length && <div className="collection-usage"><p role="status">删除「{blockedAssetId}」前，请先解除与{blockers.map(record => `「${record.name}」`).join('、')}的绑定。</p>
        <button className="cfg-text-button" onClick={() => setPanel('agents')}>管理绑定</button></div>}
      {visible && <PetImportControl api={importApi} disabled={busy} onImported={onSelectAsset} />}
      {(error || notice) && <p role={error ? 'alert' : 'status'}>{error || notice}</p>}
    </GlassDrawer>}
    {panel === 'agents' && <Dialog label={`谁用「${bindingName}」？`} className="pet-dialog" onClose={closeBindings}>
      <header><h2>谁用「{bindingName}」？</h2><button type="button" aria-label="关闭绑定窗口" onClick={closeBindings}><Icon name="close" /></button></header>
      <div className="pet-agent-options">{records?.map(record => {
        const selected = record.pet?.assetId === bindingId, subtitle = providerSubtitle(record);
        return <button key={record.id} disabled={busy} aria-pressed={selected} onClick={() => onBind(record.id, selected ? null : { assetId: bindingId, name })}>
          <Icon name="link" /><span>{record.name}{subtitle && <><br /><small>{subtitle}</small></>}
            {record.pet && !selected && <><br /><small>正在用：{record.pet.assetId === 'starter' ? record.pet.name : record.pet.assetId}</small></>}</span>
          <small className="pet-agent-action">{selected ? '解除绑定' : record.pet ? '改用这只' : '绑定'}</small></button>;
      })}</div>
      {!records?.length && <button className="cfg-text-button" onClick={onOpenConnections}>{records ? '去添加连接' : '查看连接'}</button>}
      <button className="dialog-done" onClick={closeBindings}>完成</button>{error && <p role="alert">{error}</p>}
    </Dialog>}
    {confirmDeleteId && <Dialog label={`删除「${confirmDeleteId}」`} className="pet-dialog" initialFocusRef={deleteCancelRef} onClose={() => setConfirmDeleteId(null)}>
      <header><h2>删除「{confirmDeleteId}」？</h2><button type="button" aria-label="取消删除" onClick={() => setConfirmDeleteId(null)}><Icon name="close" /></button></header>
      <p>只会从宠物收藏中移除，原文件夹保持不变。</p>
      <div className="pet-dialog-actions">
        <button ref={deleteCancelRef} type="button" className="pet-dialog-cancel" onClick={() => setConfirmDeleteId(null)}>取消</button>
        <button type="button" className="pet-dialog-danger" disabled={busy} onClick={() => void confirmRemoval()}>删除</button>
      </div>
    </Dialog>}
  </>;
}
