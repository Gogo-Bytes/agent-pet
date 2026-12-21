import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { defaultPreferences, type ManagementState, type PreferencePatch } from '../../shared/preferences.js';
import { configurationOnline, type ConfigurationsState } from '../../shared/configurations.js';
import { createManagementStore, type ManagementBridge } from './management-store.js';
import { CompanionScene } from './CompanionScene.js';
import { PetsView } from './PetsView.js';
import { ConnectionsView, recordSummary } from './ConnectionsView.js';
import { SettingsView } from './SettingsView.js';
import { Icon } from './components/icons.js';
import { GlassButton } from '../shared/ui/Glass.js';
import { releaseModelUrl } from '../shared/release-model-url.js';
import { projectConnectionTasks } from './connection-tasks.js';
import { connectionLabels, projectHomePets, providerSubtitle } from './home-projection.js';
import { Modal } from './components/Modal.js';
import { PetBindingDialog } from './PetBindingDialog.js';
import { connectionNoticeText } from './connection-copy.js';

const emptyPetAssets = { version: 1 as const, records: [] };
const pages = [['home', 'home', '首页'], ['pets', 'pet', '宠物'], ['connections', 'link', '连接'], ['settings', 'settings', '设置']] as const;
const notices: Record<ConfigurationsState['notice'], string> = {
  none: '', invalid: '输入无效，请检查名称和位置。', duplicate: '这个配置已添加，请选择其他位置。',
  'not-found': '配置已移除，请返回列表。', busy: '前一操作尚未完成，请稍后重试。',
  'save-failed': '没能保存连接记录。',
  'saved-invalid': '无法读取连接记录。请保留原文件，重新打开应用。',
  'withdraw-first': '请先移除此连接，再添加新的文件夹。', retained: '未能完整移除连接。',
  'removed-save-failed': connectionNoticeText['removed-save-failed'],
  unsupported: '此 Agent 接入尚未支持。', limit: '已达到配置数量上限，请移除不需要的配置。',
};
type Page = (typeof pages)[number][0];

function EmptyHome({ state, readFailed, openPage, failedId, pickPet }: { failedId: string | undefined; state: ConfigurationsState | null; readFailed: boolean; openPage: (page: Page, reviewId?: string) => void; pickPet: (() => void) | undefined }) {
  if (!state) return readFailed ? null : <p role="status">正在读取连接…</p>;
  if (state.notice === 'saved-invalid') return <p role="alert">{notices['saved-invalid']}</p>;
  const first = state.records.length === 0;
  if (pickPet) return <>
    <h1>还没给在线的 Agent 选宠物</h1>
    <GlassButton flat aria-haspopup="dialog" onClick={pickPet}>去选宠物</GlassButton>
  </>;
  if (failedId) return <>
    <h1>连接需要处理</h1>
    <GlassButton flat onClick={() => openPage('connections', failedId)}>查看连接</GlassButton>
  </>;
  const allPaused = !first && state.records.every(record =>
    (record.connection?.saved === 'disabled' && record.connection.receiving === 'stopped') ||
    record.claude?.status === 'disabled' ||
    record.codex?.status === 'disabled' ||
    record.antigravity?.status === 'disabled',
  );
  return <>
    <h1>{first ? '还没有连接' : allPaused ? '所有连接都已暂停' : '还没有在线宠物'}</h1>
    <GlassButton flat onClick={() => openPage('connections')}>{first ? '去添加连接' : '查看连接'}</GlassButton>
  </>;
}

