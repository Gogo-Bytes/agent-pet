import { BrowserWindow, screen } from 'electron';
import type { SessionState } from '@agent-pet/domain';
import { projectPetPresentation } from '@agent-pet/pet-runtime';
import type { PetSnapshot } from '../shared/pet-snapshot.js';
import { join } from 'node:path';
import { configurationOnline, type AgentConfiguration, type ConfigurationsState } from '../shared/configurations.js';
import type { Preferences } from '../shared/preferences.js';
import type { OverlayLayout, Rect } from '../shared/overlay-layout.js';
import { createPetWindowOptions } from './window-options.js';
import { applyPetWindowLayer } from './pet-window-layer.js';
import { assertWindowSender, loadTrustedEntry } from './window-trust.js';
import { layoutOverlay } from './overlay-layout.js';
import { overlayHit } from './overlay-hit.js';
import type { PetPosition } from './pet-positions-store.js';

type PetPositionStore = {
  get(id: string): PetPosition | undefined;
  set(id: string, point: PetPosition): void;
  flush(): void;
};

type DesktopPet = {
  window: BrowserWindow; configuration: AgentConfiguration; anchor: Rect; overlay?: OverlayLayout;
  previous?: SuspendedPet | undefined;
  interacting: boolean; controlsVisible: boolean; bubblesVisible: boolean; bubblesExpanded: boolean;
  ignoresMouse?: boolean;
};
type SuspendedPet = { anchor: PetPosition; connectionCue: string | undefined; replay: string };

