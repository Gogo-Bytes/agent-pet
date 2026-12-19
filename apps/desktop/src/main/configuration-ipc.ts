import { lstat, realpath } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { dialog, ipcMain, shell, type BrowserWindow } from 'electron';
import type { SessionState } from '@agent-pet/domain';
import type { LocationSelection } from '../shared/configuration-locations.js';
import type { Inspection } from '../shared/pi-preflight.js';
import type { Configurations } from './configurations.js';
import type { PiPreflight } from './pi-preflight.js';
import { inspectClaudeInstallation, type ClaudeDiscovery } from './claude-discovery.js';
import { inspectCodexInstallation, type CodexDiscovery } from './codex-discovery.js';
import { desktopExecutable, desktopFileVerificationMs } from '../../../../integrations/codex-hooks/desktop-signature.js';
import { inspectAntigravityInstallation, type AntigravityDiscovery } from './antigravity-discovery.js';
import { configurationName, configurationPath } from './configurations-store.js';
import { assertWindowSender } from './window-trust.js';
import { recheckPiInstallation, inspectTarget, limits, ReadBudget } from './pi-preflight-files.js';
import { configurationProviders, type CreateConfiguration, type DetectedSetupResult, type InstallationScan, type PetBinding } from '../shared/configurations.js';

