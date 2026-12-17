import { useEffect, useState } from 'react';
import type { AppSettings, Client, UserProfile, Vale } from '../types';
import { shouldUseLocalFallback } from '../lib/supabase';
import {
  getInitialAppSettings,
  getInitialClients,
  getInitialUserProfile,
  getInitialVales
} from '../utils/appBootstrap';

/**
 * Estado principal de dados do App: perfil do usuário, clientes, vales e
 * configurações, com a carga inicial e a persistência local (modo local)
 * nas chaves barbearia_profile/barbearia_clients/barbearia_vales/
 * barbearia_settings.
 * Extraído do App.tsx sem mudança de comportamento (etapa 12 da quebra
 * gradual): mesmos loaders iniciais, mesmas chaves e mesmos efeitos.
 * Fica em hook separado dos derivados/handlers financeiros
 * (hooks/useClientsValesFinancial.ts) porque autenticação, catálogo,
 * setup e agenda consomem estes estados/setters, enquanto os handlers
 * financeiros dependem da agenda e do nome da loja — separar evita
 * dependência circular com o App. Os efeitos de persistência passam a
 * ser registrados no ponto da chamada do hook (logo após a splash,
 * antes dos demais hooks): na montagem gravam os valores iniciais
 * carregados das mesmas chaves (sem efeito fora do modo local) e
 * qualquer alteração posterior de estado os redispara, então o valor
 * final persistido é o mesmo de antes.
 */
export const useAppDataState = () => {
  // -- Auth & Profile State --
  const [userProfile, setUserProfile] = useState<UserProfile | null>(() => (
    getInitialUserProfile(localStorage, shouldUseLocalFallback)
  ));

  // -- Data State --
  const [clients, setClients] = useState<Client[]>(() => (
    getInitialClients(localStorage, shouldUseLocalFallback)
  ));

  const [vales, setVales] = useState<Vale[]>(() => (
    getInitialVales(localStorage, shouldUseLocalFallback)
  ));

  const [settings, setSettings] = useState<AppSettings>(() => (
    getInitialAppSettings(localStorage, shouldUseLocalFallback)
  ));

  useEffect(() => {
    if (shouldUseLocalFallback) {
      localStorage.setItem('barbearia_profile', JSON.stringify(userProfile));
    }
  }, [userProfile]);

  useEffect(() => {
    if (shouldUseLocalFallback) {
      localStorage.setItem('barbearia_clients', JSON.stringify(clients));
    }
  }, [clients]);

  useEffect(() => {
    if (shouldUseLocalFallback) {
      localStorage.setItem('barbearia_vales', JSON.stringify(vales));
    }
  }, [vales]);

  useEffect(() => {
    if (shouldUseLocalFallback) {
      localStorage.setItem('barbearia_settings', JSON.stringify(settings));
    }
  }, [settings]);

  return {
    userProfile,
    setUserProfile,
    clients,
    setClients,
    vales,
    setVales,
    settings,
    setSettings
  };
};
