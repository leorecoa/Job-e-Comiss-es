import { useSyncExternalStore } from 'react';
import { shouldUseLocalFallback } from '../lib/supabase';

/**
 * Estado de carga dos dados financeiros compartilhado entre quem carrega
 * (agenda/financeiro e vales) e quem exibe (relatórios, fechamento,
 * exportações). Carregando ou erro nunca são exibidos como zero: as
 * telas de relatório leem este estado para bloquear fechar/exportar e
 * avisar, sem depender de prop nova atravessando a composição do app.
 */

export type FinancialClientsStatus = 'loading' | 'ready' | 'error';
export type FinancialValesStatus = 'local' | 'loading' | 'remote' | 'unavailable';

export interface FinancialDataStatus {
  clients: FinancialClientsStatus;
  vales: FinancialValesStatus;
}

let current: FinancialDataStatus = {
  clients: shouldUseLocalFallback ? 'ready' : 'loading',
  vales: shouldUseLocalFallback ? 'local' : 'loading'
};

const listeners = new Set<() => void>();

const publish = (next: FinancialDataStatus): void => {
  if (next.clients === current.clients && next.vales === current.vales) return;
  current = next;
  listeners.forEach((listener) => listener());
};

export const publishFinancialClientsStatus = (clients: FinancialClientsStatus): void => {
  publish({ ...current, clients });
};

export const publishFinancialValesStatus = (vales: FinancialValesStatus): void => {
  publish({ ...current, vales });
};

export const getFinancialDataStatus = (): FinancialDataStatus => current;

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useFinancialDataStatus = (): FinancialDataStatus => (
  useSyncExternalStore(subscribe, getFinancialDataStatus, getFinancialDataStatus)
);

/** Relatórios só fecham/exportam com clientes prontos e vales resolvidos. */
export const financialDataReadyForReport = (status: FinancialDataStatus): boolean => (
  status.clients === 'ready' && status.vales !== 'loading'
);
