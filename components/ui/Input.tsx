import React, { useId } from 'react';
import { cx } from './cx';

export const Label: React.FC<React.LabelHTMLAttributes<HTMLLabelElement>> = ({ className, ...props }) => (
  <label className={cx('ui-label', className)} {...props} />
);

type MessageTone = 'muted' | 'error' | 'success';

export interface FieldMessageProps extends React.HTMLAttributes<HTMLParagraphElement> {
  tone?: MessageTone;
}

export const FieldMessage: React.FC<FieldMessageProps> = ({ tone = 'muted', className, ...props }) => (
  <p
    className={cx('ui-field-message', tone !== 'muted' && `ui-field-message-${tone}`, className)}
    role={tone === 'error' ? 'alert' : props.role}
    {...props}
  />
);

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Rótulo visível associado ao campo. Sem rótulo, dica ou erro, o campo é renderizado sozinho (compatibilidade). */
  label?: React.ReactNode;
  /** Texto de ajuda exibido abaixo do campo e ligado por `aria-describedby`. */
  hint?: React.ReactNode;
  /** Mensagem de erro; marca o campo como inválido e é anunciada com `role="alert"`. */
  error?: React.ReactNode;
  wrapperClassName?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, wrapperClassName, className, id, 'aria-describedby': describedBy, 'aria-invalid': ariaInvalid, ...props },
  ref
) {
  const generatedId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const fieldId = id ?? `ui-input-${generatedId}`;
  const hintId = hint && !error ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedByIds = [describedBy, errorId, hintId].filter(Boolean).join(' ') || undefined;

  const field = (
    <input
      ref={ref}
      id={label || hint || error ? fieldId : id}
      className={cx('ui-input', className)}
      aria-invalid={error ? true : ariaInvalid}
      aria-describedby={describedByIds}
      {...props}
    />
  );

  if (!label && !hint && !error) return field;

  return (
    <div className={cx('ui-field', wrapperClassName)}>
      {label && <Label htmlFor={fieldId}>{label}</Label>}
      {field}
      {hint && !error && (
        <FieldMessage id={hintId}>{hint}</FieldMessage>
      )}
      {error && (
        <FieldMessage id={errorId} tone="error">
          {error}
        </FieldMessage>
      )}
    </div>
  );
});

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...props }, ref) {
    return <textarea ref={ref} className={cx('ui-textarea', className)} {...props} />;
  }
);
