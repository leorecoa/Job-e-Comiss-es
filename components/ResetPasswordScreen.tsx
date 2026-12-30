import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2 } from 'lucide-react';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  RESET_PASSWORD_PATH,
  signOut,
  updatePassword,
  type AuthSession
} from '../services/authRepository';
import { hasAuthCallbackError } from './AuthCallbackScreen';
import { getAuthErrorMessage } from '../utils/authErrorMessages';
import { AuthProgress, AuthShell } from './AuthShell';
import { PasswordField } from './PasswordField';
import { PasswordStrength } from './PasswordStrength';
import { Button, EmptyState, LoadingState, PageHeader, Surface } from './ui';

export { RESET_PASSWORD_PATH };

interface ResetPasswordScreenProps {
  loading: boolean;
  session: AuthSession | null;
}

/**
 * Tela aberta pelo link de recuperação enviado por e-mail
 * (resetPasswordForEmail com redirect para RESET_PASSWORD_PATH).
 * O Supabase cria a sessão a partir do link (fluxo implicit, como no
 * /auth/callback); aqui a pessoa só define a nova senha.
 */
export const ResetPasswordScreen: React.FC<ResetPasswordScreenProps> = ({ loading, session }) => {
  const linkHasError = typeof window === 'undefined'
    ? false
    : hasAuthCallbackError(window.location.search ?? '', window.location.hash ?? '');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (loading) return;
    // Remove os tokens do link da barra de endereço depois de lidos.
    window.history.replaceState(null, '', RESET_PASSWORD_PATH);
  }, [loading]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (password.length < PASSWORD_MIN_LENGTH) {
      setFormError(`A nova senha precisa ter no mínimo ${PASSWORD_MIN_LENGTH} caracteres.`);
      return;
    }
    if (password.length > PASSWORD_MAX_LENGTH) {
      setFormError(`A nova senha pode ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`);
      return;
    }
    if (password !== confirmation) {
      setFormError('As senhas não são iguais. Confira e tente de novo.');
      return;
    }

    setSubmitting(true);
    try {
      await updatePassword(password);
      setDone(true);
    } catch (error) {
      setFormError(getAuthErrorMessage(
        error,
        'Não foi possível alterar a senha agora. O link pode ter expirado: volte para entrar e peça um novo link em "Esqueci minha senha".'
      ));
    } finally {
      setSubmitting(false);
    }
  };

  const goToLogin = async () => {
    try {
      await signOut();
    } catch {
      // Mesmo se a saída falhar, volta para a tela de login.
    }
    window.location.assign('/entrar');
  };

  if (loading) {
    return (
      <AuthShell>
        <Surface><LoadingState title="Validando seu link" description="Aguarde enquanto confirmamos o link de recuperação." /></Surface>
      </AuthShell>
    );
  }

  if (!session || linkHasError) {
    return (
      <AuthShell>
        <Surface>
          <EmptyState
            title="Link inválido ou expirado"
            description={'Esse link de recuperação não vale mais. Volte para entrar e peça um novo em "Esqueci minha senha".'}
            action={<Button className="mt-5" type="button" onClick={() => window.location.assign('/entrar')}>Voltar para entrar</Button>}
          />
        </Surface>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <Surface>
        <div className="ui-auth-back-row">
          <button type="button" className="ui-auth-link ui-auth-link-button ui-auth-back" onClick={() => void goToLogin()}>
            <ArrowLeft size={16} aria-hidden="true" />
            Voltar
          </button>
        </div>
        <PageHeader title="Criar nova senha" description="Escolha uma nova senha para voltar a entrar no painel." />
        <div className="ui-auth-progress-row">
          <AuthProgress current={3} />
        </div>
        {done ? (
          <div className="ui-auth-form">
            <div className="ui-auth-alert ui-auth-alert-success" role="status">
              <CheckCircle2 size={18} aria-hidden="true" />
              <span><strong>Senha alterada.</strong> Agora entre com a nova senha.</span>
            </div>
            <Button type="button" size="lg" className="w-full" onClick={() => void goToLogin()}>
              Ir para entrar
              <ArrowRight size={18} aria-hidden="true" />
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="ui-auth-form" noValidate aria-busy={submitting || undefined}>
            {formError && (
              <div id="reset-password-error" className="ui-auth-alert ui-auth-alert-error" role="alert">
                <AlertCircle size={18} aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <PasswordField
              id="reset-password"
              label="Nova senha"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              required
              minLength={PASSWORD_MIN_LENGTH}
              ariaInvalid={Boolean(formError)}
              describedBy={formError ? 'reset-password-error' : undefined}
            />

            <PasswordStrength password={password} />

            <PasswordField
              id="reset-password-confirmation"
              label="Repita a nova senha"
              value={confirmation}
              onChange={setConfirmation}
              autoComplete="new-password"
              required
              minLength={PASSWORD_MIN_LENGTH}
              ariaInvalid={Boolean(formError)}
              describedBy={formError ? 'reset-password-error' : undefined}
            />

            <Button loading={submitting} type="submit" size="lg" className="w-full">
              {submitting ? 'Salvando…' : 'Salvar nova senha'}
              {!submitting && <ArrowRight size={18} aria-hidden="true" />}
            </Button>
          </form>
        )}
      </Surface>
    </AuthShell>
  );
};

// Nome de exibição estável para a pilha de componentes do monitoramento:
// em produção a minificação troca o nome da função e a tela some do alerta.
ResetPasswordScreen.displayName = 'ResetPasswordScreen';
