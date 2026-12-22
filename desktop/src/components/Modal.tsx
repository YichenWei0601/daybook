import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { usePrefs } from '../lib/prefs';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  headerExtra?: ReactNode;
  closable?: boolean;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  size = 'md',
  headerExtra,
  closable = true,
}: ModalProps) {
  const { t } = usePrefs();
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && closable) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, closable, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && closable) onClose();
      }}
    >
      <div
        className={`modal-card modal-${size}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="modal-head">
          <div className="modal-head-text">
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <div className="modal-head-extra">
            {headerExtra}
            {closable ? (
              <button
                type="button"
                className="icon-btn modal-close"
                onClick={onClose}
                aria-label={t('common.close')}
                title={t('common.close')}
              >
                <X size={18} />
              </button>
            ) : null}
          </div>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
