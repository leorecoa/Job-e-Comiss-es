import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { OwnerClientsList } from '../../components/OwnerClientsList';
import { buildClientHistory, clientHistoryKey, matchesClientSearch } from '../../utils/clientHistory';
import { ClientType, ServiceType, type Client } from '../../types';

const client = (overrides: Partial<Client>): Client => ({
  id: 'c1',
  name: 'João Pedro',
  phone: '(81) 99999-0000',
  barberName: 'Leo Barber',
  serviceType: ServiceType.CUT,
  clientType: ClientType.NEW,
  serviceValue: 50,
  extraValue: 0,
  totalValue: 50,
  commissionValue: 25,
  timestamp: Date.UTC(2026, 11, 18, 15, 0, 0),
  products: [],
  ...overrides
});

describe('histórico de clientes a partir dos registros do cliente', () => {
  it('agrega última visita, total, visitas e etiqueta mais recente', () => {
    const older = client({ id: 'old', timestamp: Date.UTC(2026, 10, 18, 15), totalValue: 40 });
    const newer = client({ id: 'new', clientType: ClientType.RETURNING, totalValue: 60 });
    const history = buildClientHistory([older, newer]);
    const summary = history.get(clientHistoryKey(newer));
    expect(summary).toMatchObject({ visits: 2, totalSpent: 100, tag: ClientType.RETURNING });
    expect(summary?.lastVisit).toBe(newer.timestamp);
  });

  it('busca sem acento por nome, telefone, serviço e barbeiro', () => {
    const record = client({});
    expect(matchesClientSearch(record, 'joao')).toBe(true);
    expect(matchesClientSearch(record, '99999')).toBe(true);
    expect(matchesClientSearch(record, 'corte leo')).toBe(true);
    expect(matchesClientSearch(record, 'maria')).toBe(false);
    expect(matchesClientSearch(record, '')).toBe(true);
  });

  it('renderiza busca, avatar, última visita e total', () => {
    const record = client({});
    const html = renderToStaticMarkup(
      <OwnerClientsList
        clients={[record]}
        allClients={[record, client({ id: 'old', timestamp: Date.UTC(2026, 10, 18, 15), totalValue: 40 })]}
        appointments={[]}
        selectedBarberFilter="TODOS"
        selectedBarberLabel="Todos os barbeiros"
        financialTimezone="America/Sao_Paulo"
        useLocalFallback={false}
        onEditClient={vi.fn()}
        onDeleteClient={vi.fn()}
      />
    );
    expect(html).toContain('Buscar cliente');
    expect(html).toContain('JP');
    expect(html).toContain('Última visita 18/12/2026');
    expect(html).toContain('2 visitas');
    expect(html).toContain('R$');
  });

  it('mantém estado vazio com acentos', () => {
    const html = renderToStaticMarkup(
      <OwnerClientsList
        clients={[]}
        appointments={[]}
        selectedBarberFilter="TODOS"
        selectedBarberLabel="Todos os barbeiros"
        financialTimezone={undefined}
        useLocalFallback
        onEditClient={vi.fn()}
        onDeleteClient={vi.fn()}
      />
    );
    expect(html).toContain('Nenhum atendimento registrado ainda.');
    expect(html).toContain('concluído na Agenda');
  });
});
