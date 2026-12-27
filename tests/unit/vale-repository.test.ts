import { describe, expect, it, vi } from 'vitest';
import {
  createBarberAdvance,
  listBarberAdvances,
  mapBarberAdvanceRow,
  reverseBarberAdvance,
  type BarberAdvanceRow,
  type ValeClient
} from '../../services/valeRepository';
import { buildCommissionsSummary } from '../../utils/commissions';
import type { Client } from '../../types';

const row: BarberAdvanceRow = {
  id: 'advance-1',
  barbershop_id: 'shop-1',
  barber_id: 'barber-1',
  barber_name: 'Leo Barber',
  amount: '30.00',
  description: 'Adiantamento',
  occurred_at: '2026-12-10T15:00:00.000Z',
  status: 'active'
};

const fakeClient = (overrides: Partial<ValeClient> = {}): ValeClient => ({
  from: vi.fn(() => ({
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(() => ({
            order: vi.fn(() => ({
              range: vi.fn(async () => ({ data: [row], error: null }))
            }))
          }))
        }))
      }))
    }))
  })),
  rpc: vi.fn(async () => ({ data: [row], error: null })),
  ...overrides
});

describe('repositório de vales', () => {
  it('mapeia a linha do banco preservando o identificador do profissional', () => {
    expect(mapBarberAdvanceRow(row)).toMatchObject({
      id: 'advance-1',
      barberId: 'barber-1',
      barbershopId: 'shop-1',
      barberName: 'Leo Barber',
      value: 30,
      status: 'active'
    });
  });

  it('lista apenas vales ativos da barbearia informada', async () => {
    const client = fakeClient();
    const result = await listBarberAdvances('shop-1', client);
    expect(result.available).toBe(true);
    expect(result.vales).toHaveLength(1);
    expect(client.from).toHaveBeenCalledWith('barber_advances');
  });

  it('sem a tabela no ambiente, sinaliza indisponível sem inventar vales', async () => {
    const client = fakeClient({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(() => ({
                order: vi.fn(() => ({
                  range: vi.fn(async () => ({
                    data: null,
                    error: { message: 'relation "public.barber_advances" does not exist' }
                  }))
                }))
              }))
            }))
          }))
        }))
      }))
    });
    await expect(listBarberAdvances('shop-1', client))
      .resolves.toEqual({ vales: [], available: false });
  });

  it('cria pela função dedicada com chave de idempotência', async () => {
    const client = fakeClient();
    const vale = await createBarberAdvance({
      barberId: 'barber-1',
      value: 30,
      description: 'Adiantamento',
      occurredAt: '2026-12-10T15:00:00.000Z',
      idempotencyKey: 'chave-unica-1'
    }, client);
    expect(vale.barberId).toBe('barber-1');
    expect(client.rpc).toHaveBeenCalledWith('create_barber_advance', {
      p_barber_id: 'barber-1',
      p_amount: 30,
      p_description: 'Adiantamento',
      p_occurred_at: '2026-12-10T15:00:00.000Z',
      p_idempotency_key: 'chave-unica-1'
    });
  });

  it('falha remota não apresenta sucesso e explica o motivo', async () => {
    const client = fakeClient({
      rpc: vi.fn(async () => ({
        data: null,
        error: { message: 'BARBER_ADVANCE_MONTH_CLOSED' }
      }))
    });
    await expect(createBarberAdvance({
      barberId: 'barber-1',
      value: 30,
      description: 'Adiantamento',
      occurredAt: '2026-11-10T15:00:00.000Z',
      idempotencyKey: 'chave-unica-2'
    }, client)).rejects.toThrow('mês já foi fechado');
  });

  it('estorna pela função dedicada preservando o registro', async () => {
    const reversed = { ...row, status: 'reversed' as const };
    const client = fakeClient({
      rpc: vi.fn(async () => ({ data: [reversed], error: null }))
    });
    const vale = await reverseBarberAdvance('advance-1', 'Lançamento duplicado', client);
    expect(vale.status).toBe('reversed');
    expect(client.rpc).toHaveBeenCalledWith('reverse_barber_advance', {
      p_advance_id: 'advance-1',
      p_reason: 'Lançamento duplicado'
    });
  });

  it('vale por identificador desconta na mesma linha do atendimento', () => {
    const clientRecord = {
      id: 'client-1',
      barberId: 'barber-1',
      barberName: 'Leo Barber',
      serviceValue: 100,
      extraValue: 0,
      totalValue: 100,
      commissionValue: 50,
      timestamp: Date.parse('2026-12-10T14:00:00.000Z')
    } as Client;
    const summary = buildCommissionsSummary(
      [clientRecord], [mapBarberAdvanceRow(row)], 50, '2026-12', 'America/Sao_Paulo'
    );
    expect(summary.rows).toHaveLength(1);
    expect(summary.rows[0]).toMatchObject({ commission: 50, vales: 30, balance: 20 });
  });
});

describe('leitura completa de vales', () => {
  it('lê além de 1000 vales em lotes, sem o teto antigo de leitura única', async () => {
    const rows = Array.from({ length: 2100 }, (_, index) => ({ ...row, id: `advance-${index}` }));
    const ranges: Array<[number, number]> = [];
    const client = fakeClient({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(() => ({
                order: vi.fn(() => ({
                  range: vi.fn(async (from: number, to: number) => {
                    ranges.push([from, to]);
                    return { data: rows.slice(from, to + 1), error: null };
                  })
                }))
              }))
            }))
          }))
        }))
      }))
    });

    const result = await listBarberAdvances('shop-1', client);

    expect(result.available).toBe(true);
    expect(result.vales).toHaveLength(2100);
    expect(ranges).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });
});
