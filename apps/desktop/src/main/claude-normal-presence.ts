import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { prepareLocalPlugin, pluginHasActivity, checkLocalPlugin, registeredPluginDirectory, localPluginSettingsStatus, skillsPluginVersionNotice, type LocalPluginPlan } from './claude-local-plugin.js';
import type { ClaudeConnectionState } from '../shared/claude-connection.js';
import { startClaudeNativePresenceServer } from '../../../../integrations/claude-hooks/native-presence.js';
import type { ClaudeHookFact } from '../../../../integrations/claude-hooks/normalize.js';
import { claudeExecutableKind, inspectClaudeExecutable, supportsClaudeInterrupt } from './claude-executable.js';
import { ClaudePresenceStore } from './claude-presence-store.js';
import { prepareClaudeUserHook, applyClaudeUserHook, claudeHookStatus, withdrawClaudeUserHook,
  prepareClaudeUserHookUpgrade, CLAUDE_ACTIVITY_EVENTS, CLAUDE_USER_HOOK_EVENTS, isClaudeUserHookOwnership, type HookPlan, type HookOwnership } from './claude-user-hook.js';

export interface ClaudeNormalPresenceOptions {
  directory: string; configurationId: string; targetDirectory: string;
  nodeExecutable: string; observerExecutable: string; probePath: string; runAsNode: boolean;
  runtimeAssets(): Promise<{ nativeHook?: string }>;
  chooseExecutable(): Promise<string | null>;
  inspectExecutable?(path: string): string | null;
  onFact?(delivery: { runId: string; fact: ClaudeHookFact; activity: boolean }): void;
  onRetire?(runId: string): void;
}
const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

/** Persistent native hook registration. Only the OS-bound observer is started in Main;
 * normal Claude invocation and its existing settings remain owned by the user.
 */
