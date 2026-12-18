import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { OwnerTodayPanel } from '../../components/OwnerTodayPanel';
import { buildTodaySummary, formatChangeVsYesterday, greetingForHour } from '../../utils/todaySummary';
import { ClientType, ServiceType, type Appointment, type Client, type Vale } from '../../types';

const client = (id: string, timestamp: number, totalValue: number, commissionValue: number): Client => ({
  id,
  name: `Cliente ${id}`,
  barberName: 'Leo Barber',
  serviceType: ServiceType.CUT,
  clientType: ClientType.RETURNING,
  serviceValue: totalValue,
  extraValue: 0,
  totalValue,
  commissionValue,
  timestamp,
  products: []
});

const appointment = (id: string, startAt: string, status: Appointment['status'] = 'scheduled'): Appointment => ({
  id,
  barberName: 'Leo Barber',
  clientName: `Cliente ${id}`,
  serviceType: ServiceType.CUT,
  serviceValue: 50,
  startAt,
  endAt: startAt,
  status,
  createdAt: startAt,
  updatedAt: startAt
});

// Meio-dia UTC mantém o dia estável no fuso financeiro usado no teste.
const todayNoonUtc = Date.UTC(2026, 11, 18, 15, 0, 0);
const yesterdayNoonUtc = Date.UTC(2026, 11, 17, 15, 0, 0);

const baseInput = {
  clients: [
    client('a', todayNoonUtc, 100, 50),
    client('b', todayNoonUtc, 60, 30),
    client('c', yesterdayNoonUtc, 80, 40)
  ],
  vales: [{ id: 'v1', barberName: 'Leo Barber', value: 10, description: 'Vale', timestamp: todayNoonUtc }] as Vale[],
  appointments: [
    appointment('1', '2026-12-18T09:00:00-03:00', 'confirmed'),
    appointment('2', '2026-12-18T10:00:00-03:00', 'cancelled'),
    appointment('3', '2026-12-18T11:00:00-03:00'),
    appointment('4', '2026-12-17T09:00:00-03:00', 'completed')
  ],
  commissionRate: 50,
  financialDate: '2026-12-18',
  financialTimezone: 'America/Sao_Paulo',
  operationalDateKey: '2026-12-18',
  operationalTimezone: 'America/Sao_Paulo',
  remoteOwner: true,
  selectedBarberFilter: 'TODOS'
};

describe('resumo de hoje a partir dos dados do cliente', () => {
  it('calcula os 4 indicadores e a variação vs. ontem sem consulta nova', () => {
    const { kpis, timeline } = buildTodaySummary(baseInput);
    expect(kpis.appointmentsToday).toBe(2);
    expect(kpis.completedToday).toBe(2);
    expect(kpis.revenueToday).toBe(160);
    expect(kpis.commissionBalanceToday).toBe(70);
    expect(kpis.averageTicketToday).toBe(80);
    expect(kpis.revenueChangeVsYesterday).toBe(1);
    expect(kpis.appointmentsChangeVsYesterday).toBe(1);
    expect(timeline.map((item) => item.id)).toEqual(['1', '3']);
  });

  it('omite a variação quando ontem não tem base de comparação', () => {
    const { kpis } = buildTodaySummary({ ...baseInput, clients: baseInput.clients.slice(0, 2), appointments: [] });
    expect(kpis.revenueChangeVsYesterday).toBeNull();
    expect(formatChangeVsYesterday(null)).toBeNull();
    expect(formatChangeVsYesterday(0)).toBe('igual a ontem');
    expect(formatChangeVsYesterday(-0.25)).toBe('-25% vs. ontem');
  });

  it('saúda conforme o horário', () => {
    expect(greetingForHour(8)).toBe('Bom dia');
    expect(greetingForHour(14)).toBe('Boa tarde');
    expect(greetingForHour(21)).toBe('Boa noite');
  });
});

describe('tela Hoje', () => {
  const renderPanel = (overrides: Partial<React.ComponentProps<typeof OwnerTodayPanel>> = {}) => renderToStaticMarkup(
    <OwnerTodayPanel
      ownerName="Leo Silva"
      clients={baseInput.clients}
      vales={baseInput.vales}
      appointments={baseInput.appointments}
      commissionRate={50}
      financialDate="2026-12-18"
      financialTimezone="America/Sao_Paulo"
      operationalDateKey="2026-12-18"
      operationalTimezone="America/Sao_Paulo"
      remoteOwner
      selectedBarberFilter="TODOS"
      loading={false}
      error={null}
      onRetry={vi.fn()}
      onNewAppointment={vi.fn()}
      onOpenAgenda={vi.fn()}
      {...overrides}
    />
  );

  it('mostra saudação, indicadores, linha do tempo e ação primária', () => {
    const html = renderPanel();
    expect(html).toContain(', Leo');
    expect(html).toContain('Atendimentos hoje');
    expect(html).toContain('Faturamento do dia');
    expect(html).toContain('Comissão estimada do dia');
    expect(html).toContain('Ticket médio');
    expect(html).toContain('+100% vs. ontem');
    expect(html).toContain('Agenda de hoje');
    expect(html).toContain('Cliente 1');
    expect(html).toContain('Agendar cliente');
    expect(html).not.toContain('Cliente 2');
  });

  it('mostra esqueleto carregando e erro com tentar novamente', () => {
    expect(renderPanel({ loading: true })).toContain('Carregando o resumo de hoje');
    const html = renderPanel({ error: 'Não foi possível carregar a agenda.' });
    expect(html).toContain('Não foi possível carregar a agenda.');
    expect(html).toContain('Tentar novamente');
  });

  it('mostra estado vazio acionável sem horários', () => {
    const html = renderPanel({ appointments: [], clients: [], vales: [] });
    expect(html).toContain('Nenhum horário para hoje.');
    expect(html).toContain('Agendar cliente');
  });
});
