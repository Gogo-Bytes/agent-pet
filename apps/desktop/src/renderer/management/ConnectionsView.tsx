import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { SessionBubble, SessionState, TaskFailure } from '@agent-pet/domain';
import { configurationOnline, type AgentConfiguration, type ConfigurationsState, type InstallationScan } from '../../shared/configurations.js';
import type { PetAssetsState } from '../../shared/pet-assets.js';
import { DetectedCliResult } from './DetectedCliResult.js';
import { connectionSummary, findingSummary } from './connection-copy.js';
import type { ManagementBridge } from './management-store.js';
import { Icon, type IconName } from './components/icons.js';
import { Modal } from './components/Modal.js';
import { GlassButton } from '../shared/ui/Glass.js';
import { ManualConnectionDialog } from './ManualConnectionDialog.js';
import { DeploymentControls } from './DeploymentControls.js';
import { CodexConnectionControls, codexConnectionSummary } from './CodexConnectionControls.js';
import { ClaudeConnectionControls, claudeConnectionSummary } from './ClaudeConnectionControls.js';
import { AntigravityConnectionControls, antigravityConnectionSummary } from './AntigravityConnectionControls.js';
import type { DiscoveryActions } from './useDetectedSetup.js';
import { RemoveConnectionDialog } from './RemoveConnectionDialog.js';
import { activeSessionLabel, connectionLabels, onlineSessions, petLabel, providerSubtitle } from './home-projection.js';
import { taskKinds, type ConnectionTasks, type TaskKind } from './connection-tasks.js';
import './connections.css';

const taskLabels = { waiting_input: '等你处理', 'error-unread': '错误未读', 'completed-unread': '完成未读', working: '工作中' };

const marks: Record<AgentConfiguration['provider'], IconName> = { pi: 'pi', codex: 'command', claude: 'flower', antigravity: 'sparkles', opencode: 'code', gemini: 'sparkles', cursor: 'diagonal' };
export function AgentMark({ record }: { record: Pick<AgentConfiguration, 'provider'> }) { return <span className={`menu-agent-mark agent-${record.provider}`} aria-hidden="true"><Icon name={marks[record.provider]} /></span>; }
const labels = { available: '位置可用', unchecked: '未检查', attention: '需要处理', unsupported: '暂不支持' };

export function recordSummary(record: AgentConfiguration) {
  if (record.provider === 'antigravity') return antigravityConnectionSummary(record.antigravity);
  if (record.provider === 'codex') return codexConnectionSummary(record.codex);
  if (record.provider === 'claude') return claudeConnectionSummary(record.claude);
  return connectionSummary(record.connection);
}

function Identity({ record, label, activity, onRename, busy, statusRef }: { label: string; activity: string; record: AgentConfiguration; onRename: (name: string) => Promise<boolean>; busy: boolean; statusRef: RefObject<HTMLHeadingElement | null> }) {
  const [editing, setEditing] = useState(false);
  const summary = recordSummary(record);
  const [name, setName] = useState(record.name);
  const subtitle = providerSubtitle(record);
  const trigger = useRef<HTMLButtonElement>(null);
  function cancel() { setEditing(false); requestAnimationFrame(() => trigger.current?.focus()); }
  return <div className={`cfg-identity ${editing ? 'is-editing' : ''} ${record.name.length > 18 ? 'is-long' : ''}`}>
    <AgentMark record={record} />
    <div className="cfg-identity-main">
      {editing ? <form className="cfg-inline-name" onSubmit={event => {
        event.preventDefault();
        if (name.trim() && !busy) void onRename(name).then(saved => { if (saved) cancel(); });
      }}>
        <input aria-label="连接名称" autoFocus maxLength={40} value={name} onFocus={event => event.target.select()}
          onChange={event => setName(event.target.value)} onKeyDown={event => {
            if (event.key === 'Escape') { event.stopPropagation(); cancel(); }
          }} />
        <div className="cfg-inline-actions"><button type="button" className="cfg-name-cancel" disabled={busy} onClick={cancel}>取消</button><button className="cfg-name-save" disabled={busy || !name.trim()}>保存</button></div>
      </form> : <div className="cfg-identity-name"><h2 tabIndex={-1}>{label}</h2><button ref={trigger} className="cfg-icon-button" aria-label="重命名" disabled={busy} onClick={() => { setName(record.name); setEditing(true); }}><Icon name="edit" size={15} /></button></div>}
      <div className="cfg-identity-meta">
        {subtitle && <span className="cfg-provider-name">{subtitle}</span>}
        <h3 ref={statusRef} tabIndex={-1} className={`cfg-status-badge cfg-connection-${summary.tone}`}><span className="cfg-status-dot" aria-hidden="true" />{summary.title}</h3>
        {summary.tone === 'online' && <span className="cfg-provider-name" role="status">{activity}</span>}
      </div>
    </div>
  </div>;
}