export class ClaudeNormalPresence {
  private readonly directory: string;
  private readonly store: ClaudePresenceStore;
  private readonly listeners = new Set<(state: ClaudeConnectionState) => void>();
  private plan: { id: string; executable: string; selected: string; source: string; events: typeof CLAUDE_ACTIVITY_EVENTS | typeof CLAUDE_USER_HOOK_EVENTS; hook: HookPlan | LocalPluginPlan; operation: 'configure' | 'upgrade' } |
    { id: string; executable: string; selected: string; previousExecutable: string; operation: 'rebind' } | undefined;
  private server: Awaited<ReturnType<typeof startClaudeNativePresenceServer>> | undefined;
  private opening: ReturnType<typeof startClaudeNativePresenceServer> | undefined;
  private generation = 0;
  private observationEpoch = 0;
  private closed = false;
  private busy = false;
  private revision = 0;
  private configured = false;
  private status: ClaudeConnectionState['status'] = 'not-configured';
  private notice: ClaudeConnectionState['notice'] = 'none';
  private observedRuns = 0;
  private launchers = 0;
  private registrationVersion: 1 | 2 | undefined;
  private registeredTarget: ClaudeConnectionState['registeredTarget'];
  private taskEvents = false;
  constructor(private readonly options: ClaudeNormalPresenceOptions) {
    this.directory = join(options.directory, `claude-normal-${options.configurationId}`);
    this.store = new ClaudePresenceStore(this.directory, options.configurationId, 'normal');
    const saved = this.store.read(); this.configured = !!saved;
    if (saved) {
      const receipt = this.registration(), rules = this.ownership(receipt);
      this.registrationVersion = rules?.schemaVersion;
      this.describeTarget(receipt, rules);
    }
    if (this.store.error) { this.status = 'failed'; this.notice = 'saved-invalid'; }
    else if (saved) { this.status = saved.disabled ? 'disabled' : 'disconnected'; this.notice = saved.disabled ? 'disabled' : 'resume-required'; }
  }
  private command(): string {
    return `${this.options.runAsNode ? 'ELECTRON_RUN_AS_NODE=1 ' : ''}${quote(this.options.nodeExecutable)} ${quote(join(this.directory, 'observer.cjs'))} ${quote(join(this.directory, 'activation.json'))}`;
  }
  snapshot(): ClaudeConnectionState {
    const summary = this.plan && this.plan.operation !== 'rebind' ? this.plan.hook : undefined;
    const upgrading = this.plan?.operation === 'upgrade';
    return { revision: this.revision, mode: 'normal-start', scope: this.taskEvents ? 'task-events' : 'presence-only', status: this.status, busy: this.busy,
      configured: this.configured, ...(this.registeredTarget && !this.store.error && { registeredTarget: this.registeredTarget }),
      observedRuns: this.observedRuns, launchers: this.launchers, launchCommand: null,
      preview: this.plan?.operation === 'rebind' ? { id: this.plan.id, operation: 'rebind', previousExecutable: this.plan.previousExecutable, executable: this.plan.executable, directory: this.directory,
        files: ['activation.json', 'receipt.json'].map(path => join(this.directory, path)) } : this.plan && summary ? { id: this.plan.id, executable: this.plan.executable, directory: this.directory,
        operation: this.plan.operation, events: this.plan.events,
        files: ['observer.cjs', 'activation.json', 'hook.json', ...(upgrading ? ['upgrade-before.json'] : ['settings-before.json']), 'receipt.json'].map(path => join(this.directory, path)),
        settings: { kind: 'stage' in summary ? 'plugin' : 'rules', path: summary.path, exists: summary.exists, canApply: summary.canApply, reason: summary.notice } } : null,
      canConfigure: !this.closed && !this.busy && !this.configured && !this.store.error,
      canUpgrade: !this.closed && !this.busy && this.configured && this.status !== 'disabled' && this.registrationVersion === 1 && !this.store.error,
      canResume: !this.closed && !this.busy && this.configured && !this.server && !this.store.error, notice: this.notice };
  }
  subscribe(listener: (state: ClaudeConnectionState) => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private emit(): ClaudeConnectionState { this.revision++; const state = this.snapshot(); for (const listener of this.listeners) listener(state); return state; }
  invalidate(): ClaudeConnectionState { this.generation++; this.plan = undefined; return this.emit(); }
  private checkProgram(selected: string, expected: string | undefined, usesSkillsPlugin: boolean): string | null {
    const executable = (this.options.inspectExecutable ?? inspectClaudeExecutable)(selected);
    if (!executable) { this.notice = 'unsupported-installation'; return null; }
    if (expected && executable !== expected) { this.notice = 'changed-executable'; return null; }
    const notice = usesSkillsPlugin && skillsPluginVersionNotice(executable);
    if (notice) { this.notice = notice; return null; }
    return executable;
  }
  async preview(detectedExecutable?: string, scannedExecutable?: string): Promise<ClaudeConnectionState> {
    const current = this.snapshot(), upgrading = current.canUpgrade === true;
    const rebind = current.canResume && current.status === 'disabled';
    if (!current.canConfigure && !upgrading && !rebind) return current;
    const generation = ++this.generation; this.plan = undefined; this.busy = true; this.notice = 'choose-executable'; this.emit();
    try {
      const selected = upgrading ? this.store.read()?.executable : detectedExecutable ?? await this.options.chooseExecutable();
      if (this.closed || generation !== this.generation) return this.snapshot();
      if (!selected) { this.notice = 'none'; return this.snapshot(); }
      const ownership = upgrading || rebind ? this.ownership() : null;
      if ((upgrading && !ownership) || (rebind && !ownership && !checkLocalPlugin(this.options.targetDirectory, this.command(), this.registration()))) {
        this.notice = 'saved-invalid'; return this.snapshot();
      }
      // Existing connections keep their registered delivery method, even in the default directory.
      // Official standalone / Homebrew layouts have no npm package.json to prove the >= 2.1.157
      // skills-plugin loader, so new default-directory connections use settings.json hooks instead.
      const inspected = (this.options.inspectExecutable ?? inspectClaudeExecutable)(selected);
      const isNpmLayout = !!inspected && (this.options.inspectExecutable ? inspected.endsWith('/bin/claude.exe') : claudeExecutableKind(inspected) === 'npm');
      const usesSkillsPlugin = !ownership && (rebind || (this.options.targetDirectory === join(homedir(), '.claude') && isNpmLayout));
      const executable = this.checkProgram(selected, scannedExecutable, usesSkillsPlugin);
      if (!executable) return this.snapshot();
      if (rebind) {
        const saved = this.store.read();
        if (!saved?.disabled) throw new Error();
        this.plan = { id: randomUUID(), operation: 'rebind', previousExecutable: saved.executable, selected, executable };
      } else {
        const assets = await this.options.runtimeAssets();
        if (this.closed || generation !== this.generation) return this.snapshot();
        if (!assets.nativeHook || Buffer.byteLength(assets.nativeHook) > 512 * 1024) throw new Error();
        const activity = supportsClaudeInterrupt(executable);
        const events = activity ? CLAUDE_ACTIVITY_EVENTS : CLAUDE_USER_HOOK_EVENTS;
        const hook = ownership ? prepareClaudeUserHookUpgrade(ownership, events) : usesSkillsPlugin ?
          prepareLocalPlugin(this.options.targetDirectory, this.command(), activity) : prepareClaudeUserHook({
          directory: this.options.targetDirectory, command: this.command(), events });
        this.plan = { id: randomUUID(), selected, executable, source: assets.nativeHook, events, hook, operation: upgrading ? 'upgrade' : 'configure' };
      }
      this.notice = 'none';
    } catch { if (generation === this.generation) this.notice = 'preview-failed'; }
    finally { this.busy = false; this.emit(); }
    return this.snapshot();
  }
  private registration(): unknown {
    try { return JSON.parse(this.store.readMaterial('hook.json') ?? 'null'); } catch { return null; }
  }
  private ownership(value = this.registration()): HookOwnership | null {
    return isClaudeUserHookOwnership(value) && value.directory === this.options.targetDirectory && value.command === this.command() ? value : null;
  }
  private describeTarget(receipt: unknown, rules = this.ownership(receipt)): void {
    const plugin = registeredPluginDirectory(this.options.targetDirectory, receipt);
    this.registeredTarget = rules ? { kind: 'rules', path: rules.path } : plugin ? { kind: 'plugin', path: plugin } : undefined;
  }
  private async open(executable: string, tasks: boolean, activity: boolean): Promise<string> {
    const token = randomBytes(32).toString('hex'), epoch = ++this.observationEpoch;
    const forwarded = new Set<string>();
    const opening = startClaudeNativePresenceServer({ token, executable, observerExecutable: this.options.observerExecutable,
      onFact: delivery => {
        if (this.closed || epoch !== this.observationEpoch || !tasks || !this.taskEvents) return;
        forwarded.add(delivery.runId);
        return this.options.onFact?.({ ...delivery, activity }) as undefined;
      },
      onRetire: runId => {
        // The old receiver owns this cleanup even after stop invalidates its epoch.
        if (forwarded.delete(runId)) return this.options.onRetire?.(runId) as undefined;
      },
      probePath: this.options.probePath, onChange: counts => {
        if (this.closed || epoch !== this.observationEpoch) return;
        this.observedRuns = counts.observedRuns; this.launchers = counts.launchers;
        this.status = counts.observedRuns ? 'observing' : 'waiting'; this.notice = 'none'; this.emit();
      } });
    this.opening = opening;
    let server: Awaited<typeof opening>;
    try { server = await opening; }
    finally { if (this.opening === opening) this.opening = undefined; }
    if (this.closed || epoch !== this.observationEpoch) { await server.stop(); throw new Error('Observer startup cancelled'); }
    this.server = server;
    const text = JSON.stringify({ schemaVersion: 1, configurationId: this.options.configurationId, executable,
      observerExecutable: this.options.observerExecutable, url: this.server.url, token }) + '\n';
    if (Buffer.byteLength(text) > 8192) throw new Error();
    return text;
  }
  private async closeServer(): Promise<void> { this.observationEpoch++; this.taskEvents = false; const server = this.server; this.server = undefined;
    const opening = this.opening;
    if (opening) await opening.then(pending => pending.stop(), () => {});
    await server?.stop(); this.observedRuns = 0; this.launchers = 0; }
  async confirm(id: string): Promise<ClaudeConnectionState> {
    if (this.closed || this.busy || !this.plan || id !== this.plan.id || (this.plan.operation !== 'rebind' && !this.plan.hook.canApply)) {
      this.notice = 'stale-preview'; return this.emit();
    }
    const plan = this.plan; this.plan = undefined;
    if (plan.operation === 'rebind') return this.resumeWith(plan);
    this.busy = true; const generation = ++this.generation; this.emit();
    try {
      const checkProgram = () => {
        if (!this.checkProgram(plan.selected, plan.executable, 'stage' in plan.hook)) return false;
        if (supportsClaudeInterrupt(plan.executable) !== (plan.events === CLAUDE_ACTIVITY_EVENTS)) {
          this.notice = 'stale-preview'; return false;
        }
        return true;
      };
      if (!checkProgram()) return this.snapshot();
      if (plan.operation === 'upgrade') await this.closeServer();
      const activation = await this.open(plan.executable, true, plan.events === CLAUDE_ACTIVITY_EVENTS);
      if (this.closed || generation !== this.generation) { await this.closeServer(); return this.snapshot(); }
      if (!checkProgram()) { await this.closeServer(); return this.snapshot(); }
      const staged = 'stage' in plan.hook ? plan.hook.stage() : null;
      const ownership = staged?.ownership ?? ('ownership' in plan.hook ? plan.hook.ownership : null);
      if (!ownership) throw new Error();
      const materials = { 'observer.cjs': plan.source, 'activation.json': activation, 'hook.json': JSON.stringify(ownership) + '\n' };
      const saved = plan.operation === 'upgrade' ? this.store.replaceNormalMaterials(materials) :
        this.store.initialize({ executable: plan.executable, files: { ...materials,
        // Private original evidence only. Never auto-restore over later user edits.
        'settings-before.json': ('original' in plan.hook ? plan.hook.original : null) ?? 'null\n' } });
      if (!saved) throw new Error();
      this.configured = true;
      this.registrationVersion = 'schemaVersion' in ownership ? ownership.schemaVersion : 2;
      this.describeTarget(ownership);
      if (staged) staged.publish();
      if ('ownership' in plan.hook && !applyClaudeUserHook(plan.hook)) { await this.closeServer(); this.status = 'failed'; this.notice = 'save-failed'; return this.snapshot(); }
      this.taskEvents = this.registrationVersion === 2;
      this.status = 'waiting'; this.notice = 'none';
    } catch { await this.closeServer(); this.status = 'failed'; this.notice = 'save-failed'; }
    finally { this.busy = false; this.emit(); }
    return this.snapshot();
  }
  resume(): Promise<ClaudeConnectionState> { return this.resumeWith(); }
  private async resumeWith(rebind?: { previousExecutable: string; selected: string; executable: string }): Promise<ClaudeConnectionState> {
    if (!this.snapshot().canResume) return this.snapshot();
    this.plan = undefined;
    this.busy = true; const generation = ++this.generation; this.emit();
    try {
      const saved = this.store.read();
      if (!saved) { this.status = 'failed'; this.notice = 'saved-invalid'; return this.snapshot(); }
      if (rebind && (!saved.disabled || saved.executable !== rebind.previousExecutable)) { this.notice = 'stale-preview'; return this.snapshot(); }
      const executable = rebind?.executable ?? saved.executable;
      const ownership = this.ownership();
      const hook = ownership ? claudeHookStatus(ownership) : checkLocalPlugin(this.options.targetDirectory, this.command(), this.registration()) ? localPluginSettingsStatus(this.options.targetDirectory) : 'saved-invalid';
      if (hook !== 'current') {
        this.status = saved.disabled && !this.store.error ? 'disabled' : 'failed'; this.notice = hook; return this.snapshot();
      }
      const activity = ownership ? ownership.schemaVersion === 2 && ownership.events.includes('Interrupt') :
        pluginHasActivity(this.registration());
      const checkProgram = () => {
        if (!this.checkProgram(rebind?.selected ?? executable, executable, !ownership)) return false;
        if (activity && !supportsClaudeInterrupt(executable)) { this.notice = 'changed-executable'; return false; }
        return true;
      };
      if (!checkProgram()) return this.snapshot();
      const version = ownership?.schemaVersion ?? 2;
      const activation = await this.open(executable, version === 2, activity);
      // Window navigation revokes a rebind preview, not an enabled receipt's listener.
      if (this.closed || (rebind && generation !== this.generation)) { await this.closeServer(); return this.snapshot(); }
      if ((rebind || !ownership) && !checkProgram()) { await this.closeServer(); return this.snapshot(); }
      if (!this.store.replaceActivation(activation, false, executable)) throw new Error();
      this.registrationVersion = version; this.taskEvents = version === 2;
      this.status = 'waiting'; this.notice = 'none';
    } catch {
      await this.closeServer();
      this.status = this.store.read()?.disabled ? 'disabled' : 'failed'; this.notice = 'start-failed';
    }
    finally { this.busy = false; this.emit(); }
    return this.snapshot();
  }
  /** Once configured, app startup restores observation unless explicitly paused. */
  async restore(): Promise<void> { const saved = this.store.read(); if (saved && !saved.disabled) await this.resume(); }
  async disable(): Promise<ClaudeConnectionState> {
    if (this.closed || this.busy) return this.snapshot();
    this.busy = true; this.generation++; this.plan = undefined; this.emit();
    try { await this.closeServer();
      if (this.configured && !this.store.setDisabled(true)) { this.status = 'failed'; this.notice = 'save-failed'; }
      else { this.status = this.configured ? 'disabled' : 'not-configured'; this.notice = this.configured ? 'disabled' : 'none'; }
    } finally { this.busy = false; this.emit(); }
    return this.snapshot();
  }
  async remove(): Promise<boolean> {
    if (this.busy || this.store.error) return false;
    await this.disable();
    if (this.store.error) return false;
    if (!this.configured) return true;
    const ownership = this.ownership();
    if (!(ownership ? withdrawClaudeUserHook(ownership) : checkLocalPlugin(this.options.targetDirectory, this.command(), this.registration(), 'withdraw'))) { this.status = 'failed'; this.notice = 'retained'; this.emit(); return false; }
    return true; // Private runtime remains for hooks already loaded in a live session.
  }
  async stop(): Promise<void> { this.closed = true; this.generation++; this.plan = undefined; await this.closeServer(); this.listeners.clear(); }
}