export function ManagementApp({ bridge = window.management }: { bridge?: ManagementBridge }) {
  const store = useMemo(() => createManagementStore(bridge), [bridge]);
  const petAssets = useMemo(() => bridge.petAssets ?? { getState: async () => ({ version: 1 as const, records: [] }), getModel: async () => null, getAvatar: async () => null, choose: async () => ({ ok: false as const, reason: 'not-supported' }), confirm: async () => ({ version: 1 as const, records: [] }), remove: async () => ({ version: 1 as const, records: [] }), cancel: async () => {}, subscribe: () => () => {} }, [bridge]);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [page, setPage] = useState<Page>('home');
  const [reviewId, setReviewId] = useState<string>();
  const [picker, setPicker] = useState<{ targetId?: string } | null>(null);
  const [error, setError] = useState('');
  const [windowError, setWindowError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  const [clips, setClips] = useState<string[]>([]);
  const [action, setAction] = useState('Idle');
  const [replay, setReplay] = useState(0);
  const [selectedAssetId, setSelectedAssetId] = useState('starter');
  const [assetModels, setAssetModels] = useState<Record<string, string>>({});
  const [modelReadFailed, setModelReadFailed] = useState(false);
  const [assetAvatars, setAssetAvatars] = useState<Record<string, string>>({});
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const onClips = useCallback((values: string[]) => setClips(previous => previous.join() === values.join() ? previous : values), []);
  const preferences = snapshot.state?.preferences ?? defaultPreferences;
  const assets = snapshot.petAssets ?? emptyPetAssets;
  useEffect(() => {
    const preferred = preferences.petAssetId;
    if (assets.records.some(asset => asset.id === preferred) && preferred !== selectedAssetId) setSelectedAssetId(preferred);
  }, [assets.records, preferences.petAssetId, selectedAssetId]);
  const selectedAsset = assets.records.find(asset => asset.id === selectedAssetId) ?? assets.records[0];
  const assetAnimations = useMemo(() => Object.fromEntries(assets.records.filter(asset => asset.manifest.animations).map(asset => [asset.id, asset.manifest.animations!])), [assets.records]);
  const pets = useMemo(() => snapshot.configurations ? projectHomePets(snapshot.configurations, snapshot.sessions, preferences.petName) : [], [snapshot.configurations, snapshot.sessions, preferences.petName]);
  const modelAssetKey = useMemo(() => {
    const ids = new Set<string>();
    if (selectedAsset?.source === 'imported') ids.add(selectedAsset.id);
    pets.forEach(pet => { if (pet.assetId && pet.assetId !== 'starter') ids.add(pet.assetId); });
    return [...ids].sort().join(',');
  }, [pets, selectedAsset?.id, selectedAsset?.source]);
  const importedAssetIds = useMemo(() => assets.records.filter(asset => asset.source === 'imported').map(asset => asset.id), [assets.records]);
  useEffect(() => {
    if (!bridge.petAssets) return;
    let active = true; const urls: string[] = []; const entries: [string, string][] = [];
    setAssetModels({}); setModelReadFailed(false);
    void (async () => {
      for (const id of modelAssetKey ? modelAssetKey.split(',') : []) {
        if (!active) return;
        try {
          const bytes = await petAssets.getModel(id);
          if (!active) return;
          if (!bytes) { setModelReadFailed(true); continue; }
          const copy = new Uint8Array(bytes.byteLength); copy.set(bytes);
          const url = URL.createObjectURL(new Blob([copy.buffer], { type: 'model/gltf-binary' }));
          urls.push(url); entries.push([id, url]);
        } catch { if (active) setModelReadFailed(true); }
      }
      if (active) setAssetModels(Object.fromEntries(entries));
    })();
    return () => { active = false; urls.forEach(releaseModelUrl); };
  }, [modelAssetKey, assets.records, petAssets, bridge.petAssets]);
  useEffect(() => {
    if (!bridge.petAssets) return;
    let active = true; const urls: string[] = []; const entries: [string, string][] = [];
    setAssetAvatars({});
    void (async () => {
      for (const id of importedAssetIds) {
        if (!active) return;
        try {
          const asset = assets.records.find(value => value.id === id);
          const bytes = await petAssets.getAvatar(id);
          if (!bytes || !asset) continue;
          const copy = new Uint8Array(bytes.byteLength); copy.set(bytes);
          const extension = asset.manifest.avatar?.toLowerCase().split('.').pop();
          const type = extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg';
          const url = URL.createObjectURL(new Blob([copy.buffer], { type }));
          if (!active) { URL.revokeObjectURL(url); return; }
          urls.push(url); entries.push([id, url]);
        } catch { /* one invalid asset must not block the others */ }
      }
      if (active) setAssetAvatars(Object.fromEntries(entries));
    })();
    return () => { active = false; urls.forEach(url => URL.revokeObjectURL(url)); };
  }, [importedAssetIds, assets.records, petAssets, bridge.petAssets]);
  async function changeError(work: () => Promise<ManagementState | ConfigurationsState>, login = false): Promise<string> {
    if (pending.current) return '请等当前操作结束。';
    pending.current = true; setBusy(true); setError('');
    try {
      const value = await work();
      if (mounted.current && 'records' in value) store.acceptConfigurations(value);
      const failure = ('notice' in value ? notices[value.notice] : login ? value.login.error : value.preferenceError) ?? '';
      if (mounted.current) setError(failure);
      return failure;
    } catch {
      const failure = login ? '未能确认「登录时启动」的状态。' : '未能确认更改结果。';
      if (mounted.current) setError(failure);
      return failure;
    } finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  async function change(work: () => Promise<ManagementState | ConfigurationsState>, login = false): Promise<boolean> {
    return !(await changeError(work, login));
  }
  function openPage(next: Page, id?: string) { setError(''); setReviewId(id); setPage(next); }
  const configurations = snapshot.configurations;
  const savedInvalid = configurations?.notice === 'saved-invalid';
  const readableConfigurations = savedInvalid ? null : configurations;
  const records = readableConfigurations?.records ?? [];
  const unbound = records.filter(record => !record.pet && configurationOnline(record));
  const target = unbound.find(record => record.id === picker?.targetId);
  const labels = picker && connectionLabels(records);
  // Never substitute another online connection when the chosen one leaves.
  const dismissPicker = page !== 'home' || !unbound.length || (!!picker?.targetId && !target);
  useEffect(() => { if (dismissPicker) setPicker(null); }, [dismissPicker]);
  function pickPet() {
    setError('');
    setPicker(unbound.length === 1 ? { targetId: unbound[0]!.id } : {});
  }
  const tasks = useMemo(() => projectConnectionTasks(readableConfigurations, snapshot.sessions), [readableConfigurations, snapshot.sessions]);
  const failures = readableConfigurations?.records.filter(record => recordSummary(record).tone === 'error').map(record => record.id) ?? [];
  const configError = savedInvalid ? notices['saved-invalid'] : error || (configurations ? notices[configurations.notice] : '');
  return <div className="management-page"><main className="game-shell" data-reduced={preferences.reduced} data-native-chrome={bridge.nativeWindowControls}>
    <header className="game-topbar">
      <div className="game-titlebar-actions">
        {!bridge.nativeWindowControls && <div className="window-controls" role="group" aria-label="窗口操作">
          {([['minimize', '最小化窗口', 'minus'], ['toggle-maximize', '最大化或还原窗口', 'maximize'], ['close', '关闭窗口', 'close']] as const).map(([action, label, icon]) =>
            <button key={action} className={`window-control window-control-${action}`} aria-label={label} title={label}
              onClick={() => { setWindowError(''); void bridge.windowAction(action).catch(() => setWindowError('窗口操作失败，请重试。')); }}><Icon name={icon} size={16} /></button>)}
        </div>}
      </div>
    </header>
    {(windowError || snapshot.error || snapshot.state?.preferenceError) && <p className="app-alert" role="alert">{windowError || snapshot.error || snapshot.state?.preferenceError}{!windowError && snapshot.error && <button onClick={() => void store.retry()}>重新读取</button>}</p>}
    {modelReadFailed && <p className="app-alert" role="alert">有宠物模型无法读取，暂时用内置宠物显示。</p>}
    <div className="game-content">
      <CompanionScene pets={pets} page={page} preferences={preferences} action={action} replay={replay} modelUrl={selectedAsset?.source === 'imported' ? assetModels[selectedAsset.id] : undefined} animations={selectedAsset?.manifest.animations} modelUrls={assetModels} assetAnimations={assetAnimations} onClips={onClips}
        failures={failures} openConnection={id => openPage('connections', id)}
        unboundCount={unbound.length} pickPet={pickPet}
        emptyHome={<EmptyHome failedId={failures[0]} state={snapshot.configurations} readFailed={!!snapshot.error} openPage={openPage} pickPet={unbound.length ? pickPet : undefined} />}>
        <PetsView visible={page === 'pets'} records={readableConfigurations?.records ?? null} assets={assets} importApi={petAssets} avatarUrls={assetAvatars} selectedAssetId={selectedAsset?.id ?? 'starter'} name={preferences.petName} clips={clips} action={action} busy={busy} error={error} reduced={preferences.reduced}
          onName={petName => change(() => bridge.updatePreferences({ petName }))} onSelectAsset={id => { setSelectedAssetId(id); void change(() => bridge.updatePreferences({ petAssetId: id })); }} onBind={(id, pet) => void change(() => bridge.configurations.bindPet(id, pet))}
          onOpenConnections={() => openPage('connections')}
          onRemoveAsset={async id => {
            setError('');
            try {
              const result = await petAssets.remove(id);
              if ('reason' in result) {
                setError(result.reason === 'in-use' ? '还有 Agent 在用这只宠物。请先解除绑定。' : '无法确认哪些 Agent 在用这只宠物，没有删除。');
                return false;
              }
              if (selectedAssetId === id) setSelectedAssetId('starter');
              return true;
            } catch { setError('未能确认这只宠物是否已删除。'); return false; }
          }}
          onAction={value => { setAction(value); setReplay(previous => previous + 1); }} />
      </CompanionScene>
      {labels && !dismissPicker && (target
        ? <PetBindingDialog binding={target} name={labels.get(target.id)!} assets={assets} petName={preferences.petName}
            busy={busy || !!configurations?.busy} error={error} onClose={() => setPicker(null)}
            onBind={pet => change(() => bridge.configurations.bindPet(target.id, pet))} />
        : <Modal size="sm" icon="pet" title="选 Agent" onClose={() => setPicker(null)}>
            <div className="pet-agent-options">{unbound.map(record => (
              <button key={record.id} onClick={() => setPicker({ targetId: record.id })}>
                <span>{labels.get(record.id)} <small>{providerSubtitle(record)}</small></span>
                <small className="pet-agent-action">选宠物</small>
              </button>
            ))}</div>
          </Modal>)}
      <ConnectionsView tasks={tasks} failures={failures} reviewId={reviewId} visible={page === 'connections'} state={readableConfigurations} sessions={snapshot.sessions} loading={!configurations && !snapshot.error} assets={assets} petName={preferences.petName}
        bridge={bridge} run={change} busy={busy || !!configurations?.busy} error={configError} />
      <SettingsView visible={page === 'settings'} state={snapshot.state} busy={busy} error={error} onReadState={() => { setError(''); void store.retry(); }}
        onChange={(patch: PreferencePatch) => void change(() => bridge.updatePreferences(patch))} onLogin={enabled => void change(() => bridge.setLogin(enabled), true)}
        onReset={async turnOffLogin => {
          const { schemaVersion: _, petName: __, ...defaults } = defaultPreferences;
          const problem = await changeError(() => bridge.updatePreferences(defaults));
          if (problem) throw new Error(problem);
          if (turnOffLogin) {
            const loginProblem = await changeError(() => bridge.setLogin(false), true);
            if (loginProblem) throw new Error(`其他设置已恢复。${loginProblem}`);
          }
        }} onOpenProject={() => void bridge.openProject().catch(() => setError('无法打开项目链接。'))} />
    </div>
    <footer className="game-dock"><nav className="dock-tabs" role="tablist" aria-label="页面导航" style={{ '--dock-index': pages.findIndex(value => value[0] === page) } as CSSProperties}>{<span className="dock-tab-slider" aria-hidden="true" />}{pages.map(([id, icon, label]) => <button key={id} className={`dock-tab ${page === id ? 'active' : ''}`} role="tab" aria-selected={page === id} onClick={() => openPage(id)}><Icon name={icon} /><small>{label}</small>
      {id === 'connections' && tasks.unreadCount > 0 && <span className="dock-unread" aria-label={`${tasks.unreadCount} 条未读`}>{tasks.unreadCount}</span>}
    </button>)}</nav><button className="dock-brand" onClick={() => openPage('home')}><span>✦</span>Agent Pet</button></footer>
  </main></div>;
}
