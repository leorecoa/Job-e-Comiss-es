import React from 'react';
import { cx } from './cx';

export interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
  /** Rótulo acessível da região rolável da tabela. */
  label: string;
  wrapperClassName?: string;
}

/**
 * Tabela responsiva do redesign (etapa 6): região com rolagem horizontal
 * focável pelo teclado em telas estreitas, cabeçalho grafite/papel e
 * números tabulares para valores alinharem.
 */
export const Table: React.FC<TableProps> = ({ label, wrapperClassName, className, children, ...props }) => (
  <div className={cx('ui-table-region', wrapperClassName)} role="region" aria-label={label} tabIndex={0}>
    <table className={cx('ui-table', className)} {...props}>
      {children}
    </table>
  </div>
);
