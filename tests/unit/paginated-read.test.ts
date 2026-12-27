import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpcMock, fromMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn()
}));

vi.mock('../../lib/supabase', () => ({
  shouldUseLocalFallback: false,
  isSupabaseConfigured: true,
  assertOperationalSupabase: vi.fn(),
  supabase: { rpc: rpcMock, from: fromMock }
}));

import { fetchAllPages, PAGINATED_READ_PAGE_SIZE } from '../../services/paginatedRead';
import { countAppointmentsForBarber, listInternalAppointments } from '../../services/appointmentRepository';
import { listFinancialRecords } from '../../services/financialRecordRepository';

/** Consulta simulada que respeita o limite de linhas por resposta. */
const pagedSource = <Row>(rows: Row[]) => {
  const calls: Array<[number, number]> = [];
  const fetchPage = async (from: number, to: number) => {
    calls.push([from, to]);
    return { data: rows.slice(from, to + 1), error: null };
  };
  return { calls, fetchPage };
};

const appointmentRow = (index: number) => ({
  viewer_role: 'owner',
  id: `appointment-${index}`,
  barbershop_id: 'shop-1',
  client_name: `Cliente ${index}`,
  client_phone: '85999999999',
  barber_id: index % 2 === 0 ? 'barber-1' : 'barber-2',
  barber_name: 'Barbeiro',
  service_id: 'service-1',
  service_type: 'Corte',
  service_value: 50,
  commission_rate: 50,
  start_at: new Date(Date.UTC(2026, 0, 1) + index * 3_600_000).toISOString(),
  end_at: new Date(Date.UTC(2026, 0, 1) + index * 3_600_000 + 1_800_000).toISOString(),
  status: 'scheduled',
  notes: null,
  financial_record_id: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z'
});

/** Construtor encadeável que registra ordenação e devolve o lote pedido. */
const chainable = <Row>(rows: Row[], orders: string[]) => {
  const builder: Record<string, unknown> = {
    order: (column: string) => { orders.push(column); return builder; },
    range: async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null })
  };
  return builder;
};

describe('leitura completa em lotes', () => {
  beforeEach(() => vi.clearAllMocks());

  it('junta mais de 1000 registros em lotes consecutivos sem repetir nem perder', async () => {
    const rows = Array.from({ length: 2500 }, (_, index) => index);
    const { calls, fetchPage } = pagedSource(rows);

    const result = await fetchAllPages(fetchPage);

    expect(result.error).toBeNull();
    expect(result.data).toEqual(rows);
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    expect(PAGINATED_READ_PAGE_SIZE).toBe(1000);
  });

  it('lista com múltiplo exato do lote termina no lote vazio seguinte', async () => {
    const rows = Array.from({ length: 2000 }, (_, index) => index);
    const { calls, fetchPage } = pagedSource(rows);

    const result = await fetchAllPages(fetchPage);

    expect(result.data).toEqual(rows);
    expect(calls).toHaveLength(3);
  });

  it('lista curta faz uma única leitura', async () => {
    const { calls, fetchPage } = pagedSource([1, 2, 3]);

    await expect(fetchAllPages(fetchPage)).resolves.toEqual({ data: [1, 2, 3], error: null });
    expect(calls).toEqual([[0, 999]]);
  });

  it('erro em lote posterior não devolve lista parcial como completa', async () => {
    const rows = Array.from({ length: 1500 }, (_, index) => index);
    const fetchPage = async (from: number, to: number) => (
      from === 0
        ? { data: rows.slice(from, to + 1), error: null }
        : { data: null, error: { message: 'falha no segundo lote' } }
    );

    await expect(fetchAllPages(fetchPage))
      .resolves.toEqual({ data: null, error: { message: 'falha no segundo lote' } });
  });

  it('resposta fora do formato de lista vira erro, não lista vazia', async () => {
    const fetchPage = async () => ({ data: null, error: null });

    const result = await fetchAllPages(fetchPage);

    expect(result.data).toBeNull();
    expect(result.error?.message).toBeTruthy();
  });

  it('agenda interna lê além de 1000 agendamentos com desempate por id', async () => {
    const rows = Array.from({ length: 2300 }, (_, index) => appointmentRow(index));
    const orders: string[] = [];
    rpcMock.mockImplementation(() => chainable(rows, orders));

    const appointments = await listInternalAppointments();

    expect(appointments).toHaveLength(2300);
    expect(appointments[2299].id).toBe('appointment-2299');
    expect(rpcMock).toHaveBeenCalledTimes(3);
    expect(rpcMock).toHaveBeenCalledWith('get_internal_appointments');
    expect(orders).toEqual(['start_at', 'id', 'start_at', 'id', 'start_at', 'id']);
  });

  it('contagem por profissional usa a lista completa, não só o primeiro lote', async () => {
    const rows = Array.from({ length: 2300 }, (_, index) => appointmentRow(index));
    rpcMock.mockImplementation(() => chainable(rows, []));

    await expect(countAppointmentsForBarber('barber-1', 'shop-1')).resolves.toBe(1150);
  });

  it('registros financeiros leem além de 1000 com desempate por id', async () => {
    const rows = Array.from({ length: 1200 }, (_, index) => ({
      id: `record-${index}`,
      appointment_id: `appointment-${index}`,
      barbershop_id: 'shop-1',
      barber_id: 'barber-1',
      service_id: 'service-1',
      service_type: 'Corte',
      service_value: 50,
      commission_rate: 50,
      commission_value: 25,
      completed_at: '2026-01-01T00:00:00.000Z',
      created_at: '2026-01-01T00:00:00.000Z'
    }));
    const orders: string[] = [];
    fromMock.mockImplementation(() => {
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: () => builder,
        order: (column: string) => { orders.push(column); return builder; },
        range: async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null })
      };
      return builder;
    });

    const records = await listFinancialRecords('shop-1');

    expect(records).toHaveLength(1200);
    expect(fromMock).toHaveBeenCalledTimes(2);
    expect(orders).toEqual(['completed_at', 'id', 'completed_at', 'id']);
  });
});
