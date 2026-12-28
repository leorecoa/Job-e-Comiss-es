import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { AppSettings, UserProfile } from '../types';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  AppRole,
  AuthSession,
  getCurrentAuthSession,
  onAuthStateChange,
  requestPasswordReset,
  signInWithPassword,
  signOut as signOutAuth,
  signUpWithPassword
} from '../services/authRepository';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import { getAuthErrorMessage } from '../utils/authErrorMessages';
import { cleanAuthParamsFromAddressBar } from '../utils/authUrlCleanup';

interface UseAuthSessionParams {
  initialAuthSession?: AuthSession;
  setUserProfile: Dispatch<SetStateAction<UserProfile | null>>;
  setSettings: Dispatch<SetStateAction<AppSettings>>;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * Autenticação do painel: estado da sessão, carregamento inicial,
 * entrada local, entrada/cadastro com e-mail e senha e saída.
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
  const authSessionRef = useRef<AuthSession | null>(null);
  authSessionRef.current = authSession;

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
            networkMessage: 'Não foi possível conectar. Verifique sua internet e tente novamente.'
          }
        ));
      } finally {
        // Tokens do link de confirmação/recuperação saem da barra de
        // endereço depois de lidos, mesmo se a validação falhar.
        cleanAuthParamsFromAddressBar();
        if (active) setAuthLoading(false);
      }
    };

    loadAuthSession();
    return () => {
      active = false;
    };
  }, []);

  // Mudanças de sessão fora desta tela: saída em outra aba limpa o
  // painel na hora; entrada de outra conta recarrega o perfil. A
  // renovação automática do token não mexe no estado (a tela de
  // configuração inicial depende da sessão local como está).
  useEffect(() => {
    if (!isSupabaseConfigured) return undefined;
    let active = true;
    const unsubscribe = onAuthStateChange((event) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        setAuthSession(null);
        setUserProfile(null);
        return;
      }
      if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
        void getCurrentAuthSession()
          .then((session) => {
            if (!active || !session) return;
            const current = authSessionRef.current;
            if (current && current.userId === session.userId
              && current.role === session.role
              && current.barbershopId === session.barbershopId) return;
            handleAuthProfile(session);
          })
          .catch((error) => {
            if (!active) return;
            logOperationalError('auth:state-change', error);
            setAuthSession(null);
            setUserProfile(null);
            setAuthError(getAuthErrorMessage(error, 'Sua sessão expirou. Entre novamente.'));
          });
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
    // handleAuthProfile só usa setters estáveis do App.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      setAuthError(getAuthErrorMessage(error, 'E-mail ou senha incorretos. Confira e tente de novo.'));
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
        setAuthError('Cadastro criado. Confirme seu e-mail antes de entrar.');
      }
    } catch (error) {
      logOperationalError('auth:sign-up', error);
      setAuthError(getAuthErrorMessage(
        error,
        'Não foi possível criar o acesso. Revise os dados e tente novamente.'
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
