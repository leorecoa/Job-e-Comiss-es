import React from 'react';
import { cx } from './cx';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Superfície atenuada, sem sombra, para agrupamentos secundários. */
  muted?: boolean;
  /** Raio maior (22px), reservado a superfícies de destaque. */
  large?: boolean;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(function Card(
  { muted = false, large = false, className, ...props },
  ref
) {
  return (
    <div
      ref={ref}
      className={cx('ui-card', muted && 'ui-card-muted', large && 'ui-card-lg', className)}
      {...props}
    />
  );
});

export interface SurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  muted?: boolean;
}

/** Apelido histórico de `Card`, mantido para as telas que já usam `Surface`. */
export const Surface = React.forwardRef<HTMLDivElement, SurfaceProps>(function Surface(
  { muted = false, className, ...props },
  ref
) {
  return <div ref={ref} className={cx('ui-surface', muted && 'ui-surface-muted', className)} {...props} />;
});
