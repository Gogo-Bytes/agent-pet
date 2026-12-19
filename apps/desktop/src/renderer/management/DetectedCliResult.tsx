import { useId, useState } from 'react';
import type { InstallationCandidate } from '../../shared/pi-preflight.js';
import type { CodexDiscoveryState } from '../../shared/codex-discovery.js';
import type { ClaudeDiscoveryState } from '../../shared/claude-discovery.js';
import type { AntigravityDiscoveryState } from '../../shared/antigravity-discovery.js';
import type { AgentConfiguration } from '../../shared/configurations.js';
import { useDetectedSetup, type DiscoveryActions } from './useDetectedSetup.js';
import { Icon } from './components/icons.js';
import { ModalSelect } from './components/Modal.js';

const kinds = { standalone: '独立安装', npm: 'npm', native: '官方安装', homebrew: 'Homebrew', unknown: '安装方式未确认' };
const readScope = {
  pi: '扩展和加载设置',
  claude: '插件和观察规则',
  codex: '观察规则（hooks.json）',
  antigravity: '观察规则（hooks.json）',
};

function canPrepare(record: AgentConfiguration): boolean {
  switch (record.provider) {
    case 'pi': return !!record.connection?.canConfigure;
    case 'claude': return record.claude?.mode === 'normal-start' && record.claude.canConfigure;
    case 'codex': return !!(record.codex?.canConfigure || record.codex?.canRebind);
    case 'antigravity': return !!(record.antigravity?.canConfigure || record.antigravity?.canRebind);
    default: return false;
  }
}

