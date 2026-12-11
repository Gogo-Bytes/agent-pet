import { useEffect, useRef, type RefObject } from 'react';
import type { AgentConfiguration, ConfigurationsApi, ConfigurationsState } from '../../shared/configurations.js';
import type { AntigravityConnectionState } from '../../shared/antigravity-connection.js';
import { Dialog } from './components/Dialog.js';
import { Icon, type IconName } from './components/icons.js';

function PreviewLocation({ icon, label, path }: { icon: IconName; label: string; path: string }) {
  const slash = path.lastIndexOf('/');
  return <div><dt><Icon name={icon} size={16} />{label}</dt><dd><code>{path.slice(0, slash + 1)}<strong>{path.slice(slash + 1)}</strong></code></dd></div>;
}

export function antigravityConnectionSummary(
  state: AntigravityConnectionState | undefined,
): { title: string; tone: 'online' | 'waiting' | 'quiet' | 'error' } {
  switch (state?.status) {
    case 'observing': return { title: '已连接', tone: 'online' };
    case 'waiting': return { title: '等待活动', tone: 'waiting' };
    case 'disabled': return { title: '已暂停', tone: 'quiet' };
    case 'failed': return { title: '连接需要处理', tone: 'error' };
    default: return { title: '还未连接', tone: 'quiet' };
  }
}

const notices: Record<AntigravityConnectionState['notice'], string> = {
  none: '',
  'rescan-required': '需要重新查找 Antigravity CLI 程序。',
  'unsupported-installation': '无法确认这个 Antigravity CLI 程序。',
  'preview-failed': '无法检查连接设置。',
  'stale-preview': '预览已失效，请重新查看设置。',
  'save-failed': '未能确认保存成功。',
  'saved-invalid': '无法核验已登记的程序或 Hooks。请核对配置；如已更换程序，请重新设置连接。',
  retained: '未能完整移除连接。',
};

export function AntigravityConnectionControls({ record, api, run, busy, visible, error, statusHeadingRef, onScan }: {
  record: AgentConfiguration;
  api: ConfigurationsApi;
  run(action: () => Promise<ConfigurationsState>): Promise<boolean>;
  busy: boolean;
  visible: boolean;
  error: string;
  statusHeadingRef: RefObject<HTMLHeadingElement | null>;
  onScan(): void;
}) {
  const state = record.antigravity;
  const preview = state?.preview;
  const summary = antigravityConnectionSummary(state);
  const disabled = busy || !!state?.busy;
  const needsScan = state?.notice === 'rescan-required' || state?.notice === 'unsupported-installation';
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

  return <div className="cfg-deployment" data-quiet={state?.status === 'observing'}>
    <div className={`cfg-connection-status cfg-connection-${summary.tone}`}>
      {state?.canConfigure && !preview && (
        <button ref={configureButton} className="cfg-primary" disabled={disabled} onClick={needsScan ? onScan : openPreview}>
          {needsScan ? '重新扫描' : '设置连接'}
        </button>
      )}
      {state?.canRebind && (
        <button className="cfg-secondary" disabled={disabled} onClick={onScan}>更换 Antigravity 程序</button>
      )}
      {state?.canResume && (
        <button ref={configureButton} className="cfg-primary" disabled={disabled} onClick={() => void run(() => api.resume(record.id))}>
          {state.status === 'disabled' ? '继续连接' : '重新连接'}
        </button>
      )}
    </div>
    {state && notices[state.notice] && <p role="alert">{notices[state.notice]}</p>}
    {visible && preview && (
      <Dialog
        label={title}
        className={`cfg-page cfg-dialog ${initialWrite ? 'cfg-codex-write' : 'cfg-compact-dialog'}`}
        initialFocusRef={cancelButton}
        onClose={() => { if (!disabled) void run(() => api.cancel(record.id)); }}
      >
        <div className="cfg-dialog-shell">
          <header className="cfg-dialog-header">
            <div className="cfg-dialog-title">
              {!initialWrite && <span className="cfg-dialog-emblem"><Icon name="sparkles" /></span>}
              <h2>{title}</h2>
            </div>
            <button className="cfg-dialog-close" aria-label="关闭连接预览" disabled={disabled} onClick={() => void run(() => api.cancel(record.id))}>
              <Icon name="close" />
            </button>
          </header>
          <section className="cfg-dialog-body">
            {initialWrite ? <>
              <p className="cfg-codex-purpose">让宠物根据 Antigravity CLI 的会话和任务状态作出反应。</p>
              <dl className="cfg-write-target cfg-codex-locations">
                <PreviewLocation icon="sparkles" label="Antigravity CLI 程序" path={preview.cli ?? preview.executable} />
                <PreviewLocation icon="code" label={preview.exists ? '将向这个文件追加观察规则' : '将新建观察规则文件'} path={preview.path} />
              </dl>
            </> : <>
              <dl className="cfg-write-target">
                {preview.previous && <><dt>原程序</dt>{preview.previous.map(path => <dd key={path}>{path}</dd>)}</>}
                <dt>{preview.previous ? '新程序' : 'Antigravity CLI 程序'}</dt><dd><code>{preview.cli ?? preview.executable}</code></dd>
                {preview.previous && <><dt>保留原配置文件</dt><dd><code>{preview.path}</code></dd></>}
              </dl>
              {!preview.previous && <div className="cfg-consent-change"><dl className="cfg-write-target"><dt>配置文件</dt><dd><code>{preview.path}</code></dd></dl></div>}
            </>}
            {!preview.canApply && <p role="alert">无法添加连接规则，原配置未改动。</p>}
            {error && <p role="alert">{error}</p>}
          </section>
          <footer className="cfg-dialog-footer">
            <div>
              <button ref={cancelButton} className="cfg-secondary" disabled={disabled} onClick={() => void run(() => api.cancel(record.id))}>{preview.canApply ? '取消' : '关闭'}</button>
              {preview.canApply && (
                <button className="cfg-primary" disabled={disabled} onClick={() => void run(() => api.confirm(record.id, preview.id))}>
                  {disabled ? '正在保存…' : preview.previous ? '更换并重连' : '连接'}
                </button>
              )}
            </div>
          </footer>
        </div>
      </Dialog>
    )}
  </div>;
}
