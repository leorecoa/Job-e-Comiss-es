import React from 'react';
import { Scissors, Store } from 'lucide-react';
import { AppRole, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../services/authRepository';

/** Opções de papel e validações da tela de acesso, fora do componente. */

export type AuthMode = 'signin' | 'signup' | 'forgot';

export const ROLE_OPTIONS: Array<{
  value: AppRole;
  title: string;
  description: string;
  icon: React.ReactNode;
}> = [
  {
    value: 'owner',
    title: 'Sou dono de barbearia',
    description: 'Vou cadastrar minha barbearia e gerenciar a equipe.',
    icon: <Store size={20} aria-hidden="true" />
  },
  {
    value: 'barber',
    title: 'Sou barbeiro convidado',
    description: 'Recebi um convite para entrar na equipe de uma barbearia.',
    icon: <Scissors size={20} aria-hidden="true" />
  }
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const validateAuthEmail = (value: string): string | undefined => {
  if (!value.trim()) return 'Informe seu e-mail.';
  if (value.trim().length > 254) return 'O e-mail pode ter no máximo 254 caracteres.';
  if (!EMAIL_PATTERN.test(value.trim())) return 'Confira o e-mail: ele parece incompleto.';
  return undefined;
};

export const validateAuthPassword = (value: string, mode: AuthMode): string | undefined => {
  if (!value) return 'Informe sua senha.';
  if (mode === 'signup' && value.length < PASSWORD_MIN_LENGTH) {
    return `A senha precisa ter no mínimo ${PASSWORD_MIN_LENGTH} caracteres.`;
  }
  if (mode === 'signup' && value.length > PASSWORD_MAX_LENGTH) {
    return `A senha pode ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`;
  }
  return undefined;
};

export const validateAuthDisplayName = (value: string): string | undefined => {
  if (!value.trim()) return 'Informe seu nome.';
  if (value.trim().length > 120) return 'O nome pode ter no máximo 120 caracteres.';
  return undefined;
};