export function DetectedCliResult({ record, actions, ...result }: {
  record: AgentConfiguration | undefined; actions: DiscoveryActions;
} & ({ provider: 'claude' | 'codex' | 'antigravity'; state: ClaudeDiscoveryState | CodexDiscoveryState | AntigravityDiscoveryState } |
  { provider: 'pi'; state: { targetPath: string; installations: InstallationCandidate[] } })) {
  const { provider, state } = result;
  const { busy, onSelect, onRescan, onManual } = actions;
  const { checking, prepare, cancel, failure, clearFailure } = useDetectedSetup(provider, actions);
  const existing = record && !checking && !canPrepare(record) ? record : undefined;
  const [shared, setShared] = useState<boolean | string>(false);
  const desktop = result.provider === 'codex' && result.state.installations.find(i => i.kind === 'native' && i.compatibility === 'verified');
  const scopeId = useId();
  const label = provider === 'pi' ? 'pi 默认配置' : provider === 'claude' ? 'Claude Code' : provider === 'codex' ? 'Codex CLI' : 'Antigravity CLI';
  const shortLabel = provider === 'pi' ? 'pi' : provider === 'claude' ? 'Claude' : provider === 'codex' ? 'Codex' : 'Antigravity';
  const verified = result.provider === 'pi' ? result.state.installations.filter(v => v.compatibility === 'verified-layout')
    .map(v => ({ id: v.id, text: `${v.version ?? '版本未确认'} · ${v.path}` })) : result.state.installations.filter(v => v.compatibility === 'verified')
    .map(v => {
      const kind = provider === 'codex' && v.kind === 'native' ? 'ChatGPT 内置' : kinds[v.kind];
      return { id: v.id, text: `${kind}${v.version ? ` ${v.version}` : ''} · ${v.entryPath}` };
    });
  const [selectedId, setSelectedId] = useState('');
  const selected = verified.find(value => value.id === selectedId) ?? verified[0];
  const standalone = result.provider === 'codex' && result.state.installations.some(i => i.id === selected?.id && i.kind === 'standalone');
  const errors = {
    'installation-changed': `刚找到的 ${label} 程序已变更。`, 'installation-unverified': `无法确认刚找到的 ${label} 程序。`,
    'scan-expired': '这次扫描结果已过期。', 'not-directory': '这个位置不是有效文件夹。',
    timeout: '检查超时，尚未修改 Agent 配置。', failed: '没能完成这次检查。', cancelled: '',
  };
  const rescan = failure === 'installation-changed' || failure === 'installation-unverified' || failure === 'scan-expired';
  const unverifiedNotes = result.provider === 'claude' && !existing
    ? result.state.installations.filter(v => v.compatibility !== 'verified').map(v => ({ id: v.id, path: v.entryPath, text: `${v.version ? `${v.version} · ` : ''}请使用官方独立安装、Homebrew 或标准 npm 安装。` }))
    : result.provider === 'codex' && !existing
      ? result.state.installations.filter(v => v.compatibility !== 'verified').map(v => ({ id: v.id, path: v.entryPath, text: '无法确认这个 Codex 程序，请选择独立安装或已签名的官方程序。' }))
      : result.provider === 'antigravity' && !existing
        ? result.state.installations.filter(v => v.compatibility !== 'verified').map(v => ({ id: v.id, path: v.entryPath, text: '无法确认这个 Antigravity CLI 程序。' }))
        : [];
  const hasFooter = (!existing && verified.length > 0) || unverifiedNotes.length > 0;
  return <article className="cfg-detected" aria-label={provider === 'pi' ? label : `${label} 扫描结果`}
    onKeyDown={event => { if (checking && event.key === 'Escape') cancel(); }}>
    <div className="cfg-detected-header">
      <span className={`menu-agent-mark agent-${provider}`} aria-hidden="true"><Icon name={provider === 'pi' ? 'pi' : provider === 'claude' ? 'flower' : provider === 'codex' ? 'command' : 'sparkles'} /></span>
      <div className="cfg-detected-identity"><h2>{label}</h2><code id={`${scopeId}-path`}>{state.targetPath}</code></div>
      {existing && <button className="cfg-secondary cfg-detected-action" disabled={busy} onClick={() => onSelect(existing.id)}>查看连接<Icon name="right" /></button>}
    </div>
    {hasFooter && <div className="cfg-detected-body">
      {!existing && verified.length === 1 && <div className="cfg-detected-pill"><Icon name="verified" size={14} /><code title={verified[0]?.text}>{verified[0]?.text}</code></div>}
      {!existing && verified.length > 1 && <label className="cfg-installation-choice"><span>选择要连接的程序</span><ModalSelect aria-label={`${shortLabel} 程序安装`} disabled={busy || checking} value={selected?.id}
        onChange={event => { setSelectedId(event.target.value); setShared(false); clearFailure(); }}>{verified.map(value => <option key={value.id} value={value.id}>{value.text}</option>)}</ModalSelect></label>}
      {!existing && standalone && <label className="cfg-shared-host">
        <input type="checkbox" checked={shared === true} disabled={busy || checking} onChange={event => setShared(event.target.checked)} />
        同时连接此配置的共享 app-server
      </label>}
      {!existing && standalone && desktop && <label className="cfg-shared-host">
        <input type="checkbox" checked={shared === desktop.id} disabled={busy || checking}
          onChange={event => setShared(event.target.checked ? desktop.id : false)} />
        同时连接 ChatGPT 内置 Codex（两端仅观察会话上下线）
      </label>}
      {!existing && selected && <div className="cfg-read-row">
        <div id={scopeId} className="cfg-read-scope">
          {checking ? <span role="status">正在检查…</span> : <>
            <span>只读检查{readScope[provider]}，不会更改配置。</span>
            {!record && <span>预览会添加连接记录，取消写入后仍保留。</span>}
          </>}
          {failure && <span className="cfg-read-error" role="alert">{errors[failure]}</span>}
        </div>
        {checking ? <button className="cfg-secondary cfg-detected-action" onClick={cancel}>取消检查</button>
          : failure === 'not-directory' ? <button className="cfg-secondary cfg-detected-action" disabled={busy} onClick={record ? () => onSelect(record.id) : onManual}>
            {record ? '返回连接' : '手动选择文件夹'}
          </button>
          : rescan ? <button className="cfg-secondary cfg-detected-action" disabled={busy} onClick={onRescan}>重新扫描</button>
          : <button className="cfg-primary cfg-detected-action" disabled={busy} aria-describedby={`${scopeId}-path ${scopeId}`}
              onClick={() => void prepare(selected.id, record?.id, standalone && shared)}>
              读取并预览<Icon name="right" />
            </button>}
      </div>}
      {unverifiedNotes.map(note => <p key={note.id} className="cfg-discovery-note"><code>{note.path}</code> · {note.text}</p>)}
    </div>}
  </article>;
}
