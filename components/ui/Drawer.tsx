import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { cx } from './cx';

export interface DrawerProps {
  open: boolean;
  title: string;
  /** Rótulo acessível do painel (ex.: "Navegação mobile"). */
  label: string;
  id?: string;
  onClose: () => void;
  closeLabel?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

/**
 * Gaveta lateral do redesign (etapa 6): fundo clicável, Esc fecha, foco
 * inicial no botão fechar e foco devolvido a quem abriu. Usada pela
 * navegação do celular na casca do painel.
 */
export const Drawer: React.FC<DrawerProps> = ({ open, title, label, id, onClose, closeLabel = 'Fechar', children, footer, className }) => {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previouslyFocused = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    previouslyFocused.current = document.activeElement;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const previous = previouslyFocused.current;
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="ui-drawer-layer">
      <button type="button" className="ui-drawer-backdrop" aria-label={closeLabel} onClick={onClose} />
      <aside id={id} className={cx('ui-drawer', className)} aria-label={label}>
        <div className="ui-drawer-heading">
          <strong title={title}>{title}</strong>
          <button ref={closeButtonRef} type="button" aria-label={closeLabel} onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="ui-drawer-body">{children}</div>
        {footer && <div className="ui-drawer-footer">{footer}</div>}
      </aside>
    </div>
  );
};
