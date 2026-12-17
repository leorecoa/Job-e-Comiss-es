import React, { useEffect, useState } from 'react';
import { ArrowRight, Lock } from 'lucide-react';
import {
  PASSWORD_MIN_LENGTH,
  RESET_PASSWORD_PATH,
  signOut,
  updatePassword,
  type AuthSession
} from '../services/authRepository';
import { hasAuthCallbackError } from './AuthCallbackScreen';
import { PasswordField } from './PasswordField';
import { AuthLayout, Button, EmptyState, FieldMessage, LoadingState, PageHeader, Surface } from './ui';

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
    if (password !== confirmation) {
      setFormError('As senhas não são iguais. Confira e tente de novo.');
      return;
    }

    setSubmitting(true);
    try {
      await updatePassword(password);
      setDone(true);
    } catch {
      setFormError('Não foi possível alterar a senha agora. O link pode ter expirado: volte ao login e peça um novo link em "Esqueci minha senha".');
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
    window.location.assign('/');
  };

  if (loading) {
    return (
      <AuthLayout>
        <Surface><LoadingState title="Validando seu link" description="Aguarde enquanto confirmamos o link de recuperação." /></Surface>
      </AuthLayout>
    );
  }

  if (!session || linkHasError) {
    return (
      <AuthLayout>
        <Surface>
          <EmptyState
            title="Link inválido ou expirado"
            description={'Esse link de recuperação não vale mais. Volte ao login e peça um novo em "Esqueci minha senha".'}
            action={<Button className="mt-5" type="button" onClick={() => window.location.assign('/')}>Voltar ao login</Button>}
          />
        </Surface>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <div className="ui-auth-brand" aria-label="Job e Comissões">
        <span className="ui-auth-mark"><Lock size={22} aria-hidden="true" /></span>
        <div>
          <strong className="block font-display text-lg">Job e Comissões</strong>
          <span className="text-xs text-[var(--color-muted)]">Operação de barbearia</span>
        </div>
      </div>

      <Surface>
        <PageHeader title="Criar nova senha" description="Escolha uma nova senha para voltar a entrar no painel." eyebrow="Recuperação de senha" />
        {done ? (
          <div className="ui-auth-form">
            <FieldMessage tone="success" role="status">
              Senha alterada. Agora entre com a nova senha.
            </FieldMessage>
            <Button type="button" className="w-full" onClick={() => void goToLogin()}>
              Ir para o login
              <ArrowRight size={18} aria-hidden="true" />
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="ui-auth-form">
            {formError && <FieldMessage id="reset-password-error" tone="error" aria-live="assertive">{formError}</FieldMessage>}

            <PasswordField
              id="reset-password"
              label="Nova senha"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              required
              minLength={PASSWORD_MIN_LENGTH}
              hint={`Mínimo ${PASSWORD_MIN_LENGTH} caracteres.`}
              ariaInvalid={Boolean(formError)}
              describedBy={formError ? 'reset-password-error' : undefined}
            />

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

            <Button loading={submitting} type="submit" className="w-full">
              {submitting ? 'Salvando...' : 'Salvar nova senha'}
              <ArrowRight size={18} aria-hidden="true" />
            </Button>
          </form>
        )}
      </Surface>
    </AuthLayout>
  );
};