export function registerConfigurationIpc({ window, configurations, sessions, quitting, preflight, detectPi, claudeDiscovery, codexDiscovery, antigravityDiscovery }: {
  window: () => BrowserWindow | undefined; configurations: Configurations; sessions: () => SessionState; quitting: () => boolean;
  preflight: Pick<PiPreflight, 'detectedConfiguration' | 'invalidateScan'>;
  detectPi: PiPreflight['detect'];
  claudeDiscovery: Pick<ClaudeDiscovery, 'detect' | 'candidate' | 'targetPath' | 'invalidate'>;
  codexDiscovery: Pick<CodexDiscovery, 'detect' | 'candidate' | 'targetPath' | 'invalidate'>;
  antigravityDiscovery: Pick<AntigravityDiscovery, 'detect' | 'candidate' | 'targetPath' | 'invalidate'>;
}) {
  const chosen = new Set<string>();
  // Carry the last manual check into its record. Never accept inspection results from the renderer.
  let manualInspection: Inspection | null = null;
  let inspectionPending = false;
  let setupWorkPending = false;
  let setup: { requestId: string; cancel(reason?: 'cancelled' | 'timeout'): void } | undefined;
  let prepared: { requestId: string; configurationId: string; planId: string } | undefined;
  let generation = 0;
  class NotDirectory extends Error {}
  function detectedLocationFailure(error: unknown): DetectedSetupResult {
    if (!(error instanceof NotDirectory)) throw error;
    return { state: configurations.snapshot(), configurationId: null, reason: 'not-directory' };
  }
  async function canonicalLocation(value: string): Promise<string> {
    // Read only an explicitly selected/approved path. Preserve the no-symlink contract before canonicalizing case.
    let current = '/';
    for (const part of value.split('/').filter(Boolean)) {
      current = join(current, part);
      try { const stat = await lstat(current); if (!stat.isDirectory()) throw new NotDirectory('请选择普通配置目录，不使用符号链接。'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return value; throw error; }
    }
    return realpath(value);
  }
  async function approveLocation(selected: string): Promise<LocationSelection> {
    try {
      const canonical = await canonicalLocation(selected);
      chosen.add(canonical);
      return canonical;
    } catch (error) {
      if (error instanceof NotDirectory) return { reason: 'not-directory' };
      throw error;
    }
  }
  function assert(event: Electron.IpcMainInvokeEvent) { assertWindowSender(window(), event); if (quitting()) throw new Error('Application is quitting'); }
  function id(value: unknown): string { if (typeof value !== 'string' || !value || value.length > 80) throw new TypeError('Invalid configuration id'); return value; }
  function path(value: unknown): string { const valid = configurationPath(value); if (!valid || !chosen.has(valid)) throw new TypeError('Location must be approved in Main'); return valid; }
  ipcMain.handle('management:configurations-state', event => { assert(event); return configurations.snapshot(); });
  ipcMain.handle('management:sessions', event => { assert(event); return sessions(); });
  ipcMain.handle('management:project', event => { assert(event); return shell.openExternal('https://github.com/Gogo-Bytes/agent-pet'); });
  ipcMain.handle('management:location-choose', async event => {
    assert(event); const current = window()!;
    const result = await dialog.showOpenDialog(current, { title: '选择 Agent 配置文件夹', properties: ['openDirectory', 'dontAddToRecent'] });
    if (quitting() || window() !== current || result.canceled) return null;
    const selected = configurationPath(result.filePaths[0]);
    manualInspection = null;
    return selected ? approveLocation(selected) : null;
  });
  ipcMain.handle('management:location-inspect', async (event, location: unknown, provider: unknown) => {
    assert(event); const targetPath = path(location);
    if (!configurationProviders.includes(provider as never)) throw new TypeError('Invalid provider');
    if (provider !== 'pi') return null;
    if (inspectionPending) throw new Error('Inspection busy'); inspectionPending = true;
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    const target = { path: targetPath, source: 'chosen' as const };
    const read = inspectTarget(target, new ReadBudget(controller.signal)).catch(() => ({ target, findings: ['unreadable' as const] })).finally(() => { inspectionPending = false; });
    try {
      manualInspection = await Promise.race([read, new Promise<Inspection>(resolve => {
        timer = setTimeout(() => { controller.abort(); resolve({ target, findings: ['budget'] }); }, limits.milliseconds);
      })]);
      return manualInspection;
    } finally { if (timer) clearTimeout(timer); }
  });
  ipcMain.handle('management:configurations-create', (event, input: CreateConfiguration) => {
    assert(event); if (!input || typeof input !== 'object') throw new TypeError('Invalid configuration');
    const targetPath = path(input.targetPath);
    return configurations.create({ name: input.name, provider: input.provider, targetPath }, manualInspection);
  });
  ipcMain.handle('management:configurations-cancel-detected', async (event, value: unknown) => {
    assert(event); const requestId = id(value);
    if (setup?.requestId === requestId) setup.cancel();
    if (prepared?.requestId === requestId) {
      const record = configurations.snapshot().records.find(value => value.id === prepared!.configurationId);
      if ((record?.antigravity?.preview?.id ?? record?.codex?.preview?.id ?? record?.claude?.preview?.id ?? record?.connection?.preview?.id) === prepared.planId) await configurations.cancel(record!.id);
      if (prepared?.requestId === requestId) prepared = undefined;
    }
  });
  const scannedTargets = { codex: new Map<string, string>(), antigravity: new Map<string, string>() };
  let scanJob: { requestId: string; pending: boolean; invalidate(): void } | undefined;
  ipcMain.handle('management:configurations-scan', async (event, request: unknown, target: unknown): Promise<InstallationScan | null> => {
    assert(event);
    const requestId = id(request);
    if (scanJob?.pending) throw new Error('扫描正在进行，请稍候。');
    // A missing or removed target must never broaden a directed scan to every provider.
    const configurationId = target === null ? null : id(target);
    const scope = configurationId === null ? 'all' : configurations.snapshot().records.find(record => record.id === configurationId)?.provider;
    if (scope !== 'all' && scope !== 'codex' && scope !== 'antigravity') throw new Error('Invalid scan target');
    const all = scope === 'all';
    const scanCodex = all || scope === 'codex';
    const scanAntigravity = all || scope === 'antigravity';
    const current = window()!, revision = generation;
    const job = {
      requestId, pending: true,
      invalidate() {
        if (all) { preflight.invalidateScan(); claudeDiscovery.invalidate(); }
        if (scanCodex) { codexDiscovery.invalidate(); scannedTargets.codex.clear(); }
        if (scanAntigravity) { antigravityDiscovery.invalidate(); scannedTargets.antigravity.clear(); }
      },
    };
    scanJob = job;
    job.invalidate();
    const active = () => scanJob === job && revision === generation && !quitting() && window() === current && !current.isDestroyed() && current.isVisible();
    try {
      const label = all ? 'pi、Claude Code、Codex CLI 和 Antigravity CLI' : scanCodex ? 'Codex CLI' : 'Antigravity CLI';
      const extra = scanCodex ? `也检查 ${join(codexDiscovery.targetPath, 'packages/standalone/current')} 中的独立安装${process.platform === 'darwin' ? '和 ChatGPT.app 内置的 Codex' : ''}。` : '';
      const consent = await dialog.showMessageBox(current, { type: 'question', title: '查找安装',
        message: `允许检查本机的 ${label} 安装？`,
        detail: `在 PATH、用户和系统命令目录以及 nvm 中查找程序。${extra}`,
        buttons: ['取消', '允许扫描'], defaultId: 0, cancelId: 0 });
      if (consent.response !== 1 || !active()) return null;
      assert(event);
      const [pi, claude, codex, antigravity] = await Promise.all([
        all ? detectPi().catch(() => null) : null,
        all ? claudeDiscovery.detect().catch(() => null) : null,
        scanCodex ? codexDiscovery.detect().catch(() => null) : null,
        scanAntigravity ? antigravityDiscovery.detect().catch(() => null) : null,
      ]);
      if (!active()) return null;
      const result = { pi, claude, codex, antigravity };
      for (const record of configurations.snapshot().records) {
        const provider = record.provider;
        if (provider !== 'codex' && provider !== 'antigravity') continue;
        if (!result[provider]) continue;
        if (record[provider]?.canConfigure || record[provider]?.canRebind) scannedTargets[provider].set(record.id, record.targetPath);
      }
      return result;
    } finally { job.pending = false; }
  });
  ipcMain.handle('management:configurations-cancel-scan', (event, value: unknown) => {
    assert(event);
    if (scanJob?.requestId !== id(value)) return;
    scanJob.invalidate();
    scanJob = undefined;
  });
  for (const provider of ['claude', 'codex', 'antigravity'] as const) {
    const discovery = provider === 'claude' ? claudeDiscovery : provider === 'codex' ? codexDiscovery : antigravityDiscovery;
    const label = provider === 'claude' ? 'Claude Code' : provider === 'codex' ? 'Codex CLI' : 'Antigravity CLI';
    const targets = provider === 'claude' ? undefined : scannedTargets[provider];
    const inspect = provider === 'claude'
      ? inspectClaudeInstallation
      : provider === 'codex'
        ? (entry: string, _home: string, budget: ReadBudget) => inspectCodexInstallation(entry, budget)
        : (entry: string, _home: string, budget: ReadBudget) => inspectAntigravityInstallation(entry, budget);
  ipcMain.handle(`management:configurations-prepare-detected-${provider}`, async (event, ...args: unknown[]) => {
    assert(event);
    const validArgs = provider === 'codex'
      ? args.length === 4 && (typeof args[3] === 'boolean' || typeof args[3] === 'string')
      : provider === 'antigravity'
        ? args.length === 3
        : args.length === 2;
    if (!validArgs || typeof args[1] !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(args[1])) throw new TypeError('Invalid detected configuration');
    const candidateId = id(args[0]), requestId = args[1];
    const configurationId = (provider === 'codex' || provider === 'antigravity') && args[2] !== null ? id(args[2]) : undefined;
    const selectedRecord = configurationId ? configurations.snapshot().records.find(record => record.id === configurationId) : undefined;
    const canPrepareSelected = provider === 'codex'
      ? !!(selectedRecord?.codex?.canConfigure || selectedRecord?.codex?.canRebind)
      : provider === 'antigravity'
        ? !!(selectedRecord?.antigravity?.canConfigure || selectedRecord?.antigravity?.canRebind)
        : !!selectedRecord?.claude?.canConfigure;
    if (configurationId && (!selectedRecord || selectedRecord.provider !== provider || !canPrepareSelected ||
        targets?.get(configurationId) !== selectedRecord.targetPath)) throw new Error(`${label} 配置已变化，请重新扫描。`);
    const candidate = discovery.candidate(candidateId);
    const paired = provider === 'codex' && typeof args[3] === 'string';
    const desktop = paired ? codexDiscovery.candidate(id(args[3])) : null;
    if (!candidate || (paired && (candidate.kind !== 'standalone' || desktop?.executable !== desktopExecutable))) {
      return { state: configurations.snapshot(), configurationId: null, reason: 'scan-expired' } satisfies DetectedSetupResult;
    }
    if (setupWorkPending) throw new Error('配置检查正在结束，请稍候重试。');
    setupWorkPending = true;
    const current = window()!, revision = generation, target = selectedRecord?.targetPath ?? discovery.targetPath;
    const controller = new AbortController(); let cancelled = false;
    let settle!: (value: DetectedSetupResult) => void;
    const cancellation = new Promise<DetectedSetupResult>(done => { settle = done; });
    const job = { requestId, cancel(reason: 'cancelled' | 'timeout' = 'cancelled') {
      cancelled = true; controller.abort(); settle({ state: configurations.snapshot(), configurationId: null, reason });
    } };
    setup = job;
    const active = () => {
      if (cancelled || revision !== generation || quitting() || window() !== current || current.isDestroyed() || !current.isVisible()) return false;
      assert(event); const latest = discovery.candidate(candidateId);
      return latest?.executable === candidate.executable && latest.entryPath === candidate.entryPath &&
        (!configurationId || configurations.snapshot().records.some(record => record.id === configurationId && record.provider === provider && record.targetPath === target));
    };
    // The trusted Renderer presents this Main-owned target's read scope first. Writes still require confirm.
    const work = (async (): Promise<DetectedSetupResult> => {
      const stopped = (): DetectedSetupResult => ({ state: configurations.snapshot(), configurationId: null, reason: 'cancelled' });
      const checkDesktop = async () => !desktop ||
        (await inspectCodexInstallation(desktop.entryPath, new ReadBudget(controller.signal)).catch(() => null))?.executable === desktopExecutable;
      if (!await checkDesktop()) return { state: configurations.snapshot(), configurationId: null, reason: 'installation-unverified' };
      if (!active()) return stopped();
      const checked = await inspect(candidate.entryPath, dirname(target), new ReadBudget(controller.signal)).catch(() => null);
      if (!active()) return stopped();
      if (checked?.compatibility !== 'verified') return { state: configurations.snapshot(), configurationId: null, reason: 'installation-unverified' };
      if (checked.executable !== candidate.executable || checked.version !== candidate.version) return { state: configurations.snapshot(), configurationId: null, reason: 'installation-changed' };
      const targetPath = await canonicalLocation(target);
      if (!active()) return stopped();
      const existing = configurations.snapshot().records.find(record => record.provider === provider && record.targetPath === targetPath);
      const created = existing ? configurations.snapshot() : await configurations.create({ name: label, provider, targetPath });
      if (created.notice !== 'none') return { state: created, configurationId: null };
      const record = created.records.find(value => value.provider === provider && value.targetPath === targetPath);
      if (!record || !active()) return stopped();
      const discoverCodex = async (): Promise<string | null> => {
        try {
          if (!active() || configurations.snapshot().records.find(value => value.id === record.id)?.targetPath !== targetPath) return null;
          if (!await checkDesktop()) return null;
          const checked = await inspectCodexInstallation(candidate.entryPath, new ReadBudget());
          return active() && checked?.compatibility === 'verified' && checked.executable === candidate.executable &&
            configurations.snapshot().records.find(value => value.id === record.id)?.targetPath === targetPath ? candidate.executable : null;
        } catch { return null; }
      };
      const discoverAntigravity = async (): Promise<string | null> => {
        try {
          if (!active() || configurations.snapshot().records.find(value => value.id === record.id)?.targetPath !== targetPath) return null;
          const checked = await inspectAntigravityInstallation(candidate.entryPath, new ReadBudget());
          return active() && checked?.compatibility === 'verified' && checked.executable === candidate.executable &&
            configurations.snapshot().records.find(value => value.id === record.id)?.targetPath === targetPath ? candidate.entryPath : null;
        } catch { return null; }
      };
      const canPrepareRecord = provider === 'codex'
        ? !!(record.codex?.canConfigure || record.codex?.canRebind)
        : provider === 'antigravity'
          ? !!(record.antigravity?.canConfigure || record.antigravity?.canRebind)
          : !!record.claude?.canConfigure;
      const state = canPrepareRecord
        ? await (provider === 'claude'
            ? configurations.previewDetectedClaude(record.id, candidate.entryPath, candidate.executable)
            : provider === 'codex'
              ? configurations.previewDetectedCodex(record.id, discoverCodex, desktop ? 'desktop' : args[3] === true && candidate.kind === 'standalone')
              : configurations.previewDetectedAntigravity(record.id, discoverAntigravity))
        : created;
      const planId = state.records.find(value => value.id === record.id)?.[provider]?.preview?.id;
      if (!active()) {
        if (planId && configurations.snapshot().records.find(value => value.id === record.id)?.[provider]?.preview?.id === planId) await configurations.cancel(record.id);
        return stopped();
      }
      prepared = planId ? { requestId, configurationId: record.id, planId } : undefined;
      return { state, configurationId: record.id };
    })().catch(detectedLocationFailure).finally(() => { setupWorkPending = false; });
    // The signed bundle is verified on selection and again before and after preparing the hook.
    const verificationMs = provider === 'codex' && (desktop || candidate.entryPath === desktopExecutable) ? 3 * desktopFileVerificationMs : 0;
    const timer = setTimeout(() => job.cancel('timeout'), limits.milliseconds + verificationMs);
    try { return await Promise.race([work, cancellation]); }
    finally { clearTimeout(timer); if (setup === job) setup = undefined; }
  });
  }
  ipcMain.handle('management:configurations-prepare-detected', async (event, ...args: unknown[]) => {
    assert(event);
    if (args.length !== 2 || typeof args[1] !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(args[1])) throw new TypeError('Invalid detected configuration');
    const candidateId = id(args[0]), requestId = args[1];
    const candidate = preflight.detectedConfiguration(candidateId);
    if (!candidate) return { state: configurations.snapshot(), configurationId: null, reason: 'scan-expired' } satisfies DetectedSetupResult;
    if (setupWorkPending) throw new Error('配置检查正在结束，请稍候重试。');
    setupWorkPending = true;
    const current = window()!; const revision = generation;
    const controller = new AbortController();
    let cancelled = false;
    let settle!: (value: DetectedSetupResult) => void;
    const cancellation = new Promise<DetectedSetupResult>(resolve => { settle = resolve; });
    const job = { requestId, cancel(reason: 'cancelled' | 'timeout' = 'cancelled') {
      cancelled = true; controller.abort();
      settle({ state: configurations.snapshot(), configurationId: null, reason });
    } };
    setup = job;
    const active = () => {
      if (cancelled || revision !== generation || quitting() || window() !== current || current.isDestroyed() || !current.isVisible()) return false;
      assert(event);
      const latest = preflight.detectedConfiguration(candidateId);
      return latest?.installation.path === candidate.installation.path && latest.targetPath === candidate.targetPath;
    };
    // The trusted renderer presents Main's fixed read scope before invoking this action.
    // IO is single-flight until it settles, even when cancellation releases the IPC reply.
    const work = (async (): Promise<DetectedSetupResult> => {
      const stopped = (): DetectedSetupResult => ({ state: configurations.snapshot(), configurationId: null, reason: 'cancelled' });
      const checked = await recheckPiInstallation(candidate, new ReadBudget(controller.signal));
      if (!active()) return stopped();
      if (checked !== 'current') return { state: configurations.snapshot(), configurationId: null, reason: checked };
      const targetPath = await canonicalLocation(candidate.targetPath);
      if (!active()) return stopped();
      const existing = configurations.snapshot().records.find(record => record.provider === 'pi' && record.targetPath === targetPath);
      const created = existing ? configurations.snapshot() : await configurations.create({ name: 'pi 默认配置', provider: 'pi', targetPath, installation: candidate.installation });
      if (created.notice !== 'none') return { state: created, configurationId: null };
      const record = created.records.find(value => value.provider === 'pi' && value.targetPath === targetPath);
      if (!record || !active()) return stopped();
      const state = record.connection?.canConfigure ? await configurations.previewDetectedPi(record.id, candidate) : created;
      const planId = state.records.find(value => value.id === record.id)?.connection?.preview?.id;
      if (!active()) {
        const currentPlan = configurations.snapshot().records.find(value => value.id === record.id)?.connection?.preview?.id;
        if (planId && currentPlan === planId) await configurations.cancel(record.id);
        return stopped();
      }
      prepared = planId ? { requestId, configurationId: record.id, planId } : undefined;
      return { state, configurationId: record.id };
    })().catch(detectedLocationFailure).finally(() => { setupWorkPending = false; });
    const timer = setTimeout(() => job.cancel('timeout'), limits.milliseconds);
    try { return await Promise.race([work, cancellation]); }
    finally { clearTimeout(timer); if (setup === job) setup = undefined; }
  });
  ipcMain.handle('management:configurations-rename', (event, value: unknown, name: unknown) => {
    assert(event); const valid = configurationName(name); if (!valid) throw new TypeError('Invalid name'); return configurations.rename(id(value), valid);
  });
  ipcMain.handle('management:configurations-target', (event, value: unknown, target: unknown) => {
    assert(event); return configurations.changeTarget(id(value), path(target), manualInspection);
  });
  ipcMain.handle('management:configurations-pet', (event, value: unknown, pet: PetBinding | null) => { assert(event); return configurations.bindPet(id(value), pet); });
  const operations = { inspect: (value: string) => configurations.inspect(value), preview: (value: string) => configurations.preview(value),
    cancel: (value: string) => configurations.cancel(value), resume: (value: string) => configurations.resume(value),
    disable: (value: string) => configurations.disable(value), remove: (value: string) => configurations.remove(value) };
  for (const [action, operation] of Object.entries(operations)) ipcMain.handle(`management:configurations-${action}`, (event, value: unknown) => { assert(event); return operation(id(value)); });
  ipcMain.handle('management:configurations-confirm', (event, value: unknown, plan: unknown) => { assert(event); return configurations.confirm(id(value), id(plan)); });
  return { invalidate() {
    generation++; setup?.cancel(); scanJob = undefined;
    preflight.invalidateScan(); claudeDiscovery.invalidate(); codexDiscovery.invalidate(); antigravityDiscovery.invalidate();
  } };
}
