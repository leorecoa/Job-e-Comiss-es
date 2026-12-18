import React, { useEffect } from 'react';
import { X, CheckCircle, AlertCircle, Info } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  message: string;
  type: ToastType;
}

export interface ToastContainerProps {
  toasts: ToastMessage[];
  removeToast: (id: string) => void;
}

/**
 * Avisos do redesign (etapa 6): região `aria-live` (erro é assertivo),
 * fechamento automático em 5s e botão de fechar com rótulo. A API é a
 * mesma do Toast histórico; `components/Toast.tsx` reexporta daqui.
 */
export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, removeToast }) => (
  <div className="ui-toast-region">
    {toasts.map((toast) => (
      <ToastItem key={toast.id} toast={toast} onRemove={removeToast} />
    ))}
  </div>
);

const ToastItem: React.FC<{ toast: ToastMessage; onRemove: (id: string) => void }> = ({ toast, onRemove }) => {
  useEffect(() => {
    const timer = setTimeout(() => onRemove(toast.id), 5000);
    return () => clearTimeout(timer);
  }, [toast.id, onRemove]);

  const icon = toast.type === 'success'
    ? <CheckCircle size={20} aria-hidden="true" />
    : toast.type === 'error'
      ? <AlertCircle size={20} aria-hidden="true" />
      : <Info size={20} aria-hidden="true" />;

  return (
    <div
      className={`ui-toast ui-toast-${toast.type}`}
      role={toast.type === 'error' ? 'alert' : 'status'}
      aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
    >
      {icon}
      <p>{toast.message}</p>
      <button type="button" onClick={() => onRemove(toast.id)} className="ui-toast-close" aria-label="Fechar notificação">
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
};
