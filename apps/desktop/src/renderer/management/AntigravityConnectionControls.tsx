import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { AgentConfiguration, ConfigurationsApi, ConfigurationsState } from '../../shared/configurations.js';
import type { AntigravityConnectionState } from '../../shared/antigravity-connection.js';
import { connectedTitle, dataDirectoryNotice } from './connection-copy.js';
import { Modal, ModalButton, ModalCard } from './components/Modal.js';
import { Icon, type IconName } from './components/icons.js';

function PreviewLocation({ icon, label, path }: { icon: IconName; label: string; path: string }) {
  const slash = path.lastIndexOf('/');
  return <div><dt><Icon name={icon} size={16} />{label}</dt><dd><code>{path.slice(0, slash + 1)}<strong>{path.slice(slash + 1)}</strong></code></dd></div>;
}

export function antigravityConnectionSummary(
  state: AntigravityConnectionState | undefined,
): { title: string; tone: 'online' | 'waiting' | 'quiet' | 'error' } {
  switch (state?.status) {
    case 'observing': return { title: connectedTitle(state.observedSessions), tone: 'online' };
    case 'waiting': return { title: state.canResume ? '等待重新连接' : '等待活动', tone: 'waiting' };
    case 'disabled': return { title: '已暂停', tone: 'quiet' };
    case 'failed': return { title: '连接需要处理', tone: 'error' };
    default: return { title: '还未连接', tone: 'quiet' };
  }
}

const notices: Record<AntigravityConnectionState['notice'], string> = {
  none: '',
  'data-directory': dataDirectoryNotice, 'scan-required': '',
  'rescan-required': '需要重新查找 Antigravity CLI 程序。',
  'unsupported-installation': '无法确认这个 Antigravity CLI 程序。',
  'preview-failed': '无法检查连接设置。',
  'stale-preview': '预览已失效，请重新查看设置。',
  'save-failed': '未能确认保存成功。',
  'saved-invalid': '无法核验已登记的程序或 Hooks。请核对配置；如已更换程序，请重新设置连接。',
  retained: '未能完整移除连接。',
};

export function AntigravityConnectionControls({ record, api, run, busy, visible, error, statusHeadingRef, onScan, identity, pauseAction }: {
  record: AgentConfiguration;
  api: ConfigurationsApi;
  run(action: () => Promise<ConfigurationsState>): Promise<boolean>;
  busy: boolean;
  visible: boolean;
  error: string;
  statusHeadingRef: RefObject<HTMLHeadingElement | null>;
  onScan(): void;
  identity?: ReactNode;
  pauseAction?: ReactNode;
}) {
  const state = record.antigravity;
  const preview = state?.preview;
  const summary = antigravityConnectionSummary(state);
  const disabled = busy || !!state?.busy;
  const needsScan = state?.notice === 'scan-required' || state?.notice === 'rescan-required' || state?.notice === 'unsupported-installation';
  const cancelButton = useRef<HTMLButtonElement>(null);
  const configureButton = useRef<HTMLButtonElement>(null);
  const previousPreview = useRef<string | null>(null);
  const pendingFocus = useRef<'preview' | 'return' | null>(null);

  useEffect(() => {
    const id = preview?.id ?? null;
    if (id !== previousPreview.current) pendingFocus.current = id ? 'preview' : previousPreview.current ? 'return' : null;
    previousPreview.current = id;
    if (!visible || disabled || !pendingFocus.current) return;
    const target = pendingFocus.current === 'preview' ? cancelButton.current : configureButton.current ?? statusHeadingRef.current;
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      if (target.isConnected) { target.focus(); pendingFocus.current = null; }
    });
    return () => cancelAnimationFrame(frame);
  }, [preview?.id, visible, disabled, statusHeadingRef]);

  const apiRef = useRef(api);
  apiRef.current = api;
  const latestState = useRef(state);
  latestState.current = state;
  const openingPreview = useRef(false);
  const revokePreview = () => {
    if (openingPreview.current || latestState.current?.preview || latestState.current?.busy) {
      void apiRef.current.cancel(record.id).catch(() => {});
    }
  };
  useEffect(() => { if (!visible) revokePreview(); }, [visible, record.id]);
  useEffect(() => () => { revokePreview(); }, [record.id]);

  const openPreview = () => {
    openingPreview.current = true;
    void run(() => api.preview(record.id)).finally(() => { openingPreview.current = false; });
  };

  const initialWrite = !!preview && !preview.previous && preview.canApply;
  const title = preview?.previous ? '更换 Antigravity CLI 程序' : `连接「${record.name}」`;

  return <div className="cfg-deployment">
    <div className="cfg-hero-top">
      {identity}
      <div className={`cfg-hero-actions cfg-connection-${summary.tone}`}>
        {pauseAction}
        {state?.canRebind && (
          <button className="cfg-secondary" disabled={disabled} onClick={onScan}>更换 Antigravity 程序</button>
        )}
        {state?.notice === 'data-directory' && (
          <button className="cfg-primary" disabled={disabled} onClick={() => void run(() => api.inspect(record.id))}>重新检查</button>
        )}
        {state?.canConfigure && !preview && (
          <button ref={configureButton} className="cfg-primary" disabled={disabled} onClick={needsScan ? onScan : openPreview}>
            {needsScan ? '查找程序' : '设置连接'}
          </button>
        )}
        {state?.canResume && (
          <button ref={configureButton} className="cfg-primary" disabled={disabled} onClick={() => void run(() => api.resume(record.id))}>
            {state.status === 'disabled' ? '继续连接' : '重新连接'}
          </button>
        )}
      </div>
    </div>
    {state && notices[state.notice] && <div className="cfg-callout tone-error" role="alert"><Icon name="alert" size={16} /><p>{notices[state.notice]}</p></div>}
    {visible && preview && (
      <Modal
        size="md"
        icon="sparkles"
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
        {initialWrite && <p className="ap-modal-lead">让宠物根据 Antigravity CLI 的会话和任务状态作出反应。</p>}
        <ModalCard>
          <dl className="ap-modal-dl">
            {preview.previous && (
              <div>
                <dt><Icon name="sparkles" size={16} />原程序</dt>
                {preview.previous.map(path => <dd key={path}><code>{path}</code></dd>)}
              </div>
            )}
            <PreviewLocation icon="sparkles" label={preview.previous ? '新程序' : 'Antigravity CLI 程序'} path={preview.cli ?? preview.executable} />
            <PreviewLocation
              icon="code"
              label={preview.previous ? '保留原配置文件' : preview.exists ? '将向这个文件追加观察规则' : '将新建观察规则文件'}
              path={preview.path}
            />
          </dl>
        </ModalCard>
        {!preview.canApply && <p className="ap-modal-alert" role="alert">无法添加连接规则，原配置未改动。</p>}
        {error && <p className="ap-modal-alert" role="alert">{error}</p>}
      </Modal>
    )}
  </div>;
}
