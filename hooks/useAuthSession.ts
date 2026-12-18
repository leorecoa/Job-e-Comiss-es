import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { AppSettings, UserProfile } from '../types';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  AppRole,
  AuthSession,
  getCurrentAuthSession,
  requestPasswordReset,
  signInWithPassword,
  signOut as signOutAuth,
  signUpWithPassword
} from '../services/authRepository';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';

interface UseAuthSessionParams {
  initialAuthSession?: AuthSession;
  setUserProfile: Dispatch<SetStateAction<UserProfile | null>>;
  setSettings: Dispatch<SetStateAction<AppSettings>>;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * Autenticação do painel: estado da sessão, carregamento inicial,
 * login local, entrada/cadastro via Supabase e saída.
 * Extraído do App.tsx sem mudança de comportamento (etapa 8 da quebra
 * gradual): mesmas mensagens, mesma lógica e mesmos efeitos; o App
 * apenas injeta os setters de perfil/configurações e o addToast.
 */
export const useAuthSession = ({
  initialAuthSession,
  setUserProfile,
  setSettings,
  addToast
}: UseAuthSessionParams) => {
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [isAuthLoading, setAuthLoading] = useState(isSupabaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const loadAuthSession = async () => {
      if (!isSupabaseConfigured) {
        setAuthLoading(false);
        return;
      }

      setAuthLoading(true);
      try {
        const session = initialAuthSession ?? await getCurrentAuthSession();
        if (!active) return;
        setAuthSession(session);
        if (session) {
          setUserProfile(prev => ({
            ownerName: session.displayName,
            shopName: prev?.shopName || '',
            email: session.email,
            startDate: prev?.startDate || Date.now(),
            isPro: true,
            planType: 'trial'
          }));
        }
      } catch (error) {
        if (!active) return;
        logOperationalError('auth:load-session', error);
        setAuthError(getOperationalErrorMessage(
          error,
          'Não foi possível validar sua sessão. Entre novamente.',
          {
            authExpiredMessage: 'Sua sessão pode ter expirado. Entre novamente.',
            networkMessage: 'Não foi possível conectar ao Supabase para validar sua sessão.'
          }
        ));
      } finally {
        if (active) setAuthLoading(false);
      }
    };

    loadAuthSession();
    return () => {
      active = false;
    };
  }, []);

  const handleLogin = (profile: UserProfile) => {
    setUserProfile(prev => ({
      ...prev,
      ...profile
    }));
    setSettings(prev => ({ ...prev, shopName: profile.shopName }));
    addToast(`Bem-vindo, ${profile.ownerName}!`, 'success');
  };

  const handleAuthProfile = (session: AuthSession) => {
    setAuthSession(session);
    setUserProfile(prev => ({
      ownerName: session.displayName,
      shopName: prev?.shopName || '',
      email: session.email,
      startDate: prev?.startDate || Date.now(), // Preserve existing startDate if available
      isPro: true,
      planType: 'trial',
      barberId: session.barberId, // Propagate barberId from AuthSession to UserProfile
    }));
  };

  const handleAuthSignIn = async (email: string, password: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const session = await signInWithPassword(email, password);
      handleAuthProfile(session);
      addToast(`Bem-vindo, ${session.displayName}!`, 'success');
    } catch (error) {
      logOperationalError('auth:sign-in', error);
      setAuthError(getOperationalErrorMessage(
        error,
        'Email ou senha inválidos.',
        {
          authExpiredMessage: 'Sua sessão pode ter expirado. Entre novamente.',
          networkMessage: 'Não foi possível conectar ao Supabase para entrar.'
        }
      ));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAuthSignUp = async (email: string, password: string, displayName: string, role: AppRole) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const session = await signUpWithPassword(email, password, displayName, role);
      if (session) {
        handleAuthProfile(session); // This will update userProfile and settings
        addToast(`Bem-vindo, ${session.displayName}!`, 'success');
      } else {
        setAuthError('Cadastro criado. Confirme seu email antes de entrar.');
      }
    } catch (error) {
      logOperationalError('auth:sign-up', error);
      setAuthError(getOperationalErrorMessage(
        error,
        'Não foi possível criar o acesso. Revise os dados e tente novamente.',
        { networkMessage: 'Não foi possível conectar ao Supabase para criar o acesso.' }
      ));
    } finally {
      setAuthLoading(false);
    }
  };

  /**
   * Pede o e-mail de recuperação sem mexer no estado de carregamento da
   * sessão e sem revelar se o e-mail tem conta: a tela mostra sempre a
   * mesma mensagem neutra, mesmo se o envio falhar.
   */
  const handleRequestPasswordReset = async (email: string) => {
    try {
      await requestPasswordReset(email);
    } catch (error) {
      logOperationalError('auth:password-reset-request', error);
    }
  };

  const handleLogout = async (confirmLogout = true) => {
    if (confirmLogout && !window.confirm('Deseja sair?')) return;

    if (isSupabaseConfigured) {
      try {
        await signOutAuth();
      } catch (error) {
        logOperationalError('auth:sign-out', error);
        throw error;
      }
    }

    setAuthSession(null);
    setUserProfile(null);
  };

  return {
    authSession,
    setAuthSession,
    isAuthLoading,
    authError,
    handleLogin,
    handleAuthProfile,
    handleAuthSignIn,
    handleAuthSignUp,
    handleRequestPasswordReset,
    handleLogout
  };
};
