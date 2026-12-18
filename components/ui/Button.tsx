import React from 'react';
import { cx } from './cx';

/**
 * Botão base do redesign (etapa 1).
 * `danger` é a ação destrutiva contida (contorno); `destructive` é o
 * apelido histórico preenchido, mantido para não quebrar telas existentes.
 * Todos os tamanhos respeitam o toque mínimo de 44px.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'destructive';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading = false, disabled, className, children, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      className={cx('ui-button', `ui-button-${variant}`, size !== 'md' && `ui-button-${size}`, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <span className="ui-button-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
});
