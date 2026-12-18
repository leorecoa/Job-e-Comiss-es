import React, { useId } from 'react';
import { cx } from './cx';
import { FieldMessage, Label } from './Input';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  wrapperClassName?: string;
}

/**
 * Seleção do redesign (etapa 6): `select` nativo estilizado, com rótulo,
 * ajuda e erro ligados como no Input. Combobox customizado foi omitido de
 * propósito: não há uso real que o select nativo + busca não resolvam.
 */
export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, error, wrapperClassName, className, id, children, ...props },
  ref
) {
  const generatedId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const fieldId = id ?? `ui-select-${generatedId}`;
  const hintId = hint && !error ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  const field = (
    <select
      ref={ref}
      id={label || hint || error ? fieldId : id}
      className={cx('ui-input ui-select', className)}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy}
      {...props}
    >
      {children}
    </select>
  );

  if (!label && !hint && !error) return field;

  return (
    <div className={cx('ui-field', wrapperClassName)}>
      {label && <Label htmlFor={fieldId}>{label}</Label>}
      {field}
      {hint && !error && <FieldMessage id={hintId}>{hint}</FieldMessage>}
      {error && <FieldMessage id={errorId} tone="error">{error}</FieldMessage>}
    </div>
  );
});
