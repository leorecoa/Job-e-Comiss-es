import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DailySchedule } from '../../components/DailySchedule';
import { OwnerClientsList } from '../../components/OwnerClientsList';
import { ClientType, ServiceType, type Appointment, type Client } from '../../types';
import { canFinishAppointment, isFutureAppointment } from '../../utils/appointmentStatus';
import { buildWhatsAppLink } from '../../utils/appointmentWhatsApp';
import {
  findDuplicateCatalogName,
  parseCatalogCommission,
  parseCatalogDuration,
  parseCatalogPrice
} from '../../utils/catalogValidation';
import { buildClientHistory, clientHistoryKey, matchesClientSearch } from '../../utils/clientHistory';
import { getPublicBookingPhoneError } from '../../utils/publicBookingFlow';

const appointment = (overrides: Partial<Appointment> = {}): Appointment => ({
  id: 'appointment-1',
  barbershopId: 'shop-1',
  barberId: 'barber-1',
  barberName: 'Leo',
  clientName: 'Cliente',
  clientPhone: '81999991234',
  serviceId: 'service-1',
  serviceType: 'Corte',
  serviceValue: 50,
  startAt: '2027-01-10T12:00:00.000Z',
  endAt: '2027-01-10T12:30:00.000Z',
  status: 'scheduled',
  createdAt: '2026-12-27T12:00:00.000Z',
  updatedAt: '2026-12-27T12:00:00.000Z',
  ...overrides
});

const client = (overrides: Partial<Client> = {}): Client => ({
  id: 'client-1',
  name: 'Maria Silva',
  phone: '+55 (81) 99999-1234',
  barberName: 'Leo',
  serviceType: ServiceType.CUT,
  clientType: ClientType.RETURNING,
  serviceValue: 50,
  extraValue: 0,
  totalValue: 50,
  commissionValue: 25,
  timestamp: Date.parse('2026-12-20T12:00:00.000Z'),
  products: [],
  ...overrides
});

describe('agenda: concluir e falta só a partir do horário', () => {
  it('bloqueia atendimento futuro e libera no início', () => {
    const future = appointment();
    expect(isFutureAppointment(future, new Date('2027-01-10T11:59:00.000Z'))).toBe(true);
    expect(canFinishAppointment(future, new Date('2027-01-10T11:59:00.000Z'))).toBe(false);
    expect(canFinishAppointment(future, new Date('2027-01-10T12:00:00.000Z'))).toBe(true);
  });

  it('desabilita Concluir e Não veio no futuro e oferece Reativar no cancelado', () => {
    const futureStart = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
    const html = renderToStaticMarkup(
      <DailySchedule
        appointments={[
          appointment({ startAt: futureStart, endAt: futureStart }),
          appointment({ id: 'appointment-2', status: 'cancelled', clientName: 'Cancelado' })
        ]}
        selectedDate="2027-01-10"
        selectedBarber="barber-1"
        barberOptions={[{ id: 'barber-1', name: 'Leo' }]}
        onDateChange={vi.fn()}
        onBarberChange={vi.fn()}
        onNew={vi.fn()}
        onEdit={vi.fn()}
        onStatusChange={vi.fn()}
        onCancel={vi.fn()}
        remoteOwner
        operationalTimezone="America/Sao_Paulo"
      />
    );
    expect(html).toContain('Concluir e falta liberam a partir do horário agendado.');
    expect(html).toContain('Reativar');
    expect(html).toContain('disabled=""');
  });

  it('WhatsApp usa o fuso operacional da barbearia', () => {
    const link = buildWhatsAppLink(appointment(), 'America/Sao_Paulo');
    expect(decodeURIComponent(link || '')).toContain('10/01/2027 às 09:00');
  });
});

describe('catálogo: validação de preço, duração e comissão', () => {
  it('aceita vírgula brasileira e rejeita vazio ou negativo sem virar zero', () => {
    expect(parseCatalogPrice('35,00')).toEqual({ ok: true, value: 35 });
    expect(parseCatalogPrice('1.234,56')).toEqual({ ok: true, value: 1234.56 });
    expect(parseCatalogPrice('').ok).toBe(false);
    expect(parseCatalogPrice('-10').ok).toBe(false);
    expect(parseCatalogPrice('abc').ok).toBe(false);
  });

  it('duração inteira entre 5 e 480', () => {
    expect(parseCatalogDuration('30')).toEqual({ ok: true, value: 30 });
    expect(parseCatalogDuration('4').ok).toBe(false);
    expect(parseCatalogDuration('481').ok).toBe(false);
    expect(parseCatalogDuration('30,5').ok).toBe(false);
  });

  it('comissão vazia preserva ausência, não zero', () => {
    expect(parseCatalogCommission('')).toEqual({ ok: true, value: null });
    expect(parseCatalogCommission('0')).toEqual({ ok: true, value: 0 });
    expect(parseCatalogCommission('101').ok).toBe(false);
  });

  it('nome duplicado sem acento nem caixa', () => {
    const services = [{ id: '1', name: 'Corte Degradê' }];
    expect(findDuplicateCatalogName(services, 'corte degrade')?.id).toBe('1');
    expect(findDuplicateCatalogName(services, 'Corte Degradê', '1')).toBeUndefined();
  });
});

describe('clientes: etiqueta, chave e busca por dígitos', () => {
  it('primeira visita é Novidade e segunda é Da Casa', () => {
    const first = buildClientHistory([client()]);
    expect(first.get(clientHistoryKey(client()))?.tag).toBe(ClientType.NEW);
    const second = buildClientHistory([
      client(),
      client({ id: 'client-2', phone: '81999991234', timestamp: Date.parse('2026-12-21T12:00:00.000Z') })
    ]);
    expect(second.size).toBe(1);
    expect([...second.values()][0].tag).toBe(ClientType.RETURNING);
    expect([...second.values()][0].visits).toBe(2);
  });

  it('busca encontra por dígitos do telefone com ou sem máscara', () => {
    expect(matchesClientSearch(client(), '999991234')).toBe(true);
    expect(matchesClientSearch(client(), '(81) 99999')).toBe(true);
    expect(matchesClientSearch(client(), 'maria')).toBe(true);
    expect(matchesClientSearch(client(), 'joao')).toBe(false);
  });

  it('loading e erro não aparecem como lista vazia', () => {
    const base = {
      clients: [],
      allClients: [],
      appointments: [],
      selectedBarberFilter: 'TODOS',
      selectedBarberLabel: undefined,
      financialTimezone: 'America/Sao_Paulo',
      useLocalFallback: false,
      onEditClient: vi.fn(),
      onDeleteClient: vi.fn()
    };
    const loading = renderToStaticMarkup(<OwnerClientsList {...base} loading />);
    expect(loading).toContain('Carregando clientes');
    expect(loading).not.toContain('Nenhum atendimento registrado ainda.');
    const failed = renderToStaticMarkup(<OwnerClientsList {...base} error="Falha de rede." />);
    expect(failed).toContain('Não foi possível carregar os clientes.');
    expect(failed).toContain('Tentar novamente');
  });
});

describe('telefone: DDD e celular com 9', () => {
  it('rejeita DDD inválido e celular sem 9', () => {
    expect(getPublicBookingPhoneError('(01) 99999-1234')).toBeTruthy();
    expect(getPublicBookingPhoneError('(81) 89999-1234')).toBeTruthy();
    expect(getPublicBookingPhoneError('(81) 99999-1234')).toBeNull();
    expect(getPublicBookingPhoneError('(81) 3333-4444')).toBeNull();
  });
});
