import React, { useEffect } from 'react';
import { AuthSession } from '../services/authRepository';
import { AuthLayout, Button, EmptyState, LoadingState, Surface } from './ui';

export const AUTH_CALLBACK_PATH = '/auth/callback';

export const getAuthCallbackDestination = (session: AuthSession): '/onboarding' | '/' => (
  session.role === 'owner' && !session.barbershopId ? '/onboarding' : '/'
);

export const hasAuthCallbackError = (search: string, hash: string): boolean => {
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ''));
  return query.has('error') || query.has('error_code') || fragment.has('error') || fragment.has('error_code');
};

interface AuthCallbackScreenProps {
  loading: boolean;
  session: AuthSession | null;
}

export const AuthCallbackScreen: React.FC<AuthCallbackScreenProps> = ({ loading, session }) => {
  const callbackHasError = typeof window === 'undefined'
    ? false
    : hasAuthCallbackError(window.location.search, window.location.hash);

  useEffect(() => {
    if (loading) return;

    window.history.replaceState(null, '', AUTH_CALLBACK_PATH);
    if (session && !callbackHasError) {
      window.location.replace(getAuthCallbackDestination(session));
    }
  }, [callbackHasError, loading, session]);

  if (loading) {
    return (
      <AuthLayout>
        <Surface><LoadingState title="Confirmando seu e-mail" description="Aguarde enquanto validamos seu acesso." /></Surface>
      </AuthLayout>
    );
  }

  if (!session || callbackHasError) {
    return (
      <AuthLayout>
        <Surface>
          <EmptyState
            title="Não foi possível confirmar seu e-mail"
            description="O link pode ter expirado ou já ter sido utilizado. Tente entrar ou peça um novo e-mail de confirmação na tela de entrada."
            action={<Button className="mt-5" type="button" onClick={() => window.location.assign('/entrar')}>Voltar para entrar</Button>}
          />
        </Surface>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <Surface><LoadingState title="Confirmação concluída" description="Redirecionando para seu espaço de trabalho." /></Surface>
    </AuthLayout>
  );
};

// Nome de exibição estável para a pilha de componentes do monitoramento:
// em produção a minificação troca o nome da função e a tela some do alerta.
AuthCallbackScreen.displayName = 'AuthCallbackScreen';