/** Each bound online configuration owns its native geometry, hit policy and routed Sessions. */
export function createDesktopPets(options: {
  directory: string; developmentUrl?: string;
  sessions(): SessionState; preferences(): Preferences; isQuitting(): boolean;
  resize(size: number): void; hide(): void;
  positions?: PetPositionStore;
}) {
  const pets = new Map<string, DesktopPet>();
  // The per-pet bubble switch lives for the connection, even without a window.
  const hiddenBubbles = new Set<string>();
  const suspended = new Map<string, SuspendedPet>();
  let configurations: ConfigurationsState = { revision: 0, records: [], sessionConfigurations: {}, notice: 'none', busy: false };
  function trusted(event: Electron.IpcMainInvokeEvent): DesktopPet {
    const pet = [...pets.values()].find(value => value.window.webContents === event.sender);
    assertWindowSender(pet?.window, event);
    return pet!;
  }
  function sessions(pet: DesktopPet): PetSnapshot {
    const source = options.sessions();
    const previous = pet.previous;
    const belongs = (id: string) => configurations.sessionConfigurations[id] === pet.configuration.id;
    return { bubblesHidden: hiddenBubbles.has(pet.configuration.id),
      ...(previous?.replay ? { previousReplay: previous.replay } : {}),
      ...(pet.configuration.connectionCue && previous?.connectionCue !== pet.configuration.connectionCue ? { connectionCue: pet.configuration.connectionCue } : {}),
      sessions: Object.fromEntries(Object.entries(source.sessions).filter(([id]) => belongs(id))),
      bubbles: source.bubbles.filter(bubble => belongs(bubble.sessionId)) };
  }
  function preferences(pet: DesktopPet): Preferences {
    return { ...options.preferences(), petAssetId: pet.configuration.pet!.assetId, petName: pet.configuration.pet!.name };
  }
  const visiblePets = new Set<DesktopPet>();
  let hitTimer: NodeJS.Timeout | undefined;
  let systemSuspended = false;
  function clearHitTimer(): void {
    if (!hitTimer) return;
    clearInterval(hitTimer);
    hitTimer = undefined;
  }
  function ensureHitTimer(): void {
    if (systemSuspended || !visiblePets.size || hitTimer) return;
    hitTimer = setInterval(() => {
      const point = screen.getCursorScreenPoint();
      for (const visible of visiblePets) updateHitPolicy(visible, point);
    }, 50).unref();
  }
  function startPolling(pet: DesktopPet): void {
    visiblePets.add(pet);
    if (systemSuspended) return;
    updateHitPolicy(pet);
    ensureHitTimer();
  }
  function stopPolling(pet: DesktopPet): void {
    visiblePets.delete(pet);
    if (!visiblePets.size) clearHitTimer();
  }
  function updateHitPolicy(pet: DesktopPet, point = screen.getCursorScreenPoint()): void {
    if (pet.window.isDestroyed() || !pet.overlay) return;
    const local = { x: point.x - pet.overlay.bounds.x, y: point.y - pet.overlay.bounds.y };
    const ignoresMouse = !overlayHit(pet.overlay, local, pet);
    if (pet.ignoresMouse === ignoresMouse) return;
    pet.window.setIgnoreMouseEvents(ignoresMouse, { forward: true });
    pet.ignoresMouse = ignoresMouse;
  }
  function updateOverlay(pet: DesktopPet, dragPoint?: Electron.Point): void {
    if (pet.window.isDestroyed()) return;
    const area = (dragPoint ? screen.getDisplayNearestPoint(dragPoint) : screen.getDisplayMatching(pet.anchor)).workArea;
    const size = options.preferences().petSize;
    pet.overlay = layoutOverlay({ ...pet.anchor, width: size, height: size }, area);
    pet.anchor = pet.overlay.anchor;
    pet.window.setBounds(pet.overlay.bounds);
    pet.window.webContents.send('pet:layout', pet.overlay);
    updateHitPolicy(pet, dragPoint);
  }
  function publish(pet: DesktopPet): void {
    pet.window.webContents.send('pet:snapshot', sessions(pet));
    pet.window.webContents.send('pet:preferences', preferences(pet));
  }
  function create(configuration: AgentConfiguration): DesktopPet {
    const window = new BrowserWindow(createPetWindowOptions(join(options.directory, '../preload/index.cjs')));
    const size = options.preferences().petSize;
    const previous = suspended.get(configuration.id);
    suspended.delete(configuration.id);
    const savedPosition = previous?.anchor ?? options.positions?.get(configuration.id);
    const pet: DesktopPet = { window, configuration, previous,
      anchor: {
        x: savedPosition?.x ?? 100 + pets.size * (size + 24),
        y: savedPosition?.y ?? 300,
        width: size,
        height: size,
      },
      interacting: false, controlsVisible: false, bubblesVisible: false, bubblesExpanded: false };
    pets.set(configuration.id, pet);
    const restoreLayer = () => applyPetWindowLayer(window, options.preferences().topmost);
    restoreLayer();
    window.on('show', () => { restoreLayer(); startPolling(pet); });
    window.on('hide', () => stopPolling(pet));
    window.on('restore', restoreLayer);
    window.setResizable(false);
    let rendererRecoveryAttempts = 0;
    const resetPresentation = () => {
      pet.interacting = false; pet.controlsVisible = false; pet.bubblesVisible = false; pet.bubblesExpanded = false;
      updateHitPolicy(pet);
    };
    window.webContents.on('did-start-loading', resetPresentation);
    window.webContents.on('render-process-gone', () => {
      resetPresentation();
      if (options.isQuitting() || window.isDestroyed() || rendererRecoveryAttempts >= 1) return;
      rendererRecoveryAttempts++; window.webContents.reload();
    });
    window.once('ready-to-show', () => {
      if (pets.get(configuration.id) === pet && !options.isQuitting() && options.preferences().petVisible) window.showInactive();
    });
    window.on('close', event => {
      if (!options.isQuitting()) { event.preventDefault(); options.hide(); }
    });
    window.on('closed', () => {
      stopPolling(pet);
      if (pets.get(configuration.id) === pet) pets.delete(configuration.id);
    });
    loadTrustedEntry(window, join(options.directory, '../renderer/index.html'), options.developmentUrl);
    updateOverlay(pet);
    return pet;
  }
  function syncWindows(preferencesChanged = false): void {
    const next = options.preferences();
    const active = configurations.records.filter(record => configurationOnline(record) && record.pet);
    const ids = new Set(active.map(record => record.id));
    for (const id of hiddenBubbles) if (!ids.has(id)) hiddenBubbles.delete(id);
    for (const id of suspended.keys()) if (!ids.has(id)) suspended.delete(id);
    // Only an explicit hide may release renderers. Occlusion and closing the
    // management window leave the desktop alone.
    const release = !next.petVisible && next.pauseHidden;
    for (const [id, pet] of pets) if (release || !ids.has(id)) {
      // Restoring a window is not another connection or a new task result.
      if (release && ids.has(id)) suspended.set(id, {
        anchor: pet.anchor, connectionCue: pet.configuration.connectionCue, replay: projectPetPresentation(sessions(pet)).replay,
      });
      pets.delete(id); pet.window.destroy();
    }
    if (release || options.isQuitting()) return;
    for (const configuration of active) {
      const pet = pets.get(configuration.id);
      if (!pet) {
        publish(create(configuration));
        continue;
      }
      pet.configuration = configuration;
      if (!preferencesChanged) { publish(pet); continue; }
      updateOverlay(pet); applyPetWindowLayer(pet.window, next.topmost);
      pet.window.webContents.send('pet:preferences', preferences(pet));
      if (next.petVisible !== pet.window.isVisible()) {
        if (next.petVisible) pet.window.showInactive(); else pet.window.hide();
      }
    }
  }
  return {
    close(): void {
      clearHitTimer();
      visiblePets.clear();
      const current = [...pets.values()]; pets.clear();
      for (const pet of current) if (!pet.window.isDestroyed()) pet.window.destroy();
      options.positions?.flush();
    },
    updateConfigurations(next: ConfigurationsState): void {
      configurations = next;
      syncWindows();
    },
    applyPreferences(): void { syncWindows(true); },
    toggleBubbles(event: Electron.IpcMainInvokeEvent): void {
      const pet = trusted(event);
      const id = pet.configuration.id;
      if (!hiddenBubbles.delete(id)) hiddenBubbles.add(id);
      pet.window.webContents.send('pet:snapshot', sessions(pet));
    },
    publishSessions(): void { for (const pet of pets.values()) pet.window.webContents.send('pet:snapshot', sessions(pet)); },
    updateLayouts(): void { for (const pet of pets.values()) updateOverlay(pet); },
    setSystemSuspended(suspended: boolean): void {
      if (suspended) {
        systemSuspended = true;
        clearHitTimer();
        return;
      }
      systemSuspended = false;
      const topmost = options.preferences().topmost;
      for (const pet of pets.values()) {
        if (pet.window.isDestroyed() || !pet.window.isVisible()) continue;
        applyPetWindowLayer(pet.window, topmost);
        updateOverlay(pet);
      }
      ensureHitTimer();
    },
    requestSnapshot(event: Electron.IpcMainInvokeEvent): void { const pet = trusted(event); publish(pet); updateOverlay(pet); },
    presentation(event: Electron.IpcMainInvokeEvent, key: 'interacting' | 'controlsVisible' | 'bubblesVisible' | 'bubblesExpanded', value: unknown): void {
      const pet = trusted(event);
      if (typeof value !== 'boolean') throw new TypeError('Invalid presentation visibility');
      pet[key] = value; updateHitPolicy(pet);
    },
    move(event: Electron.IpcMainInvokeEvent, delta: { x: number; y: number }): void {
      const pet = trusted(event);
      pet.anchor.x += Math.round(delta.x); pet.anchor.y += Math.round(delta.y);
      updateOverlay(pet, screen.getCursorScreenPoint());
      options.positions?.set(pet.configuration.id, { x: pet.anchor.x, y: pet.anchor.y });
    },
    resize(event: Electron.IpcMainInvokeEvent, delta: { x: number; y: number }): void {
      const pet = trusted(event);
      options.resize(Math.max(80, Math.min(600, pet.anchor.width + Math.round((delta.x + delta.y) / 2))));
    },
    assertSession(event: Electron.IpcMainInvokeEvent, sessionId: string, provider: string): void {
      const pet = trusted(event);
      if (configurations.sessionConfigurations[sessionId] !== pet.configuration.id || options.sessions().sessions[sessionId]?.provider !== provider) throw new Error('Session belongs to another pet');
    },
    assertAsset(event: Electron.IpcMainInvokeEvent, assetId: unknown): void {
      const pet = trusted(event);
      if (assetId !== pet.configuration.pet!.assetId) throw new Error('Asset belongs to another pet');
    },
    assertTrusted: trusted,
  };
}
