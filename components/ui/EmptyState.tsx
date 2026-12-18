import React from 'react';
import { cx } from './cx';

export interface EmptyStateProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ title, description, icon, action, className, ...props }) => (
  <div className={cx('ui-empty-state', className)} {...props}>
    {icon && (
      <span className="ui-empty-state-icon" aria-hidden="true">
        {icon}
      </span>
    )}
    <h2>{title}</h2>
    {description && <p>{description}</p>}
    {action}
  </div>
);
