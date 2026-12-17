import React, { useState } from 'react';
import { Lock, ArrowRight, Scissors, Store } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { AppRole, PASSWORD_MIN_LENGTH } from '../services/authRepository';
import { PasswordField } from './PasswordField';
import { AuthLayout, Button, FieldMessage, Input, Label, PageHeader, Surface } from './ui';

interface AuthScreenProps {
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (email: string, password: string, displayName: string, role: AppRole) => Promise<void>;
  /** Envia o e-mail de recuperação de senha. Sem ele, o link "Esqueci minha senha" não aparece. */
  onRequestPasswordReset?: (email: string) => Promise<void>;
  loading?: boolean;
  error?: string | null;
  signupRole?: 'barber';
  embedded?: boolean;
}

type AuthMode = 'signin' | 'signup' | 'forgot';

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

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onSignIn,
  onSignUp,
  onRequestPasswordReset,
  loading = false,
  error,
  signupRole,
  embedded = false
}) => {
  const reduceMotion = useReducedMotion();
  const Layout = embedded ? React.Fragment : AuthLayout;
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<AppRole>('owner');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (mode === 'forgot') {
      if (!onRequestPasswordReset) return;
      setForgotLoading(true);
      try {
        await onRequestPasswordReset(email.trim());
      } catch {
        // Mensagem neutra de propósito: nunca revelar se o e-mail tem conta.
      } finally {
        setForgotLoading(false);
        setForgotSent(true);
      }
      return;
    }

    if (mode === 'signin') {
      await onSignIn(email.trim(), password);
      return;
    }

    await onSignUp(email.trim(), password, displayName.trim(), signupRole ?? role);
  };

  const goToMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setForgotSent(false);
  };

  return (
    <Layout>
      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: reduceMotion ? 0 : 0.22 }}
      >
        <div className="ui-auth-brand" aria-label="Job e Comissões">
          <span className="ui-auth-mark"><Lock size={22} aria-hidden="true" /></span>
          <div>
            <strong className="block font-display text-lg">Job e Comissões</strong>
            <span className="text-xs text-[var(--color-muted)]">Operação de barbearia</span>
          </div>
        </div>

        <Surface>
          {mode === 'forgot' ? (
            <PageHeader title="Recuperar senha" description="Informe seu email e enviamos um link para você criar uma nova senha." eyebrow="Acesso da equipe" />
          ) : (
            <PageHeader title="Painel interno" description="Entre para ver sua agenda e suas comissões." eyebrow="Acesso da equipe" />
          )}
          <form onSubmit={handleSubmit} className="ui-auth-form">
            {mode !== 'forgot' && (
              <div className="ui-auth-tabs" aria-label="Tipo de acesso">
                <Button variant="ghost" type="button" aria-pressed={mode === 'signin'} onClick={() => goToMode('signin')}>Entrar</Button>
                <Button variant="ghost" type="button" aria-pressed={mode === 'signup'} onClick={() => goToMode('signup')}>Criar acesso</Button>
              </div>
            )}

            {error && mode !== 'forgot' && <FieldMessage id="auth-form-error" tone="error" aria-live="assertive">{error}</FieldMessage>}

            {mode === 'signup' && (
              <div className="ui-field">
                <Label htmlFor="auth-display-name">Nome</Label>
                <Input id="auth-display-name" autoComplete="name" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              </div>
            )}

            <div className="ui-field">
              <Label htmlFor="auth-email">Email</Label>
              <Input id="auth-email" type="email" autoComplete="email" required aria-invalid={Boolean(error) && mode !== 'forgot'} aria-describedby={error && mode !== 'forgot' ? 'auth-form-error' : undefined} value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>

            {mode !== 'forgot' && (
              <PasswordField
                id="auth-password"
                label="Senha"
                value={password}
                onChange={setPassword}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                required
                minLength={PASSWORD_MIN_LENGTH}
                hint={mode === 'signup' ? `Mínimo ${PASSWORD_MIN_LENGTH} caracteres.` : undefined}
                ariaInvalid={Boolean(error)}
                describedBy={error ? 'auth-form-error' : undefined}
              />
            )}

            {mode === 'signin' && onRequestPasswordReset && (
              <div className="ui-auth-forgot">
                <button type="button" className="ui-auth-link ui-auth-link-button" onClick={() => goToMode('forgot')}>
                  Esqueci minha senha
                </button>
              </div>
            )}

            {mode === 'forgot' && forgotSent && (
              <FieldMessage tone="success" role="status">
                Se esse email tiver uma conta, enviamos um link para redefinir a senha. Confira sua caixa de entrada e também o spam.
              </FieldMessage>
            )}

            {mode === 'signup' && !signupRole && (
              <fieldset className="ui-field ui-role-fieldset">
                <legend className="ui-label">Quem é você?</legend>
                <div className="ui-role-cards">
                  {ROLE_OPTIONS.map((option) => (
                    <label key={option.value} className="ui-role-card">
                      <input
                        type="radio"
                        name="auth-role"
                        value={option.value}
                        checked={role === option.value}
                        onChange={() => setRole(option.value)}
                        className="sr-only"
                      />
                      <span className="ui-role-card-icon">{option.icon}</span>
                      <span className="ui-role-card-text">
                        <strong>{option.title}</strong>
                        <span>{option.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            <Button loading={mode === 'forgot' ? forgotLoading : loading} type="submit" className="w-full">
              {mode === 'forgot'
                ? forgotLoading ? 'Enviando...' : forgotSent ? 'Enviar novamente' : 'Enviar link de recuperação'
                : loading ? 'Aguarde...' : mode === 'signin' ? 'Entrar' : 'Criar acesso'}
              <ArrowRight size={18} aria-hidden="true" />
            </Button>

            <div className="ui-auth-footer">
              {mode === 'forgot' ? (
                <button type="button" className="ui-auth-link ui-auth-link-button" onClick={() => goToMode('signin')}>
                  Voltar para entrar
                </button>
              ) : (
                <a href="/book" className="ui-auth-link">Abrir agendamento público</a>
              )}
            </div>
          </form>
        </Surface>
      </motion.div>
    </Layout>
  );
};
