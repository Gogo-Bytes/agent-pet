import { forwardRef, type ButtonHTMLAttributes, type ReactNode, type RefObject, type SelectHTMLAttributes } from 'react';
import { Dialog } from './Dialog.js';
import { Icon, type IconName } from './icons.js';
import './modal.css';

export function Modal({
  label,
  title,
  icon,
  tone = 'default',
  size = 'md',
  className = '',
  closeDisabled = false,
  closeLabel = '关闭弹窗',
  onClose,
  initialFocusRef,
  footer,
  children,
}: {
  label?: string;
  title: ReactNode;
  icon?: IconName;
  tone?: 'default' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  closeDisabled?: boolean;
  closeLabel?: string;
  onClose: () => void;
  initialFocusRef?: RefObject<HTMLElement | null>;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog
      label={label ?? (typeof title === 'string' ? title : '弹窗')}
      className={`ap-modal ap-modal-${size} ${className}`.trim()}
      onClose={onClose}
      {...(initialFocusRef ? { initialFocusRef } : {})}
    >
      <div className="ap-modal-shell">
        <header className="ap-modal-header">
          <div className="ap-modal-title-group">
            {icon && (
              <span className={`ap-modal-emblem ${tone === 'danger' ? 'tone-danger' : ''}`} aria-hidden="true">
                <Icon name={icon} />
              </span>
            )}
            <h2>{title}</h2>
          </div>
          <button
            type="button"
            className="ap-modal-close"
            aria-label={closeLabel}
            disabled={closeDisabled}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </header>
        <div className="ap-modal-body">{children}</div>
        {footer && <footer className="ap-modal-footer">{footer}</footer>}
      </div>
    </Dialog>
  );
}

export function ModalCard({
  tinted = false,
  className = '',
  children,
}: {
  tinted?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return <div className={`ap-modal-card ${tinted ? 'is-tinted' : ''} ${className}`.trim()}>{children}</div>;
}

export type ModalButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-soft';

export const ModalButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ModalButtonVariant; size?: 'md' | 'sm' }
>(function ModalButton({ variant = 'secondary', size = 'md', className = '', type = 'button', ...props }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={`ap-btn ap-btn-${variant} ${size === 'sm' ? 'ap-btn-sm' : ''} ${className}`.trim()}
      {...props}
    />
  );
});

export function ModalSelect({ className = '', children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="ap-modal-select-wrap">
      <select className={`ap-modal-select ${className}`.trim()} {...props}>
        {children}
      </select>
      <Icon name="down" className="ap-modal-select-chevron" />
    </div>
  );
}
