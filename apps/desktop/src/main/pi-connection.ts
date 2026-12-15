import { samePersistedIdentity, withVolumeIdentity } from './durable-file-identity.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { lstat, mkdir, rmdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { SessionObservation } from '@agent-pet/domain';
import type { AdapterHandle, ObservationSink } from '@agent-pet/adapter-core';
import type { PiBridgeAdapter } from '@agent-pet/adapter-pi';
import type { PiBridgeConfig } from './pi-config.js';
import type { PreflightState } from '../shared/pi-preflight.js';
import type { PiConnectionState } from '../shared/pi-connection.js';
import { PiTemporaryDeployment, type TemporaryDeploymentPreview, type TemporaryDeploymentReceipt } from './pi-temp-deployment.js';

import { ReadBudget, recheckPiInstallation, type DetectedPiInstallation } from './pi-preflight-files.js';
import { PiConnectionStore, sameIdentity, type SavedConnection } from './pi-connection-store.js';
import { saveStat, type SavedStat } from './pi-temp-deployment.js';

type Plan = { id: string; revision: number; deployment: PiTemporaryDeployment; preview: TemporaryDeploymentPreview;
  installation?: DetectedPiInstallation; config: PiBridgeConfig; root: string };

/** One explicit desktop deployment, with optional host-only durable ownership. Never adopts/replaces an env bridge or old artifact. */
export class PiConnection {
  private state: PiConnectionState;
  private plan: Plan | undefined;
  private generation = 0;
  private pending: Promise<PiConnectionState> | undefined;
  private closed = false;
  private handle: AdapterHandle | undefined;
  private runtime: { path: string; stat: SavedStat } | undefined;
  private owned: { deployment: PiTemporaryDeployment; receipt: TemporaryDeploymentReceipt } | undefined;
  private saved: SavedConnection | undefined;
  private callbackEpoch = 0;
  private acceptedObservations = new Map<string, SessionObservation>();
  private rememberObservation(value: SessionObservation): void {
    this.acceptedObservations.set(value.sessionId, value);
    // Live observations are cleanup obligations, not disposable history.
    for (const [id, observation] of this.acceptedObservations) {
      if (this.acceptedObservations.size <= 256) break;
      if (observation.connected === false) this.acceptedObservations.delete(id);
    }
  }
  private listeners = new Set<(state: PiConnectionState) => void>();
  constructor(private readonly options: {
    target(): PreflightState;
    adapter: Pick<PiBridgeAdapter, 'start'>;
    publish: ObservationSink['publish'];
    developmentEnvironment: boolean;
    store?: PiConnectionStore;
  }) {
    this.state = { revision: 0, status: 'not-configured', mode: options.developmentEnvironment ? 'development-env' : 'desktop',
      busy: false, canConfigure: !options.developmentEnvironment, preview: null, deployedPath: null, canRemove: false, canResume: false, receiving: 'stopped', saved: 'none', notice: 'none' };
    if (!options.developmentEnvironment && options.store) {
      if (options.store.error) {
        this.state.status = 'failed'; this.state.notice = 'saved-invalid'; this.state.saved = 'invalid'; this.state.canConfigure = false;
      } else {
        const saved = options.store.snapshot();
        if (saved) {
          this.saved = saved;
          const deployment = new PiTemporaryDeployment(saved.target, saved.config);
          this.owned = { deployment, receipt: deployment.restoreOwnership(saved.ownership) };
          this.runtime = { path: dirname(saved.config.endpoint), stat: saved.runtime };
          this.state.deployedPath = this.owned.receipt.path; this.state.canRemove = true; this.state.canResume = true;
          this.state.canConfigure = false; this.state.status = 'disconnected';
          this.state.saved = saved.disabled ? 'disabled' : 'ready'; this.state.notice = 'resume-required';
        }
      }
    }
  }
  snapshot(): PiConnectionState { return structuredClone(this.state); }
  /** Explicit Main-side availability refresh only; validates exact owned identity/content without mutations. */
  async matchesDeployment(): Promise<boolean> {
    const owned = this.owned;
    if (this.closed || this.state.busy || !owned) return false;
    const matches = await owned.deployment.matches(owned.receipt);
    return matches && !this.closed && !this.state.busy && this.owned === owned;
  }
  subscribe(listener: (state: PiConnectionState) => void): () => void {
    this.listeners.add(listener); return () => { this.listeners.delete(listener); };
  }
  private emit(): PiConnectionState {
    this.state.revision++;
    const state = this.snapshot();
    for (const listener of this.listeners) listener(state);
    return state;
  }
  // Only the adapter knows which validated session currently owns each stream.
  connectionChanged(state: 'connected' | 'degraded' | 'disconnected', count = 0): void {
    if (this.closed || (!this.options.developmentEnvironment && this.state.receiving !== 'active')) return;
    this.state.observedSessions = count;
    this.state.status = state === 'degraded' ? 'failed' : state;
    this.emit();
  }
  developmentStarted(ok: boolean): void {
    this.state.receiving = ok ? 'active' : 'stopped';
    this.state.status = ok ? 'configured-waiting' : 'failed';
    this.state.notice = ok ? 'none' : 'start-failed'; this.emit();
  }
  invalidate(): PiConnectionState {
    this.generation++;
    if (this.plan) this.plan.deployment.cancel(this.plan.preview);
    this.plan = undefined; this.state.preview = null;
    return this.emit();
  }
  private run(work: () => Promise<void>): Promise<PiConnectionState> {
    if (this.closed) return Promise.resolve(this.snapshot());
    if (this.pending) return Promise.resolve({ ...this.snapshot(), notice: 'busy' });
    this.state.busy = true; this.state.notice = 'none'; this.emit();
    const operation = Promise.resolve().then(work).finally(() => {
      this.pending = undefined; this.state.busy = false; this.emit();
    }).then(() => this.snapshot());
    this.pending = operation;
    return operation;
  }
  private targetMatches(revision: number, path: string): boolean {
    const current = this.options.target();
    return current.revision === revision && current.target.source === 'chosen' && current.target.path === path;
  }
  preview(installation?: DetectedPiInstallation): Promise<PiConnectionState> {
    // Even a repeated preview invalidates the previous confirmation; work remains single-flight.
    this.invalidate();
    if (!this.state.canConfigure || this.closed) return Promise.resolve(this.snapshot());
    const target = this.options.target();
    if (target.target.source !== 'chosen') {
      this.state.notice = 'choose-target'; return Promise.resolve(this.emit());
    }
    const generation = this.generation;
    return this.run(async () => {
      try {
        // Short fixed system-temp parent, not HOME/userData/TMPDIR (macOS UDS length limit).
        // Merely reserve unpredictable names in memory here: preview/cancel has zero writes/listeners.
        const root = `/tmp/ap-${randomBytes(12).toString('hex')}`;
        const config = { endpoint: `${root}/p.sock`, token: randomBytes(32).toString('hex') };
        const deployment = new PiTemporaryDeployment(target.target.path, config);
        const preview = await deployment.preview();
        if (generation !== this.generation || !this.targetMatches(target.revision, target.target.path) || this.closed) {
          deployment.cancel(preview); return;
        }
        const id = randomUUID();
        this.plan = { id, revision: target.revision, deployment, preview, config, root, ...(installation && { installation }) };
        this.state.preview = { id, ...(installation && { executable: installation.executable }), target: preview.target, path: preview.path, action: preview.action,
          findings: preview.findings, createDirectories: preview.createDirectories };
      } catch { if (generation === this.generation) this.state.notice = 'preview-failed'; }
    });
  }
  confirm(id: unknown): Promise<PiConnectionState> {
    const plan = this.plan;
    if (this.pending) return Promise.resolve({ ...this.snapshot(), notice: 'busy' });
    if (this.closed || !this.state.canConfigure || typeof id !== 'string' || id.length > 80 || !plan ||
        id !== plan.id || !this.targetMatches(plan.revision, plan.preview.target.path) || plan.preview.action !== 'create') {
      this.invalidate(); this.state.notice = 'invalid-plan'; return Promise.resolve(this.emit());
    }
    // Keep the WeakMap identity entirely in Main; consume the sole opaque id before awaiting.
    this.plan = undefined; this.state.preview = null;
    const generation = this.generation;
    return this.run(async () => {
      if (plan.installation) {
        const result = await recheckPiInstallation(plan.installation);
        if (generation !== this.generation || this.closed || !this.targetMatches(plan.revision, plan.preview.target.path)) { plan.deployment.cancel(plan.preview); return; }
        if (result !== 'current') { plan.deployment.cancel(plan.preview); this.state.notice = result; return; }
      }
      try {
        await mkdir(plan.root, { mode: 0o700 }); // exclusive; EEXIST is never permission to unlink/adopt
        const stat = await lstat(plan.root);
        if (!stat.isDirectory() || (stat.mode & 0o7777) !== 0o700 || stat.uid !== process.getuid?.()) throw new Error();
        this.runtime = { path: plan.root, stat: saveStat(stat) };
      } catch {
        plan.deployment.cancel(plan.preview);
        this.state.status = 'failed'; this.state.notice = 'runtime-failed'; this.state.canConfigure = false;
        return;
      }
      if (generation !== this.generation || this.closed || !this.targetMatches(plan.revision, plan.preview.target.path)) {
        plan.deployment.cancel(plan.preview); await this.releaseRuntime(); return;
      }
      // Deployment must finish before its exact ownership can be saved; failure retains the receipt.
      this.state.canConfigure = false;
      const applied = await plan.deployment.apply(plan.preview);
      if (applied.status !== 'deployed') {
        this.state.status = 'failed';
        this.state.notice = applied.status === 'stale-plan' ? 'stale-plan' : 'deploy-failed-preserved';
        await this.releaseRuntime(); return;
      }
      this.owned = { deployment: plan.deployment, receipt: applied.receipt };
      this.state.deployedPath = applied.receipt.path; this.state.canRemove = true;
      if (this.options.store) {
        try {
          this.saved = { target: plan.preview.target.path, config: plan.config, runtime: withVolumeIdentity(this.runtime!.path, this.runtime!.stat),
            ownership: plan.deployment.exportOwnership(applied.receipt), disabled: false };
        } catch {
          this.state.saved = 'uncertain'; this.state.notice = 'save-failed'; this.state.status = 'failed';
          this.state.canResume = false; return;
        }
        if (!this.persist(false)) return;
      }
      if (this.closed) { this.state.status = 'disconnected'; return; }
      await this.startAdapter(plan.config);
    });
  }
  private persist(disabled: boolean): boolean {
    if (!this.options.store || !this.saved) return true;
    const next = { ...this.saved, disabled };
    if (!this.options.store.save(next)) {
      this.state.saved = 'uncertain'; this.state.notice = 'save-failed'; this.state.status = 'failed'; this.state.canResume = false;
      return false;
    }
    this.saved = next; this.state.saved = disabled ? 'disabled' : 'ready'; return true;
  }
  private async startAdapter(config: PiBridgeConfig, restoring = false): Promise<void> {
    const epoch = ++this.callbackEpoch;
    this.state.canResume = false; this.state.receiving = 'active';
    this.state.status = restoring ? 'disconnected' : 'configured-waiting';
    try {
      this.handle = await this.options.adapter.start(config, {
        publish: value => {
          if (this.closed || epoch !== this.callbackEpoch) return;
          const previous = this.acceptedObservations.get(value.sessionId);
          const freshBaseline = value.connected !== false && value.baseline === true;
          if (previous && !freshBaseline && (previous.revision !== undefined && value.revision !== undefined
            ? value.revision <= previous.revision : value.observedAt < previous.observedAt)) return;
          // Keep pending observations visible to reentrant shutdown, but commit only on success.
          this.acceptedObservations.set(value.sessionId, value);
          try { this.options.publish(value); }
          catch (error) {
            if (!this.closed && epoch === this.callbackEpoch && this.acceptedObservations.get(value.sessionId) === value) {
              if (previous) this.acceptedObservations.set(value.sessionId, previous);
              else this.acceptedObservations.delete(value.sessionId);
            }
            throw error;
          }
          if (this.acceptedObservations.get(value.sessionId) === value) this.rememberObservation(value);
        },
        connectionChanged: (state, count) => { if (epoch === this.callbackEpoch) this.connectionChanged(state, count); },
      });
    } catch {
      // The legacy adapter rejects before returning a listening handle; it never adopts an existing endpoint.
      this.callbackEpoch++; this.state.receiving = 'stopped';
      this.state.canResume = !!this.saved && this.state.saved === 'ready';
      this.state.status = 'failed'; this.state.notice = 'start-failed';
    }
  }
  resume(): Promise<PiConnectionState> {
    return this.run(async () => {
      if (!this.state.canResume || !this.saved || !this.runtime || !this.owned) return;
      const refuse = (notice: PiConnectionState['notice']) => {
        this.state.status = 'failed';
        this.state.notice = notice;
      };
      try {
        // Revalidate the owned extension before recreating a lost temporary
        // directory. The endpoint and credential embedded in it stay unchanged.
        if (!await this.owned.deployment.matches(this.owned.receipt)) {
          // Only refine the reason for refusal. A directory check cannot authorize recovery.
          const budget = new ReadBudget();
          try {
            await budget.ancestors(this.saved.target, true);
            if (!await budget.stat(this.saved.target)) return refuse('resume-missing-target');
          } catch { /* An unsafe or unreadable path is not evidence of a missing folder. */ }
          return refuse('resume-extension');
        }
        if (this.closed) return;
        let now;
        try { now = await lstat(this.runtime.path); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          await mkdir(this.runtime.path, { mode: 0o700 }); // Exclusive; never adopt a racing creator.
          now = await lstat(this.runtime.path);
          if (!now.isDirectory() || (now.mode & 0o7777) !== 0o700 || now.uid !== process.getuid?.()) throw new Error();
          this.runtime.stat = saveStat(now);
        }
        if (!now.isDirectory() || now.uid !== process.getuid?.()) return refuse('resume-refused');
        if ((now.mode & 0o7777) !== 0o700) return refuse('resume-permissions');
        if (!samePersistedIdentity(this.runtime.stat, now, this.runtime.path)) return refuse('resume-refused');
        const current = saveStat(now);
        try { await lstat(this.saved.config.endpoint); return refuse('resume-occupied'); }
        catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
        const runtime = withVolumeIdentity(this.runtime.path, current);
        if (!sameIdentity(current, await lstat(this.runtime.path))) throw new Error();
        this.runtime.stat = current;
        this.saved = { ...this.saved, runtime, ownership: this.owned.deployment.exportOwnership(this.owned.receipt) };
      } catch { return refuse('resume-refused'); }
      if (!this.persist(false) || this.closed) return;
      await this.startAdapter(this.saved.config, true);
    });
  }
  async restore(): Promise<void> {
    if (this.options.developmentEnvironment || !this.saved || this.saved.disabled) return;
    await this.resume();
  }
  private async disableReceiving(): Promise<boolean> {
    let stopped = true;
    try { await this.stopHandle(); }
    catch { stopped = false; this.state.receiving = 'unknown'; }
    const persisted = this.persist(true);
    if (!stopped) { this.state.status = 'failed'; this.state.notice = persisted ? 'stop-failed' : 'stop-save-failed'; return false; }
    this.state.status = 'disconnected';
    if (!persisted) return false;
    this.state.notice = 'disabled'; this.state.canResume = !!this.saved;
    return true;
  }
  disable(): Promise<PiConnectionState> {
    this.invalidate();
    return this.run(async () => { if (this.owned) await this.disableReceiving(); });
  }
  remove(): Promise<PiConnectionState> {
    this.invalidate();
    return this.run(async () => {
      if (!this.owned) { this.state.notice = 'retained-unknown'; return; }
      if (!await this.disableReceiving()) return;
      const result = await this.owned.deployment.withdraw(this.owned.receipt);
      this.state.notice = result.file;
      const withdrawn = result.file === 'removed' || result.file === 'already-absent';
      this.state.status = withdrawn ? 'not-configured' : 'disconnected';
      // A failed unlink remains retryable; edited artifacts also keep their durable evidence.
      if (withdrawn) {
        this.owned = undefined; this.state.canRemove = false; this.state.canResume = false; this.state.deployedPath = null;
        if (this.options.store && !this.options.store.save(null)) {
          this.state.saved = 'uncertain'; this.state.notice = 'removed-save-failed'; this.state.canConfigure = false;
        } else {
          this.saved = undefined; this.state.saved = 'none'; this.state.canConfigure = !!this.options.store;
        }
        await this.releaseRuntime();
      } else if (!this.options.store && result.file !== 'failed-preserved') {
        this.owned = undefined; this.state.canRemove = false; await this.releaseRuntime();
      }
    });
  }
  private async stopHandle(): Promise<void> {
    this.state.observedSessions = 0;
    this.callbackEpoch++; // Invalidate callbacks BEFORE awaiting stop, including late socket close/hello.
    // The epoch guard deliberately rejects Adapter callbacks during stop. Clear
    // only our previously accepted activity locally, without admitting late data.
    let observerFailed = false;
    for (const value of this.acceptedObservations.values()) {
      if (value.connected === false) continue;
      const disconnected = { ...value, connected: false, facts: { activities: [], waitingForInput: false },
          observedAt: new Date().toISOString(),
          ...(value.revision !== undefined ? { revision: value.revision + 1 } : {}) };
      try {
        this.options.publish(disconnected);
        this.rememberObservation(disconnected);
      } catch { observerFailed = true; }
    }
    if (this.handle) { await this.handle.stop(); this.handle = undefined; }
    if (observerFailed) throw new Error('Pi activity cleanup failed');
    this.state.receiving = 'stopped';
  }
  private async releaseRuntime(): Promise<void> {
    const runtime = this.runtime;
    if (!runtime) return;
    try {
      const now = await lstat(runtime.path);
      if (now.dev !== runtime.stat.dev || now.ino !== runtime.stat.ino || now.birthtimeMs !== runtime.stat.birthtimeMs ||
          now.uid !== runtime.stat.uid || now.mode !== runtime.stat.mode) return;
      await rmdir(runtime.path); // empty-only; never unlink any socket or unknown content
      this.runtime = undefined;
    } catch { /* Preserve uncertain/nonempty runtime directory. */ }
  }
  async stop(): Promise<void> {
    this.closed = true; this.invalidate();
    await this.pending;
    try { await this.stopHandle(); }
    catch {
      this.state.receiving = 'unknown'; this.state.status = 'failed'; this.state.notice = 'stop-failed'; this.emit();
      throw new Error('Pi receiver shutdown not confirmed');
    }
    if (!this.saved) await this.releaseRuntime();
    this.state.status = this.state.deployedPath ? 'disconnected' : 'not-configured';
    this.state.notice = 'stopped'; this.emit();
  }
}
