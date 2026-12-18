import React from 'react';
import { Badge } from './ui/Badge';
import { cx } from './ui/cx';

export { Button } from './ui/Button';
export type { ButtonProps, ButtonSize, ButtonVariant } from './ui/Button';
export { FieldMessage, Input, Label, Textarea } from './ui/Input';
export type { FieldMessageProps, InputProps } from './ui/Input';
export { Badge } from './ui/Badge';
export type { BadgeProps, BadgeTone } from './ui/Badge';
export { Card, Surface } from './ui/Card';
export type { CardProps, SurfaceProps } from './ui/Card';
export { Skeleton } from './ui/Skeleton';
export type { SkeletonProps, SkeletonVariant } from './ui/Skeleton';
export { EmptyState } from './ui/EmptyState';
export { Avatar, getAvatarInitials } from './ui/Avatar';
export type { AvatarProps, AvatarSize } from './ui/Avatar';
export { Modal } from './ui/Modal';
export type { ModalProps } from './ui/Modal';
export { ConfirmDialog } from './ui/ConfirmDialog';
export type { ConfirmDialogProps } from './ui/ConfirmDialog';
export { Drawer } from './ui/Drawer';
export type { DrawerProps } from './ui/Drawer';
export { Tabs } from './ui/Tabs';
export type { TabItem, TabsProps } from './ui/Tabs';
export { Table } from './ui/Table';
export type { TableProps } from './ui/Table';
export { Select } from './ui/Select';
export type { SelectProps } from './ui/Select';
export type { EmptyStateProps } from './ui/EmptyState';

export interface PageHeaderProps extends React.HTMLAttributes<HTMLElement> {
  title: string;
  description?: string;
  eyebrow?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ title, description, eyebrow, className, ...props }) => (
  <header className={cx('ui-page-header', className)} {...props}>
    {eyebrow && <Badge>{eyebrow}</Badge>}
    <h1 className={eyebrow ? 'mt-3' : undefined}>{title}</h1>
    {description && <p>{description}</p>}
  </header>
);

export const AuthLayout: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, children, ...props }) => (
  <main className={cx('ui-auth-shell', className)} {...props}>
    <div className="ui-auth-panel">{children}</div>
  </main>
);

type NoticeTone = 'info' | 'success' | 'error';

export interface InlineNoticeProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: NoticeTone;
}

export const InlineNotice: React.FC<InlineNoticeProps> = ({ tone = 'info', className, ...props }) => (
  <div
    className={cx('ui-inline-notice', `ui-inline-notice-${tone}`, className)}
    role={tone === 'error' ? 'alert' : 'status'}
    aria-live={tone === 'error' ? 'assertive' : 'polite'}
    {...props}
  />
);

export interface LoadingStateProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string;
  description?: string;
}

export const LoadingState: React.FC<LoadingStateProps> = ({ title, description, className, ...props }) => (
  <div className={cx('ui-loading-state', className)} role="status" aria-live="polite" aria-busy="true" {...props}>
    <span className="ui-loading-mark" aria-hidden="true" />
    <h1>{title}</h1>
    {description && <p>{description}</p>}
  </div>
);