const recovery: Record<TaskFailure, string> = {
  authentication: '认证失败，请在 Agent 中检查登录或凭据后重试。',
  access: '账号访问受限，请检查账号状态和组织权限。',
  billing: '计费异常，请检查账号的账单和额度。',
  'rate-limit': '请求过于频繁，请稍后在 Agent 中重试。',
  service: '服务暂时不可用，请稍后在 Agent 中重试。',
  request: '请求无效，请在 Agent 中检查请求内容和参数。',
  model: '找不到模型，请在 Agent 中检查所选模型。',
};

function ClaudeFeedback({ sessions }: { sessions: SessionState['sessions'] }) {
  const latest = Object.values(sessions).reduce<SessionState['sessions'][string] | undefined>(
    (last, session) => !last || session.observedAt >= last.observedAt ? session : last, undefined);
  if (!latest || latest.connected !== false || latest.status === 'error') return null;
  return <details className="cfg-feedback">
    <summary>上次会话 · {latest.workId ? '已收到任务反馈' : '未确认任务执行'}</summary>
    <p>{latest.workId ? '未确认最终结果，请在 Claude Code 中查看。' :
      '已收到会话连接信号。如果发过请求，请在 Claude Code 中检查登录状态和请求结果。'}</p>
  </details>;
}

function UnreadResults({ results, acknowledge, statusRef }: {
  results: SessionBubble[];
  acknowledge: (notificationId: number) => Promise<void>;
  statusRef: RefObject<HTMLHeadingElement | null>;
}) {
  const [failed, setFailed] = useState<number | null>(null);
  const list = useRef<HTMLElement>(null);
  async function markRead(id: number, index: number, button: HTMLButtonElement) {
    try {
      await acknowledge(id);
      requestAnimationFrame(() => {
        if (button.isConnected || document.activeElement !== document.body) return;
        const remaining = list.current?.querySelectorAll('button');
        (remaining?.[index] ?? remaining?.[index - 1] ?? statusRef.current)?.focus({ preventScroll: true });
      });
    } catch { setFailed(id); }
  }
  return <section className="cfg-card cfg-info-card cfg-unread" ref={list} aria-label="未读结果">
    {results.map(({ notificationId, status, name, failure }, index) => {
      const error = status === 'error-unread';
      const label = error ? '发生错误' : '已完成';
      return <div key={notificationId} data-task={status} tabIndex={-1} className="cfg-card-row">
        <div className="cfg-card-row-info">
          <span className="cfg-card-label"><Icon name={error ? 'alert' : 'check'} size={14} />{label}</span>
          <strong className="cfg-pet-name">{name}</strong>
          {error && <span className="cfg-recovery">{failure ? recovery[failure] : '请在原会话中查看错误详情，再决定是否重试。'}</span>}
        </div>
        <button type="button" className="cfg-secondary cfg-row-btn" aria-label={`标为已读，${name}，${label}`}
          onClick={event => void markRead(notificationId, index, event.currentTarget)}>
          {failed === notificationId ? '重试标为已读' : '标为已读'}
        </button>
      </div>;
    })}
  </section>;
}

