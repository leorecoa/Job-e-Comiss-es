import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { FieldMessage, Input, Label } from './ui';

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
  required?: boolean;
  minLength?: number;
  /** Texto de ajuda visível abaixo do campo (ex.: regra da senha). */
  hint?: string;
  ariaInvalid?: boolean;
  /** IDs extras para aria-describedby (ex.: mensagem de erro do formulário). */
  describedBy?: string;
}

/** Campo de senha com botão de mostrar/ocultar (olho) acessível. */
export const PasswordField: React.FC<PasswordFieldProps> = ({
  id,
  label,
  value,
  onChange,
  autoComplete,
  required = false,
  minLength,
  hint,
  ariaInvalid = false,
  describedBy
}) => {
  const [visible, setVisible] = useState(false);
  const hintId = hint ? `${id}-hint` : undefined;
  const ariaDescribedBy = [describedBy, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="ui-field">
      <Label htmlFor={id}>{label}</Label>
      <div className="ui-password-field">
        <Input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          required={required}
          minLength={minLength}
          aria-invalid={ariaInvalid || undefined}
          aria-describedby={ariaDescribedBy}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className="ui-password-toggle"
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
        >
          {visible
            ? <EyeOff size={18} aria-hidden="true" />
            : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      {hint && <FieldMessage id={hintId}>{hint}</FieldMessage>}
    </div>
  );
};
