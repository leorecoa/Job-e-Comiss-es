import React from 'react';
import { Button } from './Button';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Ação destrutiva usa o botão de perigo contido do sistema. */
  destructive?: boolean;
  /** Ação em andamento: botões travados até concluir. */
  busy?: boolean;
  busyLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Confirmação do redesign (etapa 6) sobre o Modal: substitui o
 * `window.confirm` nas telas redesenhadas mantendo a mesma decisão —
 * nada acontece sem confirmar, e cancelar/Esc não executa a ação.
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Voltar',
  destructive = false,
  busy = false,
  busyLabel,
  onConfirm,
  onCancel
}) => (
  <Modal
    open={open}
    title={title}
    description={description}
    onClose={onCancel}
    footer={(
      <>
        <Button variant="secondary" type="button" onClick={onCancel} disabled={busy}>{cancelLabel}</Button>
        <Button variant={destructive ? 'danger' : 'primary'} type="button" onClick={onConfirm} disabled={busy}>
          {busy ? (busyLabel ?? 'Aguarde…') : confirmLabel}
        </Button>
      </>
    )}
  >
    <span className="ui-confirm-dialog-note">Você pode voltar sem fazer nenhuma alteração.</span>
  </Modal>
);