export function ConnectionsView({ visible, tasks, failures, reviewId, state, sessions, loading, assets, petName, bridge, run, busy, error }: {
  visible: boolean; tasks: ConnectionTasks; failures: string[]; reviewId: string | undefined; state: ConfigurationsState | null; sessions: SessionState; loading: boolean; bridge: ManagementBridge;
  assets: PetAssetsState; petName: string;
  run: (action: () => Promise<ConfigurationsState>) => Promise<boolean>; busy: boolean; error: string;
}) {
  const [requestedPage, setPage] = useState<'library' | 'agent' | 'discover'>('library');
  const [removalId, setRemovalId] = useState<string | null>(null);
  const [bindingId, setBindingId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [manual, setManual] = useState<{ existing: AgentConfiguration | null; path: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [folderError, setFolderError] = useState('');
  const folderRequest = useRef(0);
  const [results, setResults] = useState<InstallationScan | null>(null);
  const { pi: scan, claude: claudeScan, codex: codexScan, antigravity: antigravityScan } = results ?? {};
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanConfigurationId, setScanConfigurationId] = useState<string | null>(null);
  const scanRequest = useRef<string | null>(null);
  const main = useRef<HTMLElement>(null);
  const statusHeadingRef = useRef<HTMLHeadingElement>(null);
  const removedFocus = useRef(false);
  const records = state?.records ?? [];
  const names = connectionLabels(records);
  const [jump, setJump] = useState<TaskKind | null>(null);
  const kinds = taskKinds.filter(kind => tasks.totals[kind].count > 0);
  const piInstalls = scan?.notice === 'none' ? scan.installations : [];
  const detected = piInstalls.filter(value => value.compatibility === 'verified-layout');
  const automatic = detected.length ? scan?.automaticTarget : undefined;
  const existingDetected = automatic ? records.find(record => record.provider === 'pi' && record.targetPath === automatic.path) : undefined;
  const existingClaude = claudeScan ? records.find(record => record.provider === 'claude' && record.targetPath === claudeScan.targetPath) : undefined;
  const existingCodex = records.find(record => record.provider === 'codex' &&
    (scanConfigurationId ? record.id === scanConfigurationId : record.targetPath === codexScan?.targetPath));
  const codexTarget = scanConfigurationId ? existingCodex?.targetPath : codexScan?.targetPath;
  const existingAntigravity = records.find(record => record.provider === 'antigravity' &&
    (scanConfigurationId ? record.id === scanConfigurationId : record.targetPath === antigravityScan?.targetPath));
  const antigravityTarget = scanConfigurationId ? existingAntigravity?.targetPath : antigravityScan?.targetPath;
  const removing = records.find(record => record.id === removalId);
  const binding = records.find(record => record.id === bindingId);
  const selectedRecord = records.find(record => record.id === selected);
  const recordsReady = !!state;
  const onlineCount = records.filter(configurationOnline).length;
  const page = !recordsReady || (requestedPage === 'agent' && !selectedRecord) ? 'library' : requestedPage;
  const current = selectedRecord ?? (page === 'library' ? records[0] : undefined);
  useEffect(() => () => { folderRequest.current++; cancelCliScan(); }, []);
  useEffect(() => { if (!visible || !recordsReady) { folderRequest.current++; setPicking(false); setFolderError(''); setManual(null); setRemovalId(null); setBindingId(null); } }, [visible, recordsReady]);
  useEffect(() => {
    if (!visible || !reviewId) return;
    cancelCliScan();
    setScanning(false);
    setSelected(reviewId);
    setPage('agent');
  }, [visible, reviewId]);
  useEffect(() => {
    if (!visible || page !== 'agent') return;
    main.current?.querySelector('.cfg-index [aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
    main.current?.querySelector('.cfg-content-scroll')?.scrollTo(0, 0);
  }, [visible, page, current?.id]);
  const previewRecordId = current && (current.connection?.preview || current.claude?.preview || current.codex?.preview || current.antigravity?.preview) ? current.id : null;
  useEffect(() => {
    // Narrow layouts hide the unselected detail, including a modal opened there before resizing.
    if (visible && page === 'library' && previewRecordId) { setSelected(previewRecordId); setPage('agent'); }
  }, [visible, page, previewRecordId]);
  useEffect(() => { if (visible && !main.current?.querySelector('dialog[open]')) main.current?.querySelector<HTMLElement>('h1,h2')?.focus({ preventScroll: true }); }, [page, visible]);
  useEffect(() => {
    if (!visible || !removedFocus.current) return;
    const frame = requestAnimationFrame(() => { main.current?.querySelector<HTMLElement>('h1,h2')?.focus({ preventScroll: true }); removedFocus.current = false; });
    return () => cancelAnimationFrame(frame);
  }, [removalId, visible]);
  useEffect(() => {
    if (!jump) return;
    const target = main.current?.querySelector<HTMLElement>(`[data-task="${jump}"]`);
    target?.scrollIntoView({ block: 'nearest' });
    target?.focus({ preventScroll: true });
    setJump(null);
  }, [jump]);

  function showTask(kind: TaskKind) {
    const { connections } = tasks.totals[kind];
    const index = page === 'agent' ? connections.indexOf(current?.id ?? '') : -1;
    setSelected(connections[(index + 1) % connections.length]!);
    setPage('agent');
    setJump(kind);
  }
  async function chooseFolder(existing: AgentConfiguration | null = null) {
    if (busy || picking) return;
    const request = ++folderRequest.current;
    setPicking(true); setFolderError('');
    try {
      const path = await bridge.locations.choose();
      if (request !== folderRequest.current || path === null) return;
      if (typeof path === 'string') setManual({ existing, path });
      else setFolderError('请选择配置文件夹本身，不要选择文件或链接。');
    } catch { if (request === folderRequest.current) setFolderError('没能选中这个文件夹。'); }
    finally { if (request === folderRequest.current) setPicking(false); }
  }
  async function detect(configurationId: string | null = null) {
    cancelCliScan();
    const request = crypto.randomUUID();
    scanRequest.current = request;
    setFolderError(''); setScanConfigurationId(configurationId); setResults(null);
    setScanning(true); setScanError(''); setPage('discover');
    try {
      const result = await bridge.configurations.scanInstallations(request, configurationId);
      if (scanRequest.current !== request) return;
      if (!result) { setPage(configurationId ? 'agent' : 'library'); return; }
      setResults(result);
      const target = configurationId ? records.find(record => record.id === configurationId)?.provider : null;
      const requested = target === 'codex' || target === 'antigravity' ? [result[target]] : Object.values(result);
      if (requested.some(value => !value || value.notice === 'failed' || value.notice === 'busy'))
        setScanError(configurationId ? `没能完成${target === 'antigravity' ? ' Antigravity CLI' : ' Codex'} 扫描。` : '部分程序没能检查完。');
    } catch { if (scanRequest.current === request) setScanError('没能完成扫描。'); }
    finally { if (scanRequest.current === request) { setScanning(false); scanRequest.current = null; } }
  }
  function cancelCliScan() {
    const request = scanRequest.current;
    scanRequest.current = null;
    if (request) void bridge.configurations.cancelScan(request).catch(() => setScanError('未能确认扫描已取消。'));
  }
  function cancelScan() { cancelCliScan(); setScanning(false); setPage(scanConfigurationId ? 'agent' : 'library'); }
  const scans = Object.entries(scanConfigurationId ? (existingAntigravity ? { 'Antigravity CLI': antigravityScan } : { Codex: codexScan }) : { pi: scan, 'Claude Code': claudeScan, Codex: codexScan, 'Antigravity CLI': antigravityScan });
  const noInstalls = scans.every(([, result]) => result?.scan === 'complete' && result.notice === 'none' && !result.installations.length);
  const skipped = scans.filter(([, result]) => result?.notice === 'cancelled').map(([name]) => name);
  const browsing = page === 'library' || page === 'agent';
  const emptyTitle = state ? '还没有连接' : loading ? '正在读取连接…' : null;
  const discovery: DiscoveryActions | null = state && {
    visible, busy: busy || picking, state, bridge, run,
    onCancelError: setScanError,
    onRescan: () => void detect(scanConfigurationId),
    onManual: () => void chooseFolder(),
    onSelect: id => { setSelected(id); setPage('agent'); },
  };
  const modalOpen = !!(binding || removing || manual || previewRecordId);
  const listNotice = !modalOpen && (error || scanError) && <p className="cfg-notice" role="alert">{error || scanError}</p>;
  return <section hidden={!visible} className="cfg-page co-embedded" aria-label="Agent 配置管理" data-page={page}>
    <article ref={main} className="cfg-menu">
      {folderError && !manual && <p className="cfg-notice" role="alert">{folderError}</p>}
      {browsing ? <>
        <header className="cfg-library-head"><div className="cfg-overview">
          <h1 tabIndex={-1}>连接</h1>
          {records.length > 1 && <span>{onlineCount} / {records.length} 在线</span>}
          {records.length > 1 && failures.length > 0 && <button className="cfg-issues" onClick={() => {
            const index = failures.indexOf(current?.id ?? '');
            setSelected(failures[(index + 1) % failures.length]!);
            setPage('agent');
          }}>{failures.length} 需处理<Icon name="right" size={14} /></button>}
        </div>{recordsReady && records.length > 0 && <div className="cfg-add-actions"><button className="cfg-scan-button" disabled={busy} onClick={() => void detect()}><Icon name="scan" />自动扫描</button><GlassButton flat className="cfg-manual-button" aria-label="手动添加" disabled={busy || picking} onClick={() => void chooseFolder()}><Icon name="plus" size={23} /></GlassButton></div>}</header>
        {records.length > 1 && kinds.length > 0 && <nav className="cfg-tasks" aria-label="任务概览">
          {kinds.map(kind => <button key={kind} data-kind={kind} onClick={() => showTask(kind)}>
            {taskLabels[kind]} <strong>{tasks.totals[kind].count}</strong><Icon name="right" size={14} />
          </button>)}
        </nav>}
        <div className="cfg-library-body"><nav className="cfg-index" aria-label="已添加连接">{records.map(record => {
          const subtitle = providerSubtitle(record);
          const group = tasks.groups.get(record.id)!;
          const count = group.unread.length;
          const unreadLabel = count ? `${count} 条未读` : null;
          const itemSummary = recordSummary(record);
          const label = names.get(record.id)!;
          const activity = configurationOnline(record) ? activeSessionLabel(group.sessions) : '';
          const countOnline = record.connection?.observedSessions ?? record.codex?.observedSessions ?? record.antigravity?.observedSessions;
          const detail = activity || (itemSummary.tone === 'online' && countOnline ? `${countOnline} 个会话` : itemSummary.title);
          const needsAttention = itemSummary.tone === 'error' || record.availability === 'attention';
          return <button key={record.id} data-config={record.id} aria-label={[label, subtitle, itemSummary.title, activity, unreadLabel, labels[record.availability]].filter(Boolean).join('，')} aria-pressed={current?.id === record.id} onClick={() => { setSelected(record.id); setPage('agent'); }}>
            <AgentMark record={record} />
            <span>
              <strong>{label}</strong>
              {itemSummary.tone !== 'error' && record.availability !== 'unsupported' && <small>{detail}</small>}
              {(subtitle || unreadLabel) && <small>{[unreadLabel, subtitle].filter(Boolean).join(' · ')}</small>}
            </span>
            {needsAttention || record.availability === 'unsupported'
              ? <span className="cfg-index-state">{record.availability === 'unsupported' ? '未支持' : '需处理'}</span>
              : <span className={`cfg-index-dot tone-${itemSummary.tone}`} title={itemSummary.title} aria-hidden="true" />}
          </button>;
        })}</nav>
          <div className="cfg-content-scroll">{current ? (() => {
            const pauseAction = current.antigravity?.configured && current.antigravity.status !== 'disabled'
              ? <button className="cfg-secondary" disabled={busy || current.antigravity.busy} onClick={() => void run(() => bridge.configurations.disable(current.id))}>暂停连接</button>
              : current.codex?.configured && current.codex.status !== 'disabled'
                ? <button className="cfg-secondary" disabled={busy || current.codex.busy} onClick={() => void run(() => bridge.configurations.disable(current.id))}>暂停连接</button>
                : current.provider === 'claude' && current.claude?.configured && (!current.claude.canResume || current.claude.mode === 'normal-start') && current.claude.status !== 'disabled'
                  ? <button className="cfg-secondary" disabled={busy || current.claude.busy} onClick={() => { void run(() => bridge.configurations.disable(current.id)).then(saved => { if (saved) requestAnimationFrame(() => statusHeadingRef.current?.focus({ preventScroll: true })); }); }}>暂停连接</button>
                  : current.connection?.canRemove && current.connection.receiving !== 'stopped'
                    ? <button className="cfg-secondary" disabled={busy || current.connection.busy} onClick={() => void run(() => bridge.configurations.disable(current.id))}>{current.connection.receiving === 'unknown' ? '尝试暂停连接' : '暂停连接'}</button>
                    : null;
            const canChangeLocation = !(busy || picking || !!current.connection?.deployedPath || current.claude?.configured || (current.codex && !current.codex.canConfigure) || (current.antigravity && !current.antigravity.canConfigure) || current.id === 'legacy-pi');
            const { sessions: group, unread: results } = tasks.groups.get(current.id)!;
            const activity = activeSessionLabel(group);
            const live = configurationOnline(current) ? onlineSessions(group, sessions.bubbles) : [];
            const displayRecord = { ...current, name: names.get(current.id)! };
            const identityNode = <Identity label={displayRecord.name} record={current} activity={activity} statusRef={statusHeadingRef} busy={busy} onRename={name => run(() => bridge.configurations.rename(current.id, name))} />;
            return <section className="cfg-detail" key={current.id}><button className="cfg-text-button cfg-mobile-back" onClick={() => setPage('library')}><Icon name="left" />我的连接</button>
              <div className="cfg-card cfg-hero-card">
                <section className="cfg-receiving" aria-label="连接状态">{current.provider === 'antigravity' ? <AntigravityConnectionControls identity={identityNode} pauseAction={pauseAction} onScan={() => void detect(current.id)} statusHeadingRef={statusHeadingRef} visible={visible} record={displayRecord} api={bridge.configurations} run={run} busy={busy} error={error} /> : current.provider === 'codex' ? <CodexConnectionControls identity={identityNode} pauseAction={pauseAction} onScan={() => void detect(current.id)} statusHeadingRef={statusHeadingRef} visible={visible} record={displayRecord} api={bridge.configurations} run={run} busy={busy} error={error} /> : current.provider === 'claude' ? <ClaudeConnectionControls identity={identityNode} pauseAction={pauseAction} statusHeadingRef={statusHeadingRef} visible={visible} record={displayRecord} api={bridge.configurations} run={run} busy={busy} error={error} /> : <DeploymentControls identity={identityNode} pauseAction={pauseAction} statusHeadingRef={statusHeadingRef} visible={visible} record={displayRecord} api={bridge.configurations} run={run} busy={busy} error={error} />}</section>
              </div>
              {current.claude?.scope === 'task-events' && current.claude.status === 'waiting' &&
                <ClaudeFeedback key={current.id} sessions={group} />}
              {results.length > 0 && bridge.acknowledgeResult && <UnreadResults results={results}
                acknowledge={bridge.acknowledgeResult} statusRef={statusHeadingRef} />}
              {live.length > 0 && <section className="cfg-card cfg-sessions" aria-label="在线会话">
                <h3>在线会话</h3>
                {live.map(session => <div key={session.id} data-task={session.behavior} tabIndex={session.behavior ? -1 : undefined} className="cfg-card-row">
                  <strong>{session.name}</strong><span>{session.status}</span>
                </div>)}
              </section>}
              <div className="cfg-card cfg-info-card">
                {(current.availability !== 'unsupported' || current.pet) && (
                  <section className="cfg-card-row" aria-label="宠物绑定">
                    <div className="cfg-card-row-info">
                      <span className="cfg-card-label">宠物</span>
                      <strong className="cfg-pet-name" role="status">{current.pet ? petLabel(current.pet.assetId, current.pet.name) : '未绑定'}</strong>
                    </div>
                    <button className="cfg-secondary cfg-row-btn" aria-haspopup="dialog" disabled={busy || !assets.records.length}
                      onClick={() => setBindingId(current.id)}>{current.pet ? '管理绑定' : '选宠物'}</button>
                  </section>
                )}
                <section className="cfg-card-row" aria-label="配置位置">
                  <div className="cfg-card-row-info">
                    <span className="cfg-card-label">配置文件夹</span>
                    <div className="cfg-location-path"><span className="cfg-folder-emblem"><Icon name="folder" size={16} /></span><code id="config-target-path" title={current.targetPath}>{current.targetPath}</code></div>
                  </div>
                  <button className="cfg-secondary cfg-row-btn" aria-label="更换位置" aria-describedby="config-target-path" disabled={!canChangeLocation} onClick={() => void chooseFolder(current)}>更换位置</button>
                </section>
                {current.provider !== 'claude' && current.provider !== 'codex' && current.provider !== 'antigravity' && (
                  <section className="cfg-card-row cfg-position-row" aria-label="配置检查">
                    <div className="cfg-card-row-info">
                      <span className="cfg-card-label">配置位置检查</span>
                      <span className={`cfg-position-result cfg-result-${current.availability}`}>{labels[current.availability]}</span>
                      {current.inspection?.findings.length ? <div className="cfg-position-findings">{current.inspection.findings.map(finding => <p key={finding}>{findingSummary[finding]}</p>)}</div> : null}
                    </div>
                    <button className="cfg-secondary cfg-row-btn" disabled={busy || current.provider !== 'pi'} onClick={() => void run(() => bridge.configurations.inspect(current.id))}>检查位置</button>
                  </section>
                )}
              </div>
              <div className="cfg-card cfg-danger-card">
                <div className="cfg-card-row">
                  <div className="cfg-card-row-info">
                    <strong className="cfg-danger-title">移除连接</strong>
                  </div>
                  <button className="cfg-delete" disabled={busy} aria-label="移除连接" onClick={() => setRemovalId(current.id)}><Icon name="trash" />移除连接</button>
                </div>
              </div>
            </section>;
          })() : <div className="cfg-empty">
            {emptyTitle && <><Icon name="folder" /><h2 tabIndex={-1}>{emptyTitle}</h2></>}
            {state && <div className="cfg-add-actions">
              <button className="cfg-primary" disabled={busy || picking} onClick={() => void detect()}><Icon name="scan" />自动扫描</button>
              <button className="cfg-secondary" disabled={busy || picking} onClick={() => void chooseFolder()}><Icon name="folder" />手动添加</button>
            </div>}
            {listNotice}
          </div>}
            {current && listNotice}
          </div></div>
      </> : <>
        <header className="cfg-subpage-head">
          <button className="cfg-text-button" onClick={cancelScan}><Icon name="left" />我的连接</button>
          {!scanning && <>
            <h1 tabIndex={-1}>{scanConfigurationId ? (existingAntigravity ? '查找 Antigravity CLI 程序' : '查找 Codex 程序') : '自动扫描'}</h1>
            <button className="cfg-secondary" disabled={busy || picking} onClick={() => void detect(scanConfigurationId)}><Icon name="replay" />重新扫描</button>
          </>}
        </header>
        <div className="cfg-content-scroll"><section className="cfg-discovery">
          {scanning ? <div className="cfg-scan-stage" role="status"><div className="cfg-radar" aria-hidden="true"><span className="cfg-radar-sweep" /><span className="cfg-radar-dot dot-one" /><span className="cfg-radar-dot dot-two" /><span className="cfg-radar-core"><Icon name="scan" /></span></div><h1 tabIndex={-1}>{scanConfigurationId ? (existingAntigravity ? '正在查找 Antigravity CLI' : '正在查找 Codex') : '正在查找安装'}</h1><button className="cfg-secondary" onClick={cancelScan}>取消扫描</button></div> : <>
            <div className="cfg-results">
              {discovery && antigravityScan && antigravityTarget && antigravityScan.installations.length > 0 &&
                <DetectedCliResult provider="antigravity" state={{ ...antigravityScan, targetPath: antigravityTarget }} record={existingAntigravity} actions={discovery} />}
              {discovery && codexScan && codexTarget && codexScan.installations.length > 0 &&
                <DetectedCliResult provider="codex" state={{ ...codexScan, targetPath: codexTarget }} record={existingCodex} actions={discovery} />}
              {discovery && claudeScan && claudeScan.installations.length > 0 &&
                <DetectedCliResult provider="claude" state={claudeScan} record={existingClaude} actions={discovery} />}
              {discovery && automatic &&
                <DetectedCliResult provider="pi" state={{ targetPath: automatic.path, installations: detected }} record={existingDetected} actions={discovery} />}
              {piInstalls.filter(installation => installation.compatibility === 'unverified').map(installation => <div className="cfg-result" key={installation.id}><AgentMark record={{ provider: 'pi' }} /><div><strong>pi <span>{installation.version ?? '版本未确认'}</span></strong><code>{installation.path}</code><small>无法确认这是可连接的 pi 程序。</small></div></div>)}</div>
            {noInstalls && <div className="cfg-empty"><Icon name="scan" /><h2>{scanConfigurationId ? (existingAntigravity ? '没有找到 Antigravity CLI 程序' : '没有找到 Codex 程序') : '没有找到已安装的 Agent'}</h2><button className="cfg-secondary" disabled={busy || picking} onClick={() => void chooseFolder()}>手动添加</button></div>}
            {!!skipped.length && <p className="cfg-notice" role="status">已跳过：{skipped.join('、')}</p>}
            {scanConfigurationId && !existingCodex && !existingAntigravity && <p role="alert">原配置已移除，请返回连接列表。</p>}
            {!scanError && scans.some(([, result]) => result?.scan === 'limited' && result.notice === 'none') && <p className="cfg-notice" role="status">只检查了部分安装位置。</p>}
            {!noInstalls && <div className="cfg-discovery-manual"><button className="cfg-text-button" disabled={busy || picking} onClick={() => void chooseFolder()}>手动添加<Icon name="right" /></button></div>}{listNotice}
          </>}
        </section></div>
      </>}
    </article>
    {binding && visible && (
      <Modal size="sm" icon="pet" title={`给「${names.get(binding.id)}」选宠物`} closeLabel="关闭绑定窗口"
        closeDisabled={busy} onClose={() => { if (!busy) setBindingId(null); }}>
        <div className="pet-agent-options">{assets.records.map(asset => {
          const selected = binding.pet?.assetId === asset.id ? binding.pet : null;
          return <button key={asset.id} disabled={busy} aria-pressed={!!selected} onClick={async () => {
            const pet = selected ? null : { assetId: asset.id, name: petName };
            if (await run(() => bridge.configurations.bindPet(binding.id, pet))) setBindingId(null);
          }}>
            <Icon name="pet" /><span>{petLabel(asset.id, selected?.name ?? petName)}</span>
            <small className="pet-agent-action">{selected ? '解除绑定' : binding.pet ? '改用这只' : '绑定'}</small>
          </button>;
        })}</div>
        {error && <p className="ap-modal-alert" role="alert">{error}</p>}
      </Modal>
    )}
    {removing && visible && <RemoveConnectionDialog record={{ ...removing, name: names.get(removing.id)! }} busy={busy} error={error} onClose={() => setRemovalId(null)} onRemove={() => void run(() => bridge.configurations.remove(removing.id)).then(removed => { if (removed) { removedFocus.current = true; setRemovalId(null); setSelected(null); setPage('library'); } })} />}
    {manual && visible && <ManualConnectionDialog {...manual} records={records} bridge={bridge} run={run} busy={busy || picking} error={folderError || error} onChoose={() => void chooseFolder(manual.existing)} onClose={() => setManual(null)} onSelect={id => { setManual(null); setSelected(id); setPage('agent'); }} />}
  </section>;
}
