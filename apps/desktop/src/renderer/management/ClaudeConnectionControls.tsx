import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AgentConfiguration, ConfigurationsApi, ConfigurationsState } from '../../shared/configurations.js';
import type { ClaudeConnectionState } from '../../shared/claude-connection.js';
import { Modal, ModalButton, ModalCard } from './components/Modal.js';
import { Icon } from './components/icons.js';
import { ConnectionConsent } from './components/ConnectionConsent.js';
import './claude-connection.css';

export function claudeConnectionSummary(state: ClaudeConnectionState | undefined): { title: string; tone: 'online' | 'waiting' | 'quiet' | 'error' } {
  const normal = state?.mode === 'normal-start';
  switch (state?.status) {
    case 'observing': return { title: normal ? '已连接' : '观察已连接', tone: 'online' };
    case 'waiting': return { title: '等待 Claude 会话', tone: 'waiting' };
    case 'disabled': return { title: '已暂停', tone: 'quiet' };
    case 'disconnected': return { title: '已断开', tone: 'quiet' };
    case 'failed': return { title: '连接需要处理', tone: 'error' };
    default: return { title: '还未连接', tone: 'quiet' };
  }
}

const notices: Record<ClaudeConnectionState['notice'], string> = {
  none: '', 'choose-executable': '请选择 Claude Code 程序。',
  'unsupported-installation': '无法确认这个 Claude 程序。请选择 npm 安装里的 bin/claude.exe。',
  'hooks-disabled': '这个配置关闭了 Hooks。开启后才能接收会话消息。',
  'changed-executable': '程序入口已改指其他安装。请重新选择 Claude 程序。',
  'skills-plugin-too-old': '此版本不支持自动加载 skills 目录中的插件。请选择 Claude Code 2.1.157 或更高版本。',
  'skills-plugin-unverified': '无法核实此安装是否支持自动加载 skills 目录中的插件。请检查 Claude Code 的 npm 安装后重试。',
  'preview-failed': '无法准备设置预览，请重新选择程序后重试。',
  'stale-preview': '这份预览已失效，请重新查看设置后再确认。',
  'save-failed': '未能确认保存成功。',
  'start-failed': '无法开始观察。',
  'resume-required': '',
  retained: '未能完整移除 Claude 连接。',
  disabled: '',
  disconnected: '',
  'saved-invalid': '无法核实连接记录或已登记的 Hooks。请检查所选配置后重连。',
};

