import { useState } from 'react';
import type { InstallationCandidate } from '../../shared/pi-preflight.js';
import type { CodexDiscoveryState } from '../../shared/codex-discovery.js';
import type { ClaudeDiscoveryState } from '../../shared/claude-discovery.js';
import { Icon } from './components/icons.js';

const kinds = { standalone: '独立安装', npm: 'npm', native: '官方安装', homebrew: 'Homebrew', unknown: '安装方式未确认' };
export function DetectedCliResult({ existing, busy, onSelect, ...result }: {
  existing: boolean; busy: boolean; onSelect(id: string): void;
} & ({ provider: 'claude' | 'codex'; state: ClaudeDiscoveryState | CodexDiscoveryState } |
  { provider: 'pi'; state: { targetPath: string; installations: InstallationCandidate[] } })) {
  const { provider, state } = result;
  const label = provider === 'pi' ? 'pi 默认配置' : provider === 'claude' ? 'Claude Code' : 'Codex CLI';
  const shortLabel = provider === 'pi' ? 'pi' : provider === 'claude' ? 'Claude' : 'Codex';
  const verified = result.provider === 'pi' ? result.state.installations.filter(v => v.compatibility === 'verified-layout')
    .map(v => ({ id: v.id, text: `${v.version ?? '版本未确认'} · ${v.path}` })) : result.state.installations.filter(v => v.compatibility === 'verified')
    .map(v => ({ id: v.id, text: `${kinds[v.kind]} ${v.version ?? ''} · ${v.entryPath}` }));
  const [selectedId, setSelectedId] = useState('');
  const selected = verified.find(value => value.id === selectedId) ?? verified[0];
  return <article className="cfg-detected" aria-label={provider === 'pi' ? label : `${label} 扫描结果`}>
    <div className="cfg-detected-header">
      <span className={`menu-agent-mark agent-${provider}`} aria-hidden="true"><Icon name={provider === 'pi' ? 'pi' : provider === 'claude' ? 'flower' : 'command'} /></span>
      <div className="cfg-detected-identity"><h2>{label}</h2><code title={state.targetPath}>{state.targetPath}</code></div>
      <button className="cfg-primary" disabled={busy || (!existing && !selected)} onClick={() => onSelect(selected?.id ?? '')}>{existing ? '查看连接' : '设置连接'}<Icon name={existing ? 'right' : 'plus'} /></button>
    </div>
    {!existing && verified.length === 1 && <code className="cfg-file-path">{verified[0]?.text}</code>}
    {!existing && verified.length > 1 && <label className="cfg-installation-choice">连接哪个安装？<select aria-label={`${shortLabel} 程序安装`} value={selected?.id} onChange={event => setSelectedId(event.target.value)}>{verified.map(value => <option key={value.id} value={value.id}>{value.text}</option>)}</select></label>}
    {result.provider === 'claude' && !existing && result.state.installations.filter(v => v.compatibility !== 'verified').map(v => <p key={v.id} className="cfg-discovery-note"><code>{v.entryPath}</code> · {v.version && `${v.version} · `}{v.kind === 'npm' && v.executable.endsWith('/cli.js') ? '此入口为 JavaScript，不能用作 Hooks 发送进程的原生身份。请选择 bin/claude.exe 安装。' : v.kind === 'npm' ? '无法核验包入口，请选择以 bin/claude.exe 为入口的 npm 安装。' : '仅支持已核实的 npm 安装。'}</p>)}
    {result.provider === 'codex' && !existing && result.state.installations.filter(v => v.compatibility !== 'verified').map(v => <p key={v.id} className="cfg-discovery-note"><code>{v.entryPath}</code> · 无法核验原生 Codex 程序，请选择独立安装或已签名的官方入口。</p>)}
  </article>;
}
