import { useSyncExternalStore } from 'react';

/**
 * Estado da carga do catálogo público (barbeiros e serviços da página
 * de agendamento), compartilhado entre quem carrega e quem exibe sem
 * atravessar a composição do app — mesmo padrão do estado financeiro.
 * Falha de carga é estado próprio, com tentar de novo: nunca aparece
 * como barbearia sem configuração.
 */

export type PublicCatalogStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface PublicCatalogState {
  status: PublicCatalogStatus;
  slug: string | null;
}

let current: PublicCatalogState = { status: 'idle', slug: null };
let retryHandler: (() => void) | null = null;
const listeners = new Set<() => void>();

export const publishPublicCatalogStatus = (
  status: PublicCatalogStatus,
  slug: string | null
): void => {
  if (current.status === status && current.slug === slug) return;
  current = { status, slug };
  listeners.forEach((listener) => listener());
};

export const registerPublicCatalogRetry = (handler: (() => void) | null): void => {
  retryHandler = handler;
};

export const retryPublicCatalog = (): void => {
  retryHandler?.();
};

export const getPublicCatalogState = (): PublicCatalogState => current;

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const usePublicCatalogState = (): PublicCatalogState => (
  useSyncExternalStore(subscribe, getPublicCatalogState, getPublicCatalogState)
);