export function ClaudeConnectionControls({ record, api, run, busy, visible, statusHeadingRef, error, identity, pauseAction }: {
  record: AgentConfiguration; api: ConfigurationsApi; run: (action: () => Promise<ConfigurationsState>) => Promise<boolean>;
  busy: boolean; visible: boolean; error: string; statusHeadingRef: RefObject<HTMLHeadingElement | null>;
  identity?: ReactNode; pauseAction?: ReactNode;
}) {
  const state = record.claude;
  const normal = state?.mode === 'normal-start';
  const summary = claudeConnectionSummary(state);
  const disabled = busy || !!state?.busy;
  const configure = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const previousPreview = useRef<string | null>(null);
  const pendingFocus = useRef<'preview' | 'return' | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const preview = state?.preview;
  const upgrading = preview?.operation === 'upgrade';
  const rebinding = preview?.operation === 'rebind';
  useEffect(() => {
    if ((preview?.id ?? null) !== previousPreview.current) pendingFocus.current = preview ? 'preview' : previousPreview.current ? 'return' : null;
    previousPreview.current = preview?.id ?? null;
    if (!visible || disabled || !pendingFocus.current) return;
    const frame = requestAnimationFrame(() => {
      const target = pendingFocus.current === 'preview' ? cancel.current : configure.current ?? statusHeadingRef.current;
      target?.focus({ preventScroll: true });
      if (document.activeElement === target) pendingFocus.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [preview, disabled, visible, statusHeadingRef]);
  useEffect(() => { setCopyStatus(''); }, [state?.launchCommand]);
  const notice = state && notices[state.notice];
  const blocked = normal && !rebinding && preview && (!preview.settings || !preview.settings.canApply);
  async function copy() {
    if (!state?.launchCommand) return;
    try { await navigator.clipboard.writeText(state.launchCommand); setCopyStatus('命令已复制'); }
    catch { setCopyStatus('无法复制，请选择命令后手动复制。'); }
  }
  async function resume() {
    if (await run(() => api.resume(record.id))) requestAnimationFrame(() => statusHeadingRef.current?.focus({ preventScroll: true }));
  }
  return <div className="cfg-deployment cfg-claude">
    <div className="cfg-hero-top">
      {identity}
      <div className={`cfg-hero-actions cfg-connection-${summary.tone}`}>
        {pauseAction}
        {normal && state?.canResume && state.status === 'disabled' && <button ref={configure} hidden={!!preview} className="cfg-secondary" disabled={disabled} onClick={() => void run(() => api.preview(record.id))}>更换 Claude 程序</button>}
        {normal && state?.canUpgrade && <button ref={configure} hidden={!!preview} className="cfg-secondary" disabled={disabled} onClick={() => void run(() => api.preview(record.id))}>启用任务反馈</button>}
        {state?.canResume && <button className="cfg-primary" disabled={disabled} onClick={() => void resume()}>{state.status === 'disabled' ? '继续连接' : '重新连接'}</button>}
        {state?.canConfigure && <button ref={configure} hidden={!!preview} className="cfg-primary" disabled={disabled} onClick={() => void run(() => api.preview(record.id))}>设置连接</button>}
      </div>
    </div>
    {notice && !preview && <div className={`cfg-callout ${summary.tone === 'error' ? 'tone-error' : 'tone-info'}`} role={summary.tone === 'error' ? 'alert' : 'status'}><Icon name={summary.tone === 'error' ? 'alert' : 'info'} size={16} /><p>{notice}</p></div>}
    {!normal && state?.configured && state.launchCommand && <div className="cfg-claude-launch">
      <label htmlFor="claude-launch-command">终端启动命令</label><div className="cfg-claude-command"><input id="claude-launch-command" readOnly spellCheck={false} value={state.launchCommand} title={state.launchCommand} onFocus={event => event.target.select()} /><button className="cfg-secondary" onClick={() => void copy()}>复制命令</button></div>
      {copyStatus && <p role="status">{copyStatus}</p>}
    </div>}
    {preview && visible && (
      <Modal
        size="md"
        icon="flower"
        title={rebinding ? '更换 Claude 程序' : upgrading ? '启用任务反馈' : '连接 Claude Code'}
        closeLabel="取消连接设置"
        closeDisabled={disabled}
        initialFocusRef={cancel}
        onClose={() => { if (!disabled) void run(() => api.cancel(record.id)); }}
        footer={
          <>
            <ModalButton ref={cancel} variant="secondary" disabled={disabled} onClick={() => void run(() => api.cancel(record.id))}>
              {blocked ? '关闭' : '取消'}
            </ModalButton>
            {!blocked && (
              <ModalButton variant="primary" disabled={disabled} onClick={() => void run(() => api.confirm(record.id, preview.id))}>
                {disabled ? '正在保存…' : rebinding ? '更换并重连' : upgrading ? '启用任务反馈' : normal ? '连接' : '生成启动命令'}
              </ModalButton>
            )}
          </>
        }
      >
        <ModalCard>
          {normal && (
            <dl className="ap-modal-dl">
              {rebinding && <div><dt>原程序</dt><dd><code>{preview.previousExecutable}</code></dd></div>}
              <div><dt>{rebinding ? '新程序' : 'Claude Code 程序'}</dt><dd><code>{preview.executable}</code></dd></div>
            </dl>
          )}
          {normal && preview.settings && (
            <ConnectionConsent target={preview.settings} action={preview.settings.kind === 'plugin' ? '将在这里安装本地插件' : preview.settings.exists ? '将向这个文件追加观察规则' : '将新建配置文件并添加观察规则'}>
              {upgrading ? '下次新开 Claude 会话时，宠物也能反映任务活动。' : '让宠物感知新开的 Claude 会话和任务活动。'}
            </ConnectionConsent>
          )}
          {rebinding && <p className="ap-modal-lead">不改动 Claude Code 配置。</p>}
          {!normal && <p className="ap-modal-lead">仅通过启动命令观察 Claude Code 是否在线，不改动其配置。</p>}
        </ModalCard>
        {blocked && <p className="ap-modal-alert" role="alert">{preview.settings?.reason || '无法安全更新配置文件。'}</p>}
        {(error || notice) && <p className="ap-modal-alert" role="alert">{error || notice}</p>}
      </Modal>
    )}
  </div>;
}
