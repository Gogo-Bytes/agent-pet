import { useState } from 'react';
import type { InstallationCandidate } from '../../shared/pi-preflight.js';
import type { CodexDiscoveryState } from '../../shared/codex-discovery.js';
import type { ClaudeDiscoveryState } from '../../shared/claude-discovery.js';
import type { AntigravityDiscoveryState } from '../../shared/antigravity-discovery.js';
import { Icon } from './components/icons.js';
import { ModalSelect } from './components/Modal.js';

const kinds = { standalone: '独立安装', npm: 'npm', native: '官方安装', homebrew: 'Homebrew', unknown: '安装方式未确认' };
export function DetectedCliResult({ existing, busy, onSelect, ...result }: {
  existing: boolean; busy: boolean; onSelect(id: string): void;
} & ({ provider: 'claude' | 'codex' | 'antigravity'; state: ClaudeDiscoveryState | CodexDiscoveryState | AntigravityDiscoveryState } |
  { provider: 'pi'; state: { targetPath: string; installations: InstallationCandidate[] } })) {
  const { provider, state } = result;
  const label = provider === 'pi' ? 'pi 默认配置' : provider === 'claude' ? 'Claude Code' : provider === 'codex' ? 'Codex CLI' : 'Antigravity CLI';
  const shortLabel = provider === 'pi' ? 'pi' : provider === 'claude' ? 'Claude' : provider === 'codex' ? 'Codex' : 'Antigravity';
  const verified = result.provider === 'pi' ? result.state.installations.filter(v => v.compatibility === 'verified-layout')
    .map(v => ({ id: v.id, text: `${v.version ?? '版本未确认'} · ${v.path}` })) : result.state.installations.filter(v => v.compatibility === 'verified')
    .map(v => ({ id: v.id, text: `${kinds[v.kind]}${v.version ? ` ${v.version}` : ''} · ${v.entryPath}` }));
  const [selectedId, setSelectedId] = useState('');
  const selected = verified.find(value => value.id === selectedId) ?? verified[0];
  const unverifiedNotes = result.provider === 'claude' && !existing
    ? result.state.installations.filter(v => v.compatibility !== 'verified').map(v => ({ id: v.id, path: v.entryPath, text: `${v.version ? `${v.version} · ` : ''}请使用官方独立安装、Homebrew 或标准 npm 安装。` }))
    : result.provider === 'codex' && !existing
      ? result.state.installations.filter(v => v.compatibility !== 'verified').map(v => ({ id: v.id, path: v.entryPath, text: '无法确认这个 Codex 程序，请选择独立安装或已签名的官方程序。' }))
      : result.provider === 'antigravity' && !existing
        ? result.state.installations.filter(v => v.compatibility !== 'verified').map(v => ({ id: v.id, path: v.entryPath, text: '无法确认这个 Antigravity CLI 程序。' }))
        : [];
  const hasFooter = (!existing && verified.length > 0) || unverifiedNotes.length > 0;
  return <article className="cfg-detected" aria-label={provider === 'pi' ? label : `${label} 扫描结果`}>
    <div className="cfg-detected-header">
      <span className={`menu-agent-mark agent-${provider}`} aria-hidden="true"><Icon name={provider === 'pi' ? 'pi' : provider === 'claude' ? 'flower' : provider === 'codex' ? 'command' : 'sparkles'} /></span>
      <div className="cfg-detected-identity"><h2>{label}</h2><code title={state.targetPath}>{state.targetPath}</code></div>
      <button className={existing ? 'cfg-secondary cfg-detected-action' : 'cfg-primary cfg-detected-action'} disabled={busy || (!existing && !selected)} onClick={() => onSelect(selected?.id ?? '')}>{existing ? '查看连接' : '设置连接'}<Icon name={existing ? 'right' : 'plus'} /></button>
    </div>
    {hasFooter && <div className="cfg-detected-body">
      {!existing && verified.length === 1 && <div className="cfg-detected-pill"><Icon name="verified" size={14} /><code title={verified[0]?.text}>{verified[0]?.text}</code></div>}
      {!existing && verified.length > 1 && <label className="cfg-installation-choice"><span>选择要连接的程序</span><ModalSelect aria-label={`${shortLabel} 程序安装`} value={selected?.id} onChange={event => setSelectedId(event.target.value)}>{verified.map(value => <option key={value.id} value={value.id}>{value.text}</option>)}</ModalSelect></label>}
      {unverifiedNotes.map(note => <p key={note.id} className="cfg-discovery-note"><code>{note.path}</code> · {note.text}</p>)}
    </div>}
  </article>;
}
