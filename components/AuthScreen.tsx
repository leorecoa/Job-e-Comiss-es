import React, { useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Lock, Scissors, Store } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { AppRole, PASSWORD_MIN_LENGTH } from '../services/authRepository';
import { AuthProgress, AuthShell } from './AuthShell';
import { PasswordStrength } from './PasswordStrength';
import { PasswordField } from './PasswordField';
import { Button, FieldMessage, Input, Label, PageHeader, Surface } from './ui';

interface AuthScreenProps {
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (email: string, password: string, displayName: string, role: AppRole) => Promise<void>;
  /** Envia o e-mail de recuperação de senha. Sem ele, o link "Esqueci minha senha" não aparece. */
  onRequestPasswordReset?: (email: string) => Promise<void>;
  loading?: boolean;
  error?: string | null;
  signupRole?: 'barber';
  embedded?: boolean;
  initialMode?: 'signin' | 'signup';
  /** Destino da setinha "Voltar" no cadastro vindo da página pública. */
  signupBackHref?: string;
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

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const validateEmail = (value: string): string | undefined => {
  if (!value.trim()) return 'Informe seu email.';
  if (!EMAIL_PATTERN.test(value.trim())) return 'Confira o email: ele parece incompleto.';
  return undefined;
};

const validatePassword = (value: string, mode: AuthMode): string | undefined => {
  if (!value) return 'Informe sua senha.';
  if (mode === 'signup' && value.length < PASSWORD_MIN_LENGTH) {
    return `A senha precisa ter no mínimo ${PASSWORD_MIN_LENGTH} caracteres.`;
  }
  return undefined;
};

/**
 * Mensagem de credencial recusada vinda da sessão (useAuthSession).
 * Na tela ela vira a faixa inline do redesign, sem revelar se o email
 * existe; mensagens mais específicas (rede, sessão expirada) passam como são.
 */
const CREDENTIAL_ERROR_MESSAGE = 'Email ou senha inválidos.';

/**
 * Cadastro criado aguardando confirmação de email: a sessão avisa por esta
 * mensagem (useAuthSession). Na tela ela vira confirmação com o próximo
 * passo, não faixa de erro.
 */
const SIGNUP_CONFIRMATION_MESSAGE = 'Cadastro criado. Confirme seu email antes de entrar.';
const CREDENTIAL_ERROR_DISPLAY = 'Email ou senha incorretos. Confira e tente de novo.';

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onSignIn,
  onSignUp,
  onRequestPasswordReset,
  loading = false,
  error,
  signupRole,
  embedded = false,
  initialMode = 'signin',
  signupBackHref
}) => {
  const reduceMotion = useReducedMotion();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<AppRole>('owner');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  const [passwordError, setPasswordError] = useState<string | undefined>(undefined);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [confirmationDismissed, setConfirmationDismissed] = useState(false);

  const busy = mode === 'forgot' ? forgotLoading : loading;
  const signupConfirmation = mode === 'signup' && error === SIGNUP_CONFIRMATION_MESSAGE;
  const displayError = confirmationDismissed || signupConfirmation
    ? undefined
    : mode === 'signin' && error === CREDENTIAL_ERROR_MESSAGE
      ? CREDENTIAL_ERROR_DISPLAY
      : error;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    const nextEmailError = validateEmail(email);
    const nextPasswordError = mode === 'forgot' ? undefined : validatePassword(password, mode);
    const nextNameError = mode === 'signup' && !displayName.trim() ? 'Informe seu nome.' : undefined;
    setEmailError(nextEmailError);
    setPasswordError(nextPasswordError);
    setNameError(nextNameError);
    if (nextEmailError || nextPasswordError || nextNameError) return;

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
    setEmailError(undefined);
    setPasswordError(undefined);
    setNameError(undefined);
  };

  const header = embedded ? (
    mode === 'forgot' ? (
      <PageHeader title="Recuperar senha" description="Informe seu email e enviamos um link para você criar uma nova senha." eyebrow="Acesso da equipe" />
    ) : (
      <PageHeader title="Painel interno" description="Entre para ver sua agenda e suas comissões." eyebrow="Acesso da equipe" />
    )
  ) : mode === 'forgot' ? (
    <PageHeader title="Recuperar senha" description="Informe seu email e enviamos um link para você criar uma nova senha. Sem código: é só abrir o link." />
  ) : mode === 'signup' ? (
    <PageHeader title="Criar acesso" description="Crie seu acesso e ganhe 14 dias grátis no plano Essencial ao criar a barbearia, sem cartão." />
  ) : (
    <PageHeader title="Entrar no painel" description="Entre para ver sua agenda e suas comissões." />
  );

  const form = (
    <Surface>
      {!embedded && mode !== 'signin' && (
        <div className="ui-auth-back-row">
          <button
            type="button"
            className="ui-auth-link ui-auth-link-button ui-auth-back"
            onClick={() => {
              if (mode === 'signup' && signupBackHref) {
                window.location.assign(signupBackHref);
                return;
              }
              if (signupConfirmation) setConfirmationDismissed(true);
              goToMode('signin');
            }}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Voltar
          </button>
        </div>
      )}
      {header}
      {!embedded && mode === 'forgot' && (
        <div className="ui-auth-progress-row">
          <AuthProgress current={forgotSent ? 2 : 1} />
        </div>
      )}
      {signupConfirmation ? (
        <div className="ui-auth-form">
          <div className="ui-auth-alert ui-auth-alert-success" role="status">
            <CheckCircle2 size={18} aria-hidden="true" />
            <span>
              <strong>Cadastro criado.</strong> Enviamos um link de confirmação para{' '}
              <strong>{email.trim()}</strong>. Confirme seu email e depois entre com seu
              email e senha para continuar.
            </span>
          </div>
          <Button
            type="button"
            size="lg"
            className="w-full"
            onClick={() => {
              setConfirmationDismissed(true);
              goToMode('signin');
            }}
          >
            Ir para o login
            <ArrowRight size={18} aria-hidden="true" />
          </Button>
        </div>
      ) : (
      <form onSubmit={handleSubmit} className="ui-auth-form" noValidate aria-busy={busy || undefined}>
        {embedded && mode !== 'forgot' && (
          <div className="ui-auth-tabs" aria-label="Tipo de acesso">
            <Button variant="ghost" type="button" aria-pressed={mode === 'signin'} onClick={() => goToMode('signin')}>Entrar</Button>
            <Button variant="ghost" type="button" aria-pressed={mode === 'signup'} onClick={() => goToMode('signup')}>Criar acesso</Button>
          </div>
        )}

        {displayError && mode !== 'forgot' && (
          <div id="auth-form-error" className="ui-auth-alert ui-auth-alert-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{displayError}</span>
          </div>
        )}

        {mode === 'signup' && (
          <div className="ui-field">
            <Label htmlFor="auth-display-name">Nome</Label>
            <Input
              id="auth-display-name"
              autoComplete="name"
              required
              aria-invalid={Boolean(nameError) || undefined}
              aria-describedby={nameError ? 'auth-display-name-error' : undefined}
              value={displayName}
              onBlur={() => setNameError(displayName.trim() ? undefined : 'Informe seu nome.')}
              onChange={(e) => { setDisplayName(e.target.value); if (nameError) setNameError(undefined); }}
            />
            {nameError && <FieldMessage id="auth-display-name-error" tone="error">{nameError}</FieldMessage>}
          </div>
        )}

        <div className="ui-field">
          <Label htmlFor="auth-email">Email</Label>
          <Input
            id="auth-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            aria-invalid={Boolean(emailError) || (Boolean(displayError) && mode !== 'forgot') || undefined}
            aria-describedby={[
              emailError ? 'auth-email-error' : undefined,
              displayError && mode !== 'forgot' ? 'auth-form-error' : undefined
            ].filter(Boolean).join(' ') || undefined}
            value={email}
            onBlur={() => setEmailError(validateEmail(email))}
            onChange={(e) => { setEmail(e.target.value); if (emailError) setEmailError(undefined); }}
          />
          {emailError && <FieldMessage id="auth-email-error" tone="error">{emailError}</FieldMessage>}
        </div>

        {mode !== 'forgot' && (
          <PasswordField
            id="auth-password"
            label="Senha"
            value={password}
            onChange={(value) => { setPassword(value); if (passwordError) setPasswordError(undefined); }}
            onBlur={() => setPasswordError(validatePassword(password, mode))}
            error={passwordError}
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            required
            minLength={mode === 'signup' ? PASSWORD_MIN_LENGTH : undefined}
            ariaInvalid={Boolean(displayError)}
            describedBy={displayError ? 'auth-form-error' : undefined}
            labelAction={mode === 'signin' && onRequestPasswordReset ? (
              <button type="button" className="ui-auth-link ui-auth-link-button ui-auth-forgot-link" onClick={() => goToMode('forgot')}>
                Esqueci minha senha
              </button>
            ) : undefined}
          />
        )}

        {mode === 'signup' && <PasswordStrength password={password} />}

        {mode === 'forgot' && forgotSent && (
          <div className="ui-auth-alert ui-auth-alert-success" role="status">
            <CheckCircle2 size={18} aria-hidden="true" />
            <span>
              Se esse email tiver uma conta, enviamos um link para redefinir a senha.
              Confira sua caixa de entrada e também o spam. Ao abrir o link, você cria
              a nova senha aqui mesmo.
            </span>
          </div>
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

        {/* Sem "Manter conectado": a sessão já é persistida sempre
            (persistSession em lib/supabase.ts) e o login não tem suporte
            a alternar isso por acesso; um interruptor aqui seria falso. */}
        <Button loading={busy} type="submit" size="lg" className="w-full">
          {mode === 'forgot'
            ? forgotLoading ? 'Enviando…' : forgotSent ? 'Enviar novamente' : 'Enviar link de recuperação'
            : loading
              ? mode === 'signin' ? 'Entrando…' : 'Criando acesso…'
              : mode === 'signin' ? 'Entrar' : 'Criar acesso'}
          {!busy && <ArrowRight size={18} aria-hidden="true" />}
        </Button>

        {!embedded && mode === 'signin' && (
          <>
            <p className="ui-auth-switch">
              Primeira vez?{' '}
              <button type="button" className="ui-auth-link ui-auth-link-button" onClick={() => goToMode('signup')}>
                Criar acesso
              </button>
            </p>
          </>
        )}

        {!embedded && mode === 'signup' && (
          <p className="ui-auth-switch">
            Já tem acesso?{' '}
            <button type="button" className="ui-auth-link ui-auth-link-button" onClick={() => goToMode('signin')}>
              Entrar
            </button>
          </p>
        )}

        {mode === 'forgot' && forgotSent && (
          <Button type="button" variant="secondary" size="lg" className="w-full" onClick={() => goToMode('signin')}>
            Ir para o login
          </Button>
        )}

        {mode === 'forgot' && !forgotSent && (
          <div className="ui-auth-footer">
            <button type="button" className="ui-auth-link ui-auth-link-button" onClick={() => goToMode('signin')}>
              Voltar para entrar
            </button>
          </div>
        )}

      </form>
      )}
    </Surface>
  );

  const content = (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: reduceMotion ? 0 : 0.22 }}
    >
      {embedded && (
        <div className="ui-auth-brand" aria-label="Job & Comissões">
          <span className="ui-auth-mark"><Lock size={22} aria-hidden="true" /></span>
          <div>
            <strong className="block font-display text-lg">Job & Comissões</strong>
            <span className="text-xs text-[var(--color-muted)]">Operação de barbearia</span>
          </div>
        </div>
      )}
      {form}
    </motion.div>
  );

  if (embedded) return content;
  return <AuthShell>{content}</AuthShell>;
};

