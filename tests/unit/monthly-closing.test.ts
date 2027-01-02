import { describe, expect, it } from 'vitest';
import { ClientType, ServiceType, type Client, type Vale } from '../../types';
import { buildCommissionsSummary } from '../../utils/commissions';
import {
  buildCommissionHistory,
  buildMonthClosingCsv,
  buildMonthClosingSnapshot,
  isMonthClosed,
  monthClosingDivergence
} from '../../utils/monthlyClosing';
import type { MonthClosing } from '../../services/automationRepository';

const december = Date.UTC(2026, 11, 10, 15, 0, 0);
const november = Date.UTC(2026, 10, 10, 15, 0, 0);
const client = (id: string, barberName: string, timestamp: number, totalValue: number, commissionValue: number): Client => ({
  id, name: `Cliente ${id}`, barberName, serviceType: ServiceType.CUT,
  clientType: ClientType.RETURNING, serviceValue: totalValue, extraValue: 0,
  totalValue, commissionValue, timestamp, products: []
});
const clients = [
  client('a', 'Léo', december, 100, 50),
  client('b', 'Gabriel', december, 80, 32),
  client('c', 'Léo', november, 200, 100)
];
const vales: Vale[] = [
  { id: 'v1', barberName: 'Léo', value: 10, description: 'Adiantamento', timestamp: december },
  { id: 'v2', barberName: 'Léo', value: 99, description: 'Mês passado', timestamp: november }
];
const closing = (periodMonth: string, reopenedAt: string | null = null): MonthClosing => ({
  periodMonth, totals: {}, closedAt: '2027-01-02T12:00:00.000Z', reopenedAt
});

describe('fechamento mensal por barbeiro (fase 6)', () => {
  it('monta retrato íntegro com linhas, totais e histórico de vales do mês', () => {
    const summary = buildCommissionsSummary(clients, vales, 50, '2026-12', 'America/Sao_Paulo');
    const snapshot = buildMonthClosingSnapshot(summary, vales, '2026-12', 'America/Sao_Paulo');
    expect(snapshot.rows).toHaveLength(2);
    expect(snapshot.totals).toMatchObject({ services: 2, base: 180, commission: 82, vales: 10, balance: 72 });
    expect(snapshot.valesHistory).toEqual([
      { barberName: 'Léo', value: 10, description: 'Adiantamento', timestamp: december }
    ]);
  });

  it('exporta CSV do fechamento com total e vales, fórmula neutralizada', () => {
    const summary = buildCommissionsSummary(
      [client('x', '=Léo', december, 100, 50)], vales, 50, '2026-12', 'America/Sao_Paulo'
    );
    const csv = buildMonthClosingCsv(
      buildMonthClosingSnapshot(summary, vales, '2026-12', 'America/Sao_Paulo'),
      'dezembro de 2026'
    );
    expect(csv).toContain('Fechamento mensal;dezembro de 2026');
    expect(csv).toContain("'=Léo");
    expect(csv).toContain('Vales ainda não ativados neste ambiente');
    expect(csv).toContain('Histórico de vales do mês');
    expect(csv).toContain('Adiantamento');
    expect(csv).not.toContain('Mês passado');
  });

  it('CSV com vales ativos declara o desconto sem afirmar pagamento', () => {
    const summary = buildCommissionsSummary(clients, vales, 50, '2026-12', 'America/Sao_Paulo');
    const csv = buildMonthClosingCsv(
      buildMonthClosingSnapshot(summary, vales, '2026-12', 'America/Sao_Paulo'),
      'dezembro de 2026',
      { valesAvailable: true }
    );
    expect(csv).toContain('Vales registrados descontados do saldo');
    expect(csv).not.toContain('não desconta adiantamentos');
  });

  it('histórico separa mês fechado aguardando pagamento de mês aberto', () => {
    const history = buildCommissionHistory(
      clients, vales, 50, [closing('2026-11')], 'America/Sao_Paulo'
    );
    expect(history.map((entry) => [entry.periodMonth, entry.status])).toEqual([
      ['2026-12', 'open'],
      ['2026-11', 'closed-awaiting']
    ]);
    expect(history[1]).toMatchObject({ commission: 100, vales: 99, balance: 1, paid: 0, pending: 1 });
  });

  it('pagamento depois do fechamento muda o histórico para pago sem reescrever o retrato', () => {
    const storedClosing: MonthClosing = {
      periodMonth: '2026-11',
      totals: {
        rows: [{ professional: 'Léo', services: 1, base: 200, commission: 100, vales: 99, balance: 1, paid: 0, pending: 1 }],
        totals: { services: 1, base: 200, commission: 100, vales: 99, balance: 1, paid: 0, pending: 1 }
      },
      closedAt: '2026-12-02T12:00:00.000Z',
      reopenedAt: null
    };
    const payment = {
      id: 'p1', barberId: 'b1', barberName: 'Léo', periodMonth: '2026-11',
      commissionAmount: 100, advancesAmount: 99, balanceAmount: 1, amountPaid: 1,
      paymentMethod: 'pix' as const, paidAt: '2026-12-05T15:00:00.000Z', status: 'paid' as const
    };
    const history = buildCommissionHistory(
      clients, vales, 50, [storedClosing], 'America/Sao_Paulo', [payment]
    );
    expect(history.find((entry) => entry.periodMonth === '2026-11'))
      .toMatchObject({ status: 'closed-paid', paid: 1, pending: 0, balance: 1 });

    const partial = buildCommissionHistory(
      clients, vales, 50, [storedClosing], 'America/Sao_Paulo',
      [{ ...payment, amountPaid: 0.4 }]
    );
    expect(partial.find((entry) => entry.periodMonth === '2026-11'))
      .toMatchObject({ status: 'closed-partial', paid: 0.4, pending: 0.6 });
  });

  it('CSV do mês fechado traz pago e pendente atuais separados do retrato', () => {
    const summary = buildCommissionsSummary(clients, vales, 50, '2026-12', 'America/Sao_Paulo');
    const csv = buildMonthClosingCsv(
      buildMonthClosingSnapshot(summary, vales, '2026-12', 'America/Sao_Paulo'),
      'dezembro de 2026',
      { valesAvailable: true, livePaidPending: { paid: 72, pending: 0 } }
    );
    expect(csv).toContain('Pago e pendente atuais (depois do fechamento)');
    expect(csv).toContain('Pago atual (R$);72,00');
    expect(csv).toContain('Pendente atual (R$);0,00');
  });

  it('mês reaberto volta a ficar aberto', () => {
    const closings = [closing('2026-12', '2027-01-05T12:00:00.000Z')];
    expect(isMonthClosed(closings, '2026-12')).toBe(false);
    expect(isMonthClosed([closing('2026-12')], '2026-12')).toBe(true);
    expect(isMonthClosed([], '2026-12')).toBe(false);
  });
});

