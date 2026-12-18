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
        <Button variant="secondary" type="button" onClick={onCancel}>{cancelLabel}</Button>
        <Button variant={destructive ? 'danger' : 'primary'} type="button" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </>
    )}
  >
    <span className="ui-confirm-dialog-note">Você pode voltar sem fazer nenhuma alteração.</span>
  </Modal>
);
