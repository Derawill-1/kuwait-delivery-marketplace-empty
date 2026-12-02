import { useEffect } from 'react';

type ToastProps = {
  message?: string | null;
  kind?: 'error' | 'success' | 'info';
  onClose: () => void;
  duration?: number;
  action?: { label: string; onClick: () => void };
};

export function M3Toast({ message, kind = 'info', onClose, duration, action }: ToastProps) {
  const ms = duration ?? (kind === 'error' ? 7000 : action ? 8000 : 5000);
  useEffect(() => {
    if (!message || !ms) return;
    const t = window.setTimeout(onClose, ms);
    return () => window.clearTimeout(t);
  }, [message, ms]);
  if (!message) return null;
  return (
    <div className="m3-toast-layer">
      <div
        className={`m3-toast m3-toast--${kind}`}
        role={kind === 'error' ? 'alert' : 'status'}
        aria-live={kind === 'error' ? 'assertive' : 'polite'}
      >
        <span className="m3-toast__text">{message}</span>
        {action && <button type="button" className="m3-toast__action" onClick={action.onClick}>{action.label}</button>}
        <button type="button" className="m3-toast__close" onClick={onClose} aria-label="Dismiss">×</button>
      </div>
    </div>
  );
}
