import React from 'react';
import { cx } from './cx';

export type SkeletonVariant = 'text' | 'rect' | 'circle';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: SkeletonVariant;
  width?: string | number;
  height?: string | number;
}

/**
 * Marcador de carregamento decorativo: quem anuncia o estado é a região
 * que o contém (por exemplo, `role="status"`), por isso ele é `aria-hidden`.
 */
export const Skeleton: React.FC<SkeletonProps> = ({ variant = 'rect', width, height, className, style, ...props }) => (
  <div
    aria-hidden="true"
    className={cx('ui-skeleton', `ui-skeleton-${variant}`, className)}
    style={{ width, height, ...style }}
    {...props}
  />
);
