import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { AgentConfiguration, ConfigurationsState, ConfigurationsApi } from '../../shared/configurations.js';
import { connectionNoticeText, connectionSummary, findingSummary } from './connection-copy.js';
import { Modal, ModalButton, ModalCard } from './components/Modal.js';
import { FileChanges } from './components/FileChanges.js';
import { Icon } from './components/icons.js';

export function DeploymentControls({ record, api, run, busy, visible = true, statusHeadingRef, error, identity, pauseAction }: { identity?: ReactNode; pauseAction?: ReactNode; error: string; statusHeadingRef: RefObject<HTMLHeadingElement | null>; visible?: boolean; record: AgentConfiguration; api: ConfigurationsApi; run: (action: () => Promise<ConfigurationsState>) => Promise<boolean>; busy: boolean }) {
  const state = record.connection;
  const preview = state?.preview;
  const summary = connectionSummary(state);
  const disabled = busy || !!state?.busy;
  const configureButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const previousPreview = useRef<string | null>(null);
  const pendingFocus = useRef<'preview' | 'return' | null>(null);
  const title = preview?.action === 'blocked' ? '无法添加 pi 扩展' : `连接「${record.name}」`;
  const previewId = preview?.id ?? null;
  useEffect(() => {
    if (previewId !== previousPreview.current) {
      pendingFocus.current = previewId ? 'preview' : previousPreview.current ? 'return' : null;
      previousPreview.current = previewId;
    }
    const target = pendingFocus.current === 'preview' ? cancelButton.current
      : pendingFocus.current === 'return' ? configureButton.current ?? statusHeadingRef.current : null;
    if (!visible || !target || (target instanceof HTMLButtonElement && target.disabled)) return;
    const frame = requestAnimationFrame(() => {
      if (target.isConnected) { target.focus(); if (document.activeElement === target) pendingFocus.current = null; }
    });
    return () => cancelAnimationFrame(frame);
  }, [previewId, visible, disabled]);
  const resumeLabel = state?.status === 'failed' ? '重试连接' : state?.saved === 'disabled' ? '继续连接' : '重新连接';
  const routineNotice = !state || ['none', 'resume-required', 'disabled', 'stopped'].includes(state.notice);
  const quiet = summary.tone === 'online' && routineNotice && !state?.canResume && !state?.canConfigure && !preview;
  return <div className="cfg-deployment">
    <div className="cfg-hero-top">
      {identity}
      <div className={`cfg-hero-actions cfg-connection-${summary.tone}`}>
        {pauseAction}
        {state?.canResume && <button className="cfg-primary" disabled={disabled} onClick={() => void run(() => api.resume(record.id))}>{disabled ? '请稍候…' : resumeLabel}</button>}
        {state?.canConfigure && !preview && <button ref={configureButton} className="cfg-primary" disabled={disabled} onClick={() => void run(() => api.preview(record.id))}>设置连接</button>}
      </div>
    </div>
    {state?.receiving === 'active' && state.status === 'configured-waiting' && <div className="cfg-callout tone-info" role="status"><Icon name="info" size={16} /><p>如未启动 pi，照常启动即可；如已启动，请在 pi 会话空闲时输入 <code>/reload</code>。</p></div>}
    {state && !preview && !routineNotice && <div className={`cfg-callout ${summary.tone === 'error' ? 'tone-error' : 'tone-info'}`} role={summary.tone === 'error' ? 'alert' : 'status'}><Icon name={summary.tone === 'error' ? 'alert' : 'info'} size={16} /><p>{connectionNoticeText[state.notice]}</p></div>}
    {preview && visible && (
      <Modal
        size="md"
        icon="pi"
        title={title}
        closeLabel="取消连接设置"
        closeDisabled={disabled}
        initialFocusRef={cancelButton}
        onClose={() => { if (!disabled) void run(() => api.cancel(record.id)); }}
        footer={
          <>
            <ModalButton ref={cancelButton} variant="secondary" disabled={disabled} onClick={() => void run(() => api.cancel(record.id))}>
              {preview.action === 'create' ? '取消' : '返回'}
            </ModalButton>
            {preview.action === 'create' && (
              <ModalButton variant="primary" disabled={disabled} onClick={() => void run(() => api.confirm(record.id, preview.id))}>连接</ModalButton>
            )}
          </>
        }
      >
        <ModalCard>
          {preview.action === 'create' ? (
            <>
              {preview.executable && (
                <div>
                  <span className="ap-modal-label">pi 程序</span>
                  <code className="ap-modal-code">{preview.executable}</code>
                </div>
              )}
              <FileChanges root={preview.target.path} file={preview.path} directories={preview.createDirectories} />
            </>
          ) : (
            <>
              <code className="ap-modal-code">{preview.findings.includes('existing-extension') ? preview.path : preview.target.path}</code>
              {[...new Set(preview.findings.filter(f => f !== 'missing-target').map(f => findingSummary[f]))].map(reason => (
                <p className="ap-modal-lead" key={reason}>{reason}</p>
              ))}
            </>
          )}
        </ModalCard>
        {(error || (state && !routineNotice)) && <p className="ap-modal-alert" role="alert">{error || (state && connectionNoticeText[state.notice])}</p>}
      </Modal>
    )}
  </div>;
}
