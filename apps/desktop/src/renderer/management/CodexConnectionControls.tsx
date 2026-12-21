import { Fragment, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { AgentConfiguration, ConfigurationsApi, ConfigurationsState } from '../../shared/configurations.js';
import type { CodexConnectionState } from '../../shared/codex-connection.js';
import { connectedTitle, dataDirectoryNotice } from './connection-copy.js';
import type { SessionRecord } from '@agent-pet/domain';
import { requestLabels, requestStatus } from './home-projection.js';
import { Modal, ModalButton, ModalCard } from './components/Modal.js';
import { Icon, type IconName } from './components/icons.js';

function PreviewLocation({ icon, label, path }: { icon: IconName; label: string; path: string }) {
  const parts = path.split('/');
  return <div><dt><Icon name={icon} size={16} />{label}</dt><dd><code dir="ltr">{parts.map((part, index) =>
    index === parts.length - 1 ? <strong key={index}>{part}</strong> : <Fragment key={index}>{part}/<wbr /></Fragment>)}</code></dd></div>;
}

export function codexConnectionSummary(state: CodexConnectionState | undefined): { title: string; tone: 'online' | 'waiting' | 'quiet' | 'error' } {
  switch (state?.status) {
    case 'observing': return { title: connectedTitle(state.observedSessions), tone: 'online' };
    case 'waiting': return { title: state.canResume ? '等待重新连接' : '等待活动', tone: 'waiting' };
    case 'disabled': return { title: '已暂停', tone: 'quiet' };
    case 'failed': return { title: '连接需要处理', tone: 'error' };
    default: return { title: '还未连接', tone: 'quiet' };
  }
}
const notices: Record<CodexConnectionState['notice'], string> = {
  none: '', 'data-directory': dataDirectoryNotice, 'scan-required': '',
  'rescan-required': '需要重新查找 Codex 程序。', 'unsupported-installation': '无法确认这个 Codex 程序。',
  'host-missing': '没有找到共享 app-server。也可以只连接独立安装的 Codex。',
  'host-unverified': '无法确认所选配置的共享 app-server 程序。',
  'hook-profile-changed': '新宿主需要不同的 Hooks。请保留原连接，或移除后重新设置。',
  'hooks-disabled': '这个配置关闭了 Hooks。开启后才能接收会话消息。',
  'preview-failed': '无法检查连接设置。', 'stale-preview': '预览已失效，请重新查看设置。',
  'save-failed': '未能确认保存成功。',
  'saved-invalid': '无法核验已登记的程序或 Hooks。请核对配置；如已更换程序，请重新设置连接。',
  retained: '未能完整移除连接。',
};
export function CodexConnectionControls({ record, latest, api, run, busy, visible, error, statusHeadingRef, onScan, identity, pauseAction }: {
  latest: SessionRecord | undefined;
  record: AgentConfiguration; api: ConfigurationsApi; run(action: () => Promise<ConfigurationsState>): Promise<boolean>;
  busy: boolean; visible: boolean; error: string; statusHeadingRef: RefObject<HTMLHeadingElement | null>; onScan(): void;
  identity?: ReactNode; pauseAction?: ReactNode;
}) {
  const state = record.codex, preview = state?.preview;
  const initialWrite = preview?.canApply && !preview.previous;
  const summary = codexConnectionSummary(state), disabled = busy || !!state?.busy;
  const needsScan = state?.notice === 'scan-required' || state?.notice === 'rescan-required' || state?.notice === 'unsupported-installation' || state?.notice === 'host-missing' || state?.notice === 'host-unverified';
  const title = preview?.previous ? `更换「${record.name}」的 Codex 程序` : `连接「${record.name}」`;
  const cancelButton = useRef<HTMLButtonElement>(null), configureButton = useRef<HTMLButtonElement>(null);
  const previousPreview = useRef<string | null>(null), pendingFocus = useRef<'preview' | 'return' | null>(null);
  useEffect(() => {
    const id = preview?.id ?? null;
    if (id !== previousPreview.current) pendingFocus.current = id ? 'preview' : previousPreview.current ? 'return' : null;
    previousPreview.current = id;
    if (!visible || disabled || !pendingFocus.current) return;
    const target = pendingFocus.current === 'preview' ? cancelButton.current : configureButton.current ?? statusHeadingRef.current;
    if (!target) return;
    const frame = requestAnimationFrame(() => { if (target.isConnected) { target.focus(); pendingFocus.current = null; } });
    return () => cancelAnimationFrame(frame);
  }, [preview?.id, visible, disabled, statusHeadingRef]);
  // Revoking a transient preview never stops an already configured Codex session.
  const apiRef = useRef(api); apiRef.current = api;
  const latestState = useRef(state); latestState.current = state;
  const openingPreview = useRef(false);
  const revokePreview = () => {
    if (openingPreview.current || latestState.current?.preview || latestState.current?.busy)
      void apiRef.current.cancel(record.id).catch(() => {});
  };
  useEffect(() => { if (!visible) revokePreview(); }, [visible, record.id]);
  useEffect(() => () => { revokePreview(); }, [record.id]);
  const openPreview = () => {
    openingPreview.current = true;
    void run(() => api.preview(record.id)).finally(() => { openingPreview.current = false; });
  };
  return <div className="cfg-deployment">
    <div className="cfg-hero-top">
      {identity}
      <div className={`cfg-hero-actions cfg-connection-${summary.tone}`}>
        {pauseAction}
        {state?.canRebind && <button className="cfg-secondary" disabled={disabled} onClick={onScan}>更换 Codex 程序</button>}
        {state?.notice === 'data-directory' && (
          <button className="cfg-primary" disabled={disabled} onClick={() => void run(() => api.inspect(record.id))}>重新检查</button>
        )}
        {state?.canConfigure && !preview && <button ref={configureButton} className="cfg-primary" disabled={disabled} onClick={needsScan ? onScan : openPreview}>{needsScan ? '查找程序' : '设置连接'}</button>}
        {state?.canResume && <button ref={configureButton} className="cfg-primary" disabled={disabled} onClick={() => void run(() => api.resume(record.id))}>{state.status === 'disabled' ? '继续连接' : '重新连接'}</button>}
      </div>
    </div>
    {state && notices[state.notice] && <div className="cfg-callout tone-error" role="alert"><Icon name="alert" size={16} /><p>{notices[state.notice]}</p></div>}
    {state?.status === 'observing' && state.lastUnconfirmedSession &&
      <div className="cfg-callout tone-info" role="status"><Icon name="info" size={16} /><p>
        会话「{state.lastUnconfirmedSession}」已断开，{requestLabels.unconfirmed}。请在 Codex 中核对最终结果后再重试。
      </p></div>}
    {state?.status === 'waiting' && !state.canResume && !latest && <div className="cfg-callout tone-info" role="status"><Icon name="info" size={16} /><p>如果还没审核连接规则，请在 Codex 中输入 <code>/hooks</code>。</p></div>}
    {state?.status === 'waiting' && !state.canResume && latest?.connected === false && latest.requestOutcome &&
      <div className="cfg-callout tone-info" role="status"><Icon name="info" size={16} /><p>上次会话 · {requestStatus(latest)}
        {['failed', 'unconfirmed'].includes(latest.requestOutcome) && '。请在 Codex 中核对最终结果后再重试。'}</p></div>}
    {visible && preview && (
      <Modal
        size="md"
        icon="command"
        title={title}
        closeLabel="关闭连接预览"
        closeDisabled={disabled}
        initialFocusRef={cancelButton}
        onClose={() => { if (!disabled) void run(() => api.cancel(record.id)); }}
        footer={
          <>
            <ModalButton ref={cancelButton} variant="secondary" disabled={disabled} onClick={() => void run(() => api.cancel(record.id))}>
              {preview.canApply ? '取消' : '关闭'}
            </ModalButton>
            {preview.canApply && (
              <ModalButton variant="primary" disabled={disabled} onClick={() => void run(() => api.confirm(record.id, preview.id))}>
                {disabled ? '正在保存…' : preview.previous ? '更换并重连' : '连接'}
              </ModalButton>
            )}
          </>
        }
      >
        {initialWrite && (
          <p className="ap-modal-lead">
            {preview.events.includes('UserPromptSubmit') ? '让宠物根据 Codex 的会话和任务活动作出反应。' : '让宠物感知 Codex 会话的开始和结束。'}
          </p>
        )}
        <ModalCard>
          <dl className="ap-modal-dl">
            {preview.previous && (
              <div>
                <dt><Icon name="command" size={16} />原程序</dt>
                {preview.previous.map(path => <dd key={path}><code>{path}</code></dd>)}
              </div>
            )}
            <PreviewLocation icon="command" label={preview.previous ? '新程序' : 'Codex 程序'} path={preview.cli ?? preview.executable} />
            {preview.cli && preview.cli !== preview.executable && <PreviewLocation icon="link" label={preview.pairedDesktop ? 'ChatGPT 内置 Codex' : '共享 app-server'} path={preview.executable} />}
            <PreviewLocation
              icon="code"
              label={preview.previous ? '不改动的 Hooks 配置' : preview.exists ? '将向这个文件追加观察规则' : '将新建观察规则文件'}
              path={preview.path}
            />
          </dl>
        </ModalCard>
        {!preview.canApply && <p className="ap-modal-alert" role="alert">{preview.hooksDisabled ? notices['hooks-disabled'] : '无法添加连接规则，原配置未改动。'}</p>}
        {error && <p className="ap-modal-alert" role="alert">{error}</p>}
      </Modal>
    )}
  </div>;
}