describe('divergência entre retrato do fechamento e valores atuais', () => {
  const snapshotOf = (records: Client[], advances: Vale[] = vales) => buildMonthClosingSnapshot(
    buildCommissionsSummary(records, advances, 50, '2026-12', 'America/Sao_Paulo'),
    advances, '2026-12', 'America/Sao_Paulo'
  );

  it('retrato igual aos valores atuais não diverge, nem por arredondamento de centavo', () => {
    const stored = snapshotOf(clients);
    expect(monthClosingDivergence(stored, snapshotOf(clients))).toBeNull();
    const rounded = structuredClone(stored);
    rounded.totals.balance += 0.004;
    rounded.rows[0].balance += 0.004;
    expect(monthClosingDivergence(rounded, stored)).toBeNull();
  });

  it('atendimento lançado depois de fechar diverge nos totais, sem reescrever o retrato', () => {
    const stored = snapshotOf(clients);
    const before = JSON.stringify(stored);
    const live = snapshotOf([...clients, client('d', 'Léo', december, 60, 30)]);
    const divergence = monthClosingDivergence(stored, live);
    expect(divergence?.fields).toEqual(
      expect.arrayContaining(['atendimentos', 'base', 'comissão', 'saldo', 'pendente'])
    );
    expect(divergence?.rowsDiffer).toBe(true);
    expect(JSON.stringify(stored)).toBe(before);
  });

  it('troca entre profissionais com totais iguais diverge nas linhas', () => {
    const stored = snapshotOf(clients);
    const live = structuredClone(stored);
    live.rows[0].commission -= 10; live.rows[0].balance -= 10; live.rows[0].pending -= 10;
    live.rows[1].commission += 10; live.rows[1].balance += 10; live.rows[1].pending += 10;
    expect(monthClosingDivergence(stored, live)).toEqual({ fields: [], rowsDiffer: true });
  });

  it('profissional novo no mês depois de fechar diverge nas linhas', () => {
    const stored = snapshotOf(clients);
    const live = snapshotOf([...clients, client('e', 'Novo', december, 0, 0)]);
    expect(monthClosingDivergence(stored, live)?.rowsDiffer).toBe(true);
  });
});
