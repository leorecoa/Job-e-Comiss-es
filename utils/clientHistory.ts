import { ClientType, type Client } from '../types';
import { getBrazilianLocalDigits } from './brazilianPhone';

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
  `${normalizeClientSearch(client.name)}|${getBrazilianLocalDigits(client.phone || '')}`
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
        tag: ClientType.NEW
      });
      return;
    }
    existing.totalSpent += client.totalValue;
    existing.visits += 1;
    if (client.timestamp >= existing.lastVisit) {
      existing.lastVisit = client.timestamp;
    }
    // Etiqueta pela visita real: primeira visita é Novidade; da segunda
    // em diante, Da Casa, sem depender do tipo gravado no registro.
    existing.tag = existing.visits <= 1 ? ClientType.NEW : ClientType.RETURNING;
  });
  return history;
};

export const matchesClientSearch = (client: Client, search: string): boolean => {
  const term = normalizeClientSearch(search);
  if (!term) return true;
  const haystack = normalizeClientSearch(
    `${client.name} ${client.phone || ''} ${client.serviceType} ${client.barberName}`
  );
  const phoneDigits = getBrazilianLocalDigits(client.phone || '');
  return term.split(/\s+/).every((part) => {
    if (haystack.includes(part)) return true;
    // Busca por dígitos do telefone, com ou sem máscara/código do país.
    const partDigits = part.replace(/\D/g, '');
    return partDigits.length >= 3 && phoneDigits.includes(getBrazilianLocalDigits(partDigits));
  });
};
