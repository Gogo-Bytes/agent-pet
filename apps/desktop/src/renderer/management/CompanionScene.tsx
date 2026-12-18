import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import { Icon } from './components/icons.js';
import { GlassAction, GlassToolbar } from '../shared/ui/Glass.js';
import { HomeScene, PetPreviewScene, type HomePet } from './ManagementScenes.js';
export type { HomePet } from './ManagementScenes.js';
import { PetSceneBoundary } from '../shared/PetSceneBoundary.js';
import { PreferenceRenderLoop } from '../shared/PreferenceRenderLoop.js';
import type { Preferences } from '../../shared/preferences.js';
import type { PetAnimations } from '@agent-pet/pet-runtime';
import './scene.css';

/** Home and pet audition share one persistent Canvas and the same configuration projection. */
export function CompanionScene({ pets, page, preferences, action, replay, modelUrl, animations, modelUrls, assetAnimations, onClips, emptyHome, children, failures, openConnection, unboundCount, pickPet }: {
  failures: string[]; openConnection: (id: string) => void;
  unboundCount: number; pickPet: () => void;
  pets: HomePet[]; page: string; preferences: Preferences; action: string; replay: number; modelUrl?: string | undefined; animations?: PetAnimations | undefined; modelUrls?: Record<string, string> | undefined; assetAnimations?: Record<string, PetAnimations> | undefined;
  onClips: (clips: string[]) => void; emptyHome: ReactNode; children: ReactNode;
}) {
  const [selection, setSelection] = useState<{ id: string; sequence: number } | null>(null);
  const selectionSequence = useRef(0);
  const focused = selection?.id ?? null;
  function select(id: string) { setSelection({ id, sequence: ++selectionSequence.current }); }
  const [documentVisible, setDocumentVisible] = useState(!document.hidden);
  const [systemReduced, setSystemReduced] = useState(false);
  const assetKey = JSON.stringify([modelUrl ?? 'starter', modelUrls ?? {}]);
  const [loading, setLoading] = useState(true);
  const surface = useRef<HTMLElement>(null);
  const active = pets.find(pet => pet.id === focused);
  const multiple = pets.length > 1;
  const visible = page === 'home' || page === 'pets';
  const editing = page === 'pets';
  const emptyHomeScene = !editing && pets.length === 0;
  const starterIdle = page === 'home' && pets.length > 0 && pets.every(pet => pet.assetId === 'starter' && pet.action === 'idle');
  const reduced = preferences.reduced || systemReduced;
  const ready = useCallback((clips: string[]) => { setLoading(false); onClips(clips); }, [onClips]);
  useEffect(() => {
    const visibility = () => setDocumentVisible(!document.hidden);
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setSystemReduced(media.matches); update();
    document.addEventListener('visibilitychange', visibility); media.addEventListener('change', update);
    return () => { document.removeEventListener('visibilitychange', visibility); media.removeEventListener('change', update); };
  }, []);
  useEffect(() => { if (!visible || editing || !pets.some(pet => pet.id === focused)) setSelection(null); }, [visible, editing, focused, pets]);
  useEffect(() => {
    if (multiple && focused) surface.current?.querySelector('[data-focus-id][aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [multiple, focused]);
  useEffect(() => {
    if (!visible || editing || !focused) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setSelection(null); surface.current?.querySelector<HTMLButtonElement>(`[data-focus-id="${focused}"]`)?.focus({ preventScroll: true }); } };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [visible, editing, focused]);
  function overview(restore = false) {
    if (restore && focused) surface.current?.querySelector<HTMLButtonElement>(`[data-focus-id="${focused}"]`)?.focus({ preventScroll: true });
    setSelection(null);
  }
  return <section ref={surface} className="companion-scene" hidden={!visible} aria-label="宠物场景" data-focused={!!active} data-scene={editing ? 'pet' : 'home'}
    onKeyDown={event => { if (event.key === 'Escape' && active) { event.stopPropagation(); overview(true); } }}>
    <PetSceneBoundary assetKey={assetKey} fallback={<div className="scene-message" role="alert"><p>没能显示宠物。</p><button className="cfg-secondary" onClick={() => location.reload()}>重新加载</button></div>}>
      <Canvas camera={{ position: [0, 4.5, 10], fov: 38 }} dpr={preferences.resolution / 100}
        gl={{ alpha: true, antialias: true }} frameloop="never" onPointerMissed={() => overview()}>
        <PreferenceRenderLoop key={`${pets.length}:${focused ?? ''}`} active={visible && (!preferences.pauseHidden || documentVisible)}
          fps={preferences.fps} still={emptyHomeScene} starterIdle={starterIdle} />
        <ambientLight intensity={2} /><directionalLight intensity={3} position={[-3, 7, 5]} color="#fff5ed" />
        <directionalLight intensity={1} position={[4, 3, -4]} color="#d6ceff" />
        {editing ? <PetPreviewScene action={action} replay={replay} reduced={reduced || !documentVisible} onReady={ready} modelUrl={modelUrl} animations={animations} />
          : <HomeScene pets={pets} focused={focused} selection={selection} interactive={visible && documentVisible} reduced={emptyHomeScene || reduced || !visible || !documentVisible} onFocus={select} onReady={ready} modelUrls={modelUrls} animations={assetAnimations} />}
      </Canvas>
      {page === 'home' && !pets.length && <div className="home-scene-empty">{emptyHome}</div>}
    </PetSceneBoundary>
    {editing ? children : <>
      {active && <div className="pet-identity home-focus-info" role="status"><span className="identity-agent">{active.agent}</span><h1>{active.name}</h1><span className="identity-status">{active.status}</span><small>{active.configuration}</small></div>}
      {!!pets.length && (active || failures.length > 0 || unboundCount > 0) && <GlassToolbar className="home-overview" aria-label="连接操作">
        {!active && unboundCount > 0 && <GlassAction aria-haspopup="dialog" onClick={pickPet}><Icon name="pet" />给 {unboundCount} 个 Agent 选宠物</GlassAction>}
        {active && <GlassAction onClick={() => overview(true)}><Icon name="left" />返回全景</GlassAction>}
        {active && <GlassAction onClick={() => openConnection(active.id)}>查看连接</GlassAction>}
        {failures.length > 0 && <GlassAction className="home-attention" onClick={() => openConnection(failures[0]!)}><Icon name="alert" />{failures.length} 需处理</GlassAction>}
      </GlassToolbar>}
      {multiple ? <GlassToolbar className="home-switcher" aria-label="选择在线宠物">
        {pets.map(pet => <GlassAction key={pet.id} data-focus-id={pet.id} aria-pressed={focused === pet.id}
          aria-label={`聚焦 ${pet.agent} 的${pet.name}（${pet.configuration}），${pet.status}`} onClick={() => select(pet.id)}>
          <strong>{pet.configuration}</strong><small>{pet.status}</small>
        </GlassAction>)}
      </GlassToolbar> : pets.length === 1 && <div className="scene-keyboard">{pets.map(pet => <button key={pet.id} data-focus-id={pet.id} aria-pressed={focused === pet.id}
        aria-label={`聚焦 ${pet.agent} 的${pet.name}（${pet.configuration}）`} onClick={() => select(pet.id)}>{pet.agent} · {pet.configuration}</button>)}</div>}
      {!!pets.length && !active && loading && <p role="status">正在加载宠物…</p>}
    </>}
  </section>;
}
