import React from 'react';
import { cx } from './cx';

export type AvatarSize = 'sm' | 'md' | 'lg';

export interface AvatarProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** Nome exibido; as iniciais são derivadas dele quando não há foto. */
  name: string;
  src?: string | null;
  size?: AvatarSize;
}

export const getAvatarInitials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] || '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] || '' : '';
  return `${first}${last}`.toLocaleUpperCase('pt-BR');
};

/**
 * Avatar do redesign (etapa 6): foto quando existe; sem foto, iniciais
 * sobre grafite com dourado contido. Decorativo por padrão porque o nome
 * acompanha o avatar nas telas; quem usa sozinho passa `aria-label`.
 */
export const Avatar: React.FC<AvatarProps> = ({ name, src, size = 'md', className, ...props }) => (
  <span
    className={cx('ui-avatar', size !== 'md' && `ui-avatar-${size}`, className)}
    aria-hidden={props['aria-label'] ? undefined : true}
    {...props}
  >
    {src ? <img src={src} alt="" /> : getAvatarInitials(name)}
  </span>
);
