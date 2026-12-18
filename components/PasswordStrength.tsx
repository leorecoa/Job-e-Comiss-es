import React from 'react';
import { Check } from 'lucide-react';
import { PASSWORD_MIN_LENGTH } from '../services/authRepository';

/**
 * Medidor visual de força da senha (redesign, etapa 3).
 *
 * É só orientação visual: a única regra real continua sendo o mínimo de
 * caracteres do backend (PASSWORD_MIN_LENGTH). Nada aqui bloqueia o envio
 * além dessa regra, que o formulário já valida.
 */
export const getPasswordStrength = (password: string): { score: 0 | 1 | 2 | 3; label: string } => {
  if (!password) return { score: 0, label: 'Digite uma senha' };
  let points = 0;
  if (password.length >= PASSWORD_MIN_LENGTH) points += 1;
  if (password.length >= 10) points += 1;
  if (/[a-zà-ÿ]/.test(password) && /[A-ZÀ-Þ]/.test(password)) points += 1;
  if (/\d/.test(password) && /[^\w\s]/.test(password)) points += 1;
  if (password.length < PASSWORD_MIN_LENGTH) return { score: 1, label: 'Fraca' };
  if (points >= 3) return { score: 3, label: 'Forte' };
  if (points === 2) return { score: 2, label: 'Boa' };
  return { score: 1, label: 'Fraca' };
};

export const PasswordStrength: React.FC<{ password: string }> = ({ password }) => {
  const { score, label } = getPasswordStrength(password);
  const meetsMinimum = password.length >= PASSWORD_MIN_LENGTH;

  return (
    <div className="ui-password-strength">
      <div
        className="ui-password-strength-meter"
        role="meter"
        aria-label="Força da senha"
        aria-valuemin={0}
        aria-valuemax={3}
        aria-valuenow={score}
        aria-valuetext={label}
      >
        {[1, 2, 3].map((segment) => (
          <span
            key={segment}
            aria-hidden="true"
            className={`ui-password-strength-segment${segment <= score ? ` ui-password-strength-segment-${score}` : ''}`}
          />
        ))}
      </div>
      <p className="ui-password-strength-label">
        Força da senha: <strong>{label}</strong>
      </p>
      <ul className="ui-password-requirements">
        <li className={meetsMinimum ? 'ui-password-requirement-met' : undefined}>
          {meetsMinimum && <Check size={14} aria-hidden="true" />}
          Pelo menos {PASSWORD_MIN_LENGTH} caracteres
        </li>
      </ul>
    </div>
  );
};
