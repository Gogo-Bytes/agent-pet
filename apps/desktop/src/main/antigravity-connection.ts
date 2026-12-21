import { lstatSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { SessionObservation } from '@agent-pet/domain';
import type { AntigravityConnectionState } from '../shared/antigravity-connection.js';
import {
  ANTIGRAVITY_HOOK_KEY,
  antigravityHookEvents,
  createAntigravityNormalHookDocument,
} from '../../../../integrations/antigravity-hooks/hook-source.js';
import { inspectAntigravityExecutable } from './antigravity-executable.js';
import { AntigravityNormalObserver } from './antigravity-normal-observer.js';
import { AntigravityRegistrationStore } from './antigravity-registration-store.js';
import {
  applyAntigravityUserHook,
  inspectAntigravityUserHook,
  prepareAntigravityUserHook,
  revalidateAntigravityUserHook,
  withdrawAntigravityUserHook,
  type AntigravityHookPlan,
} from './antigravity-user-hook.js';

export interface AntigravityConnectionOptions {
  directory: string;
  configurationId: string;
  targetDirectory: string;
  nodeExecutable: string;
  observerExecutable: string;
  probePath: string;
  runAsNode: boolean;
  inspectExecutable?(path: string): string | null;
  runtimeAssets(): Promise<{ nativeHook: string }>;
  name(): string;
  publish(observation: SessionObservation): void;
  startBridge?: NonNullable<ConstructorParameters<typeof AntigravityNormalObserver>[0]['startBridge']>;
}

/** Own registration, passive observation and selective withdrawal for Antigravity CLI. */
export class AntigravityConnection {
  private readonly store: AntigravityRegistrationStore;
  private observer: AntigravityNormalObserver | undefined;
  private readonly runtimeDirectory: string;
  private readonly listeners = new Set<() => void>();
  private discover: (() => Promise<string | null>) | undefined;
  private plan:
    | ({ id: string; cli: string; executable: string } & (
        | { source: string; hook: AntigravityHookPlan }
        | { previous: string; previousCli?: string }
      ))
    | undefined;
  private status: AntigravityConnectionState['status'] = 'not-configured';
  private notice: AntigravityConnectionState['notice'] = 'scan-required';
  private busy = false;
  private closed = false;
  private configured = false;
  private generation = 0;
  private revision = 0;

  constructor(private readonly options: AntigravityConnectionOptions) {
    this.runtimeDirectory = join(options.directory, `antigravity-normal-${options.configurationId}`);
    this.store = new AntigravityRegistrationStore(
      join(options.directory, `antigravity-registration-${options.configurationId}`),
      options.configurationId,
      options.targetDirectory,
    );
    this.loadRegistration();
  }

  private loadRegistration(recheckDirectory = false): void {
    const saved = this.store.read(recheckDirectory);
    this.configured = !!saved;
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

  snapshot(): AntigravityConnectionState {
    const current = this.observer?.snapshot();
    return {
      revision: this.revision,
      status:
        this.status === 'waiting' || this.status === 'observing'
          ? current?.status === 'observing'
            ? 'observing'
            : this.status === 'observing'
              ? 'waiting'
              : this.status
          : this.status,
      configured: this.configured,
      ...(this.configured && !this.store.error ? { registeredHooksPath: join(this.options.targetDirectory, 'hooks.json') } : {}),
      busy: this.busy,
      observedSessions: current?.observedSessions ?? 0,
      notice: this.notice,
      canConfigure: !this.closed && !this.busy && !this.configured && !this.store.error,
      canRebind: !this.closed && !this.busy && this.configured && this.status === 'disabled' && !this.store.error,
      canResume: !this.closed && !this.busy && this.configured && !this.observer && !this.store.error,
      preview:
        this.plan && 'previous' in this.plan
          ? {
              id: this.plan.id,
              cli: this.plan.cli,
              executable: this.plan.executable,
              previous: [...new Set([this.plan.previousCli ?? this.plan.previous, this.plan.previous])],
              path: join(this.options.targetDirectory, 'hooks.json'),
              exists: true,
              canApply: true,
              events: [],
              addition: null,
            }
          : this.plan
            ? {
                id: this.plan.id,
                cli: this.plan.cli,
                executable: this.plan.executable,
                path: this.plan.hook.path,
                exists: this.plan.hook.exists,
                canApply: this.plan.hook.canApply,
                events: [...antigravityHookEvents],
                addition: this.plan.hook.addition,
              }
            : null,
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit() {
    this.revision++;
    for (const listener of this.listeners) listener();
    return this.snapshot();
  }

  invalidate() {
    ++this.generation;
    this.plan = undefined;
    return this.emit();
  }

  private document() {
    return createAntigravityNormalHookDocument(
      this.options.nodeExecutable,
      join(this.runtimeDirectory, 'observer.cjs'),
      join(this.runtimeDirectory, 'activation.json'),
      this.options.runAsNode,
    );
  }

  private validOwnership(command: string): boolean {
    const expected = JSON.parse(this.document()) as Record<string, { SessionStart: { command: string }[] }>;
    return command === expected[ANTIGRAVITY_HOOK_KEY]!.SessionStart[0]!.command;
  }

  private createObserver(executable: string) {
    return new AntigravityNormalObserver({
      ...this.options,
      directory: this.runtimeDirectory,
      executable,
      onChange: () => { if (!this.closed) this.emit(); },
    });
  }

  async preview(discover?: () => Promise<string | null>): Promise<AntigravityConnectionState> {
    const state = this.snapshot();
    if (!state.canConfigure && !(state.canRebind && discover)) return state;
    if (discover) this.discover = discover;
    const generation = ++this.generation;
    this.plan = undefined;
    this.busy = true;
    this.notice = 'none';
    this.emit();
    try {
      const chosen = await this.discover?.();
      if (this.closed || generation !== this.generation) return this.snapshot();
      if (!chosen) { this.notice = 'rescan-required'; return this.snapshot(); }
      const inspect = this.options.inspectExecutable ?? inspectAntigravityExecutable;
      const executable = inspect(chosen);
      if (!executable) { this.notice = 'unsupported-installation'; return this.snapshot(); }

      if (state.canRebind) {
        const saved = this.store.read();
        if (!saved?.disabled || saved.removed || !this.validOwnership(saved.ownership.command)) {
          this.notice = 'saved-invalid';
          return this.snapshot();
        }
        if (inspectAntigravityUserHook(saved.ownership) !== 'current') {
          this.notice = 'saved-invalid';
          return this.snapshot();
        }
        this.plan = {
          id: randomUUID(),
          cli: chosen,
          executable,
          previous: saved.executable,
          ...(saved.cli ? { previousCli: saved.cli } : {}),
        };
        return this.snapshot();
      }

      const hook = prepareAntigravityUserHook(this.options.targetDirectory, this.document());
      const { nativeHook: source } = await this.options.runtimeAssets();
      if (this.closed || generation !== this.generation) return this.snapshot();
      if (!source || Buffer.byteLength(source) > 512 * 1024) throw new Error();
      const current = await this.discover?.();
      if (this.closed || generation !== this.generation) return this.snapshot();
      if (current !== chosen || inspect(chosen) !== executable) {
        this.notice = 'rescan-required';
        return this.snapshot();
      }
      if (hook.canApply) {
        const freshness = revalidateAntigravityUserHook(hook);
        if (freshness === 'stale') {
          this.discover = undefined;
          this.notice = 'rescan-required';
          return this.snapshot();
        }
        if (freshness !== 'current') throw new Error();
      }
      this.plan = { id: randomUUID(), cli: chosen, executable, source, hook };
    } catch {
      if (generation === this.generation) this.notice = 'preview-failed';
    } finally {
      this.busy = false;
      this.emit();
    }
    return this.snapshot();
  }

  async confirm(id: string): Promise<AntigravityConnectionState> {
    const plan = this.plan;
    if (this.closed || this.busy || !plan || plan.id !== id || ('hook' in plan && (!plan.hook.canApply || !plan.hook.ownership))) {
      this.notice = 'stale-preview';
      return this.emit();
    }
    this.plan = undefined;
    this.busy = true;
    const generation = ++this.generation;
    this.emit();
    let failure: AntigravityConnectionState['notice'] = 'save-failed';
    const revalidate = (chosen: string | null | undefined) => {
      const inspect = this.options.inspectExecutable ?? inspectAntigravityExecutable;
      if (!chosen || inspect(chosen) !== plan.executable) {
        failure = 'rescan-required';
        throw new Error();
      }
    };
    let observer: AntigravityNormalObserver | undefined;
    try {
      if ('previous' in plan) {
        const saved = this.store.read();
        if (!saved?.disabled || saved.removed || saved.executable !== plan.previous || !this.validOwnership(saved.ownership.command)) {
          failure = 'saved-invalid';
          throw new Error();
        }
        if (inspectAntigravityUserHook(saved.ownership) !== 'current') {
          failure = 'saved-invalid';
          throw new Error();
        }
        revalidate(await this.discover?.());
        if (this.closed || generation !== this.generation) throw new Error();
        observer = this.createObserver(plan.executable);
        if (!await observer.restore({
          previous: plan.previous,
          revalidate: async () => {
            revalidate(await this.discover?.());
            if (this.closed || generation !== this.generation) throw new Error();
            if (inspectAntigravityUserHook(saved.ownership) !== 'current') {
              failure = 'saved-invalid';
              throw new Error();
            }
          },
        }) || this.closed || generation !== this.generation) throw new Error();
        if (!this.store.update(false, false, { executable: plan.executable, cli: plan.cli })) {
          failure = 'save-failed';
          throw new Error();
        }
        this.observer = observer;
        this.status = 'waiting';
        this.notice = 'none';
        return this.snapshot();
      }

      revalidate(await this.discover?.());
      if (this.closed || generation !== this.generation) throw new Error();
      const before = revalidateAntigravityUserHook(plan.hook);
      if (before !== 'current') {
        failure = before === 'stale' ? 'rescan-required' : 'save-failed';
        throw new Error();
      }
      observer = this.createObserver(plan.executable);
      if (!await observer.initialize(plan.source) || this.closed || generation !== this.generation) throw new Error();
      revalidate(await this.discover?.());
      const after = revalidateAntigravityUserHook(plan.hook);
      if (after !== 'current') {
        failure = after === 'stale' ? 'rescan-required' : 'save-failed';
        throw new Error();
      }
      if (!this.store.initialize({
        schemaVersion: 1,
        configurationId: this.options.configurationId,
        target: this.options.targetDirectory,
        executable: plan.executable,
        cli: plan.cli,
        disabled: true,
        removed: false,
        ownership: plan.hook.ownership!,
        original: plan.hook.original,
      })) throw new Error();
      this.configured = true;
      if (!applyAntigravityUserHook(plan.hook) || this.closed || generation !== this.generation) throw new Error();
      if (!this.store.update(false)) throw new Error();
      this.observer = observer;
      this.status = 'waiting';
      this.notice = 'none';
    } catch {
      await observer?.stop();
      if (!this.closed && generation === this.generation) {
        if ('previous' in plan && failure !== 'save-failed') {
          this.status = 'disabled';
          this.notice = failure;
        } else {
          this.status = this.configured ? 'failed' : 'not-configured';
          this.notice = failure;
          if (!this.configured && failure === 'rescan-required') this.discover = undefined;
        }
      }
    } finally {
      this.busy = false;
      this.emit();
    }
    return this.snapshot();
  }

  async resume(): Promise<AntigravityConnectionState> {
    if (this.closed || this.busy || !this.configured || this.observer) return this.snapshot();
    this.busy = true;
    this.plan = undefined;
    this.notice = 'none';
    this.emit();
    let observer: AntigravityNormalObserver | undefined;
    try {
      const saved = this.store.read();
      if (!saved || saved.removed || !this.validOwnership(saved.ownership.command)) throw new Error();
      if (inspectAntigravityUserHook(saved.ownership) !== 'current') throw new Error();
      const stat = lstatSync(saved.executable);
      if (!stat.isFile() || !(stat.mode & 0o111)) throw new Error();
      observer = this.createObserver(saved.executable);
      if (!await observer.restore() || this.closed || !this.store.update(false)) throw new Error();
      this.observer = observer;
      this.status = 'waiting';
    } catch {
      await observer?.stop();
      if (!this.closed) {
        this.status = 'failed';
        this.notice = 'saved-invalid';
      }
    } finally {
      this.busy = false;
      this.emit();
    }
    return this.snapshot();
  }

  async restore(): Promise<void> {
    const saved = this.store.read();
    if (saved && !saved.disabled && !saved.removed) await this.resume();
  }

  async disable(): Promise<AntigravityConnectionState> {
    if (this.closed || this.busy || !this.configured) return this.snapshot();
    this.busy = true;
    this.plan = undefined;
    this.emit();
    try {
      const observer = this.observer;
      this.observer = undefined;
      await observer?.stop();
      if (!this.store.update(true)) throw new Error();
      this.status = 'disabled';
      this.notice = 'none';
    } catch {
      this.status = 'failed';
      this.notice = 'save-failed';
    } finally {
      this.busy = false;
      this.emit();
    }
    return this.snapshot();
  }

  async remove(): Promise<boolean> {
    if (this.closed || this.busy || this.store.error) return false;
    const saved = this.store.read();
    if (this.store.error) return false;
    if (!saved) return true;
    this.busy = true;
    this.plan = undefined;
    this.emit();
    try {
      const observer = this.observer;
      this.observer = undefined;
      await observer?.stop();
      if (!saved.removed && (!this.validOwnership(saved.ownership.command) || !withdrawAntigravityUserHook(saved.ownership))) {
        this.status = 'failed';
        this.notice = 'retained';
        return false;
      }
      if (!this.store.update(true, true)) {
        this.status = 'failed';
        this.notice = 'save-failed';
        return false;
      }
      this.status = 'disabled';
      this.notice = 'none';
      return true;
    } catch {
      this.status = 'failed';
      this.notice = 'retained';
      return false;
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  async stop(): Promise<void> {
    this.closed = true;
    this.plan = undefined;
    const observer = this.observer;
    this.observer = undefined;
    await observer?.stop();
  }
}
