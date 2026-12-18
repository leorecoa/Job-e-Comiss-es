import type { Client } from '../types';

/**
 * Histórico agregado de clientes (redesign, etapa 5c) a partir dos
 * registros financeiros já carregados no cliente: última visita, total
 * gasto, número de visitas e etiqueta (Novidade/Da Casa do registro mais
 * recente). A chave é nome + telefone normalizados, como os dados existem
 * hoje; sem telefone, só o nome.
 */

export interface ClientHistorySummary {
  lastVisit: number;
  totalSpent: number;
  visits: number;
  tag: Client['clientType'];
}

export const normalizeClientSearch = (value: string): string => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('pt-BR')
  .trim();

export const clientHistoryKey = (client: Pick<Client, 'name' | 'phone'>): string => (
  `${normalizeClientSearch(client.name)}|${(client.phone || '').replace(/\D/g, '')}`
);

export const buildClientHistory = (clients: Client[]): Map<string, ClientHistorySummary> => {
  const history = new Map<string, ClientHistorySummary>();
  clients.forEach((client) => {
    const key = clientHistoryKey(client);
    const existing = history.get(key);
    if (!existing) {
      history.set(key, {
        lastVisit: client.timestamp,
        totalSpent: client.totalValue,
        visits: 1,
        tag: client.clientType
      });
      return;
    }
    existing.totalSpent += client.totalValue;
    existing.visits += 1;
    if (client.timestamp >= existing.lastVisit) {
      existing.lastVisit = client.timestamp;
      existing.tag = client.clientType;
    }
  });
  return history;
};

export const matchesClientSearch = (client: Client, search: string): boolean => {
  const term = normalizeClientSearch(search);
  if (!term) return true;
  const haystack = normalizeClientSearch(
    `${client.name} ${client.phone || ''} ${client.serviceType} ${client.barberName}`
  );
  return term.split(/\s+/).every((part) => haystack.includes(part));
};
