import { lstatSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { SessionObservation } from '@agent-pet/domain';
import type { CodexConnectionState } from '../shared/codex-connection.js';
import { CodexNormalObserver } from './codex-normal-observer.js';
import { CodexRegistrationStore } from './codex-registration-store.js';
import { codexRelease, inspectCodexExecutable, inspectCodexHostExecutable, resolveCodexHostExecutable } from './codex-executable.js';
import { desktopExecutable, eventsForCodexHost, verifyDesktopSignature } from '../../../../integrations/codex-hooks/desktop-signature.js';
import { createCodexNormalHookDocument, requestHookEvents } from '../../../../integrations/codex-hooks/hook-source.js';
import { prepareCodexUserHook, revalidateCodexUserHook, applyCodexUserHook, inspectCodexUserHook, withdrawCodexUserHook, type CodexHookPlan } from './codex-user-hook.js';
export interface CodexConnectionOptions {
  directory: string; configurationId: string; targetDirectory: string;
  nodeExecutable: string; observerExecutable: string; probePath: string; runAsNode: boolean;
  inspectExecutable?(path: string): string | null;
  runtimeAssets(): Promise<{ nativeHook: string }>;
  name(): string; publish(observation: SessionObservation): void;
  /** Explicit self-owned fixture seam; never selected by Renderer. */
  startBridge?: NonNullable<ConstructorParameters<typeof CodexNormalObserver>[0]['startBridge']>;
}
/** Own registration, passive observation and selective withdrawal. Never starts or controls Codex. */
export class CodexConnection {
  private readonly store: CodexRegistrationStore;
  private observer: CodexNormalObserver | undefined;
  private readonly runtimeDirectory: string;
  private readonly listeners = new Set<() => void>();
  private shared: boolean | 'desktop' = false;
  private legacyHooks = false;
  private discover: (() => Promise<string | null>) | undefined;
  private plan: ({ id: string; cli: string; executable: string } & ({ source: string; hook: CodexHookPlan } | { previous: string; previousCli?: string })) | undefined;
  private status: CodexConnectionState['status'] = 'not-configured';
  private notice: CodexConnectionState['notice'] = 'scan-required';
  private busy = false; private closed = false; private configured = false; private generation = 0; private revision = 0;
  constructor(private readonly options: CodexConnectionOptions) {
    this.runtimeDirectory = join(options.directory, `codex-normal-${options.configurationId}`);
    this.store = new CodexRegistrationStore(join(options.directory, `codex-registration-${options.configurationId}`), options.configurationId, options.targetDirectory);
    this.loadRegistration();
  }

  private loadRegistration(recheckDirectory = false): void {
    const saved = this.store.read(recheckDirectory);
    this.configured = !!saved;
    this.legacyHooks = saved?.ownership.schemaVersion === 1;
    if (this.store.error) {
      this.status = 'failed';
      this.notice = this.store.error;
    } else if (saved) {
      this.status = saved.disabled || saved.removed ? 'disabled' : 'waiting';
      this.notice = 'none';
    } else {
      this.status = 'not-configured';
      this.notice = 'scan-required';
    }
  }

  recheckDirectory(): void {
    if (this.closed || this.busy || this.notice !== 'data-directory') return;
    this.loadRegistration(true);
    this.emit();
  }

  snapshot(): CodexConnectionState {
    const current = this.observer?.snapshot(), hooksPath = join(this.options.targetDirectory, 'hooks.json');
    const pairedDesktop = this.plan?.executable === desktopExecutable && this.plan.cli !== desktopExecutable;
    return { revision: this.revision, status: this.status === 'waiting' || this.status === 'observing' ?
      current?.status === 'observing' ? 'observing' : this.status === 'observing' ? 'waiting' : this.status : this.status,
      configured: this.configured, ...(this.configured && !this.store.error && { registeredHooksPath: hooksPath }),
      busy: this.busy, observedSessions: current?.observedSessions ?? 0,
      ...(current?.lastUnconfirmedSession && { lastUnconfirmedSession: current.lastUnconfirmedSession }),
      notice: this.notice, canConfigure: !this.closed && !this.busy && !this.configured && !this.store.error,
      canRebind: !this.closed && !this.busy && this.configured && this.status === 'disabled' && !this.store.error,
      canResume: !this.closed && !this.busy && this.configured && !this.observer && !this.store.error,
      preview: this.plan && 'previous' in this.plan ? { id: this.plan.id, cli: this.plan.cli, executable: this.plan.executable, pairedDesktop,
        previous: [...new Set([this.plan.previousCli ?? this.plan.previous, this.plan.previous])], path: hooksPath, exists: true,
        canApply: true, events: [], addition: null } : this.plan ? { id: this.plan.id, cli: this.plan.cli, pairedDesktop, hooksDisabled: !!this.plan.hook.hooksDisabled, executable: this.plan.executable, path: this.plan.hook.path,
        exists: this.plan.hook.exists, canApply: this.plan.hook.canApply, events: [...this.events(this.plan.executable)], addition: this.plan.hook.addition } : null };
  }
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private emit() { this.revision++; for (const listener of this.listeners) listener(); return this.snapshot(); }
  invalidate() { ++this.generation; this.plan = undefined; return this.emit(); }
  private events(executable: string) {
    // Keep the exact reviewed profile on restore and rebind. Older hosts can
    // still connect, but lack the attempt identity introduced in 0.171.
    if (executable === desktopExecutable && !this.legacyHooks) return requestHookEvents;
    const release = codexRelease(executable);
    if (release && !this.legacyHooks) {
      const [major, minor] = release.version.split('.').map(Number);
      if (major! > 0 || minor! >= 171) return requestHookEvents;
    }
    return eventsForCodexHost(executable);
  }
  private document(executable: string) { return createCodexNormalHookDocument(this.options.nodeExecutable, join(this.runtimeDirectory, 'observer.cjs'),
    join(this.runtimeDirectory, 'activation.json'), this.options.runAsNode, this.events(executable)); }
  private validOwnership(command: string, executable: string): boolean {
    const expected = JSON.parse(this.document(executable)) as { hooks: { SessionStart: { hooks: { command: string }[] }[] } };
    return command === expected.hooks.SessionStart[0]!.hooks[0]!.command;
  }
  private host(cli: string) {
    if (this.shared === 'desktop') return { executable: desktopExecutable };
    return resolveCodexHostExecutable(cli, this.options.targetDirectory, this.shared, this.options.inspectExecutable);
  }
  private createObserver(executable: string, cli?: string) {
    return new CodexNormalObserver({ ...this.options, directory: this.runtimeDirectory, executable, events: this.events(executable), standaloneExecutable: cli !== executable ? cli : undefined,
      onChange: () => { if (!this.closed) this.emit(); } });
  }
  /** Main-owned discovery evidence, rechecked on retries and before any installation writes. */
  async preview(discover?: () => Promise<string | null>, shared: boolean | 'desktop' = false): Promise<CodexConnectionState> {
    const state = this.snapshot();
    if (!state.canConfigure && !(state.canRebind && discover)) return state;
    if (discover) { this.discover = discover; this.shared = shared; }
    const generation = ++this.generation; this.plan = undefined; this.busy = true; this.notice = 'none'; this.emit();
    try {
      const chosen = await this.discover?.();
      if (this.closed || generation !== this.generation) return this.snapshot();
      if (!chosen) { this.notice = 'rescan-required'; return this.snapshot(); }
      const inspect = this.options.inspectExecutable ?? inspectCodexExecutable;
      const cli = inspect(chosen);
      if (!cli) { this.notice = 'unsupported-installation'; return this.snapshot(); }
      const host = this.host(cli);
      if ('reason' in host) { this.notice = host.reason; return this.snapshot(); }
      const { executable } = host;
      if (state.canRebind) {
        const saved = this.store.read();
        if (!saved?.disabled || saved.removed || !this.validOwnership(saved.ownership.command, saved.executable)) { this.notice = 'saved-invalid'; return this.snapshot(); }
        if (this.document(saved.executable) !== this.document(executable)) { this.notice = 'hook-profile-changed'; return this.snapshot(); }
        const status = inspectCodexUserHook(saved.ownership, this.events(executable));
        if (status !== 'current') { this.notice = status; return this.snapshot(); }
        this.plan = { id: randomUUID(), cli, executable, previous: saved.executable, ...(saved.cli ? { previousCli: saved.cli } : {}) };
        return this.snapshot();
      }
      const hook = prepareCodexUserHook(this.options.targetDirectory, this.document(executable), this.events(executable));
      const { nativeHook: source } = await this.options.runtimeAssets();
      if (this.closed || generation !== this.generation) return this.snapshot();
      if (!source || Buffer.byteLength(source) > 512 * 1024) throw new Error();
      const current = await this.discover?.();
      if (this.closed || generation !== this.generation) return this.snapshot();
      const checked = this.host(cli);
      if ('reason' in checked) { this.notice = checked.reason; return this.snapshot(); }
      if (current !== chosen || inspect(chosen) !== cli || checked.executable !== executable) {
        this.notice = 'rescan-required'; return this.snapshot();
      }
      if (hook.canApply) {
        const freshness = revalidateCodexUserHook(hook);
        if (freshness === 'stale') { this.discover = undefined; this.notice = 'rescan-required'; return this.snapshot(); }
        if (freshness !== 'current') throw new Error();
      }
      this.plan = { id: randomUUID(), cli, executable, source, hook };
    } catch { if (generation === this.generation) this.notice = 'preview-failed'; }
    finally { this.busy = false; this.emit(); }
    return this.snapshot();
  }
  async confirm(id: string): Promise<CodexConnectionState> {
    const plan = this.plan;
    if (this.closed || this.busy || !plan || plan.id !== id || ('hook' in plan && (!plan.hook.canApply || !plan.hook.ownership))) {
      this.notice = 'stale-preview'; return this.emit();
    }
    this.plan = undefined; this.busy = true; const generation = ++this.generation; this.emit();
    let failure: CodexConnectionState['notice'] = 'save-failed';
    const revalidate = (chosen: string | null | undefined) => {
      const inspect = this.options.inspectExecutable ?? inspectCodexExecutable;
      const host = this.host(plan.cli);
      if ('reason' in host) { failure = host.reason; throw new Error(); }
      if (!chosen || inspect(chosen) !== plan.cli || host.executable !== plan.executable ||
          (this.options.inspectExecutable ?? inspectCodexHostExecutable)(plan.executable) !== plan.executable) { this.discover = undefined; failure = 'rescan-required'; throw new Error(); }
      if ('previous' in plan) {
        const saved = this.store.read();
        if (!saved?.disabled || saved.removed || saved.cli !== plan.previousCli || saved.executable !== plan.previous || !this.validOwnership(saved.ownership.command, saved.executable)) { failure = 'stale-preview'; throw new Error(); }
        const hook = inspectCodexUserHook(saved.ownership, this.events(plan.executable));
        if (hook !== 'current') { failure = hook; throw new Error(); }
        return;
      }
      const freshness = revalidateCodexUserHook(plan.hook);
      if (freshness === 'stale') { this.discover = undefined; failure = 'rescan-required'; }
      if (freshness !== 'current') throw new Error();
    };
    try {
      const chosen = await this.discover?.();
      if (this.closed || generation !== this.generation) return this.snapshot();
      revalidate(chosen);
      if ('previous' in plan) {
        this.observer = this.createObserver(plan.executable, plan.cli);
        if (!await this.observer.restore({ previous: plan.previous, revalidate: async () => {
          const current = await this.discover?.();
          if (this.closed || generation !== this.generation) { failure = 'stale-preview'; throw new Error(); }
          revalidate(current);
        } }) || !this.store.update(false, false, { executable: plan.executable, cli: plan.cli })) throw new Error();
        this.status = 'waiting'; this.notice = 'none'; return this.snapshot();
      }
      if (!plan.hook.ownership || !this.store.initialize({ schemaVersion: 1, configurationId: this.options.configurationId, target: this.options.targetDirectory,
        executable: plan.executable, cli: plan.cli, disabled: true, removed: false, ownership: plan.hook.ownership, original: plan.hook.original })) throw new Error();
      this.legacyHooks = plan.hook.ownership.schemaVersion === 1;
      this.configured = true; this.observer = this.createObserver(plan.executable, plan.cli);
      if (!await this.observer.initialize(plan.source)) throw new Error();
      const current = await this.discover?.();
      if (this.closed || generation !== this.generation) throw new Error();
      revalidate(current);
      if (!applyCodexUserHook(plan.hook) || !this.store.update(false)) throw new Error();
      this.status = 'waiting'; this.notice = 'none';
    } catch { await this.closeObserver(); this.status = 'previous' in plan && this.store.read()?.disabled ? 'disabled' : 'failed'; this.notice = failure; }
    finally { this.busy = false; this.emit(); }
    return this.snapshot();
  }
  private async closeObserver() { const observer = this.observer; this.observer = undefined; await observer?.stop(); }
  async resume(): Promise<CodexConnectionState> {
    if (!this.snapshot().canResume) return this.snapshot();
    this.busy = true; ++this.generation; this.emit();
    let failure: CodexConnectionState['notice'] = 'saved-invalid';
    try {
      const saved = this.store.read();
      if (!saved || saved.removed || !this.validOwnership(saved.ownership.command, saved.executable)) throw new Error();
      if ((this.options.inspectExecutable ?? inspectCodexHostExecutable)(saved.executable) !== saved.executable) {
        if (saved.executable.includes('/packages/app-server-daemon/releases/')) {
          failure = 'host-unverified';
          try { lstatSync(saved.executable); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') failure = 'host-missing'; }
        } else failure = 'unsupported-installation';
        throw new Error();
      }
      const hook = inspectCodexUserHook(saved.ownership, this.events(saved.executable));
      if (hook !== 'current') { failure = hook; throw new Error(); }
      if (saved.cli && (this.options.inspectExecutable ?? inspectCodexExecutable)(saved.cli) !== saved.cli) throw new Error();
      if (saved.executable === desktopExecutable) await verifyDesktopSignature(desktopExecutable);
      if (this.closed) throw new Error();
      this.observer = this.createObserver(saved.executable, saved.cli);
      if (!await this.observer.restore() || this.closed || !this.store.update(false)) throw new Error();
      this.status = 'waiting'; this.notice = 'none';
    } catch { await this.closeObserver(); this.status = 'failed'; this.notice = failure; }
    finally { this.busy = false; this.emit(); }
    return this.snapshot();
  }
  async restore() { const saved = this.store.read(); if (saved && !saved.disabled && !saved.removed) await this.resume(); }
  async disable(): Promise<CodexConnectionState> {
    if (this.closed || this.busy) return this.snapshot();
    this.busy = true; this.invalidate();
    try { await this.closeObserver();
      if (this.configured && !this.store.update(true)) throw new Error();
      this.status = this.configured ? 'disabled' : 'not-configured'; this.notice = 'none';
    } catch { this.status = 'failed'; this.notice = 'save-failed'; }
    finally { this.busy = false; this.emit(); }
    return this.snapshot();
  }
  async remove(): Promise<boolean> {
    if (this.closed || this.busy || this.store.error) return false;
    await this.disable();
    if (this.store.error) return false;
    if (!this.configured) return true;
    const saved = this.store.read();
    if (!saved || !this.validOwnership(saved.ownership.command, saved.executable) || !withdrawCodexUserHook(saved.ownership, this.events(saved.executable)) || !this.store.update(true, true)) {
      this.notice = 'retained'; this.status = 'failed'; this.emit(); return false;
    }
    return true; // Private runtime survives hooks already loaded by a running daemon.
  }
  async stop() { this.closed = true; ++this.generation; this.plan = undefined; await this.closeObserver(); this.listeners.clear(); }
}
