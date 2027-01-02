import { describe, expect, it, vi } from 'vitest';
import {
  CommissionPaymentUnknownOutcomeError,
  createCommissionPayment,
  listAllCommissionPayments,
  listCommissionPayments,
  mapCommissionPaymentRow,
  reverseCommissionPayment,
  type CommissionPaymentClient,
  type CommissionPaymentRow
} from '../../services/commissionPaymentRepository';
import { summarizeCommissionPayments } from '../../utils/commissionPayments';
import { commissionPaymentIntentFingerprint } from '../../hooks/useCommissionPayments';
import type { CommissionRow } from '../../utils/commissions';

const row: CommissionPaymentRow = {
  id: 'payment-1',
  barbershop_id: 'shop-1',
  barber_id: 'barber-1',
  barber_name: 'Leo Barber',
  period_month: '2026-12',
  commission_amount: '500.00',
  advances_amount: '100.00',
  balance_amount: '400.00',
  amount_paid: '250.00',
  payment_method: 'pix',
  paid_at: '2027-01-05T15:00:00.000Z',
  note: 'Primeira parte',
  status: 'paid',
  created_by: 'owner-1',
  reversed_at: null,
  reversal_reason: null,
  idempotency_key: 'chave-unica-1'
};

const chainableQuery = (result: { data: unknown; error: { message: string } | null }) => {
  const query: ReturnType<ReturnType<CommissionPaymentClient['from']>['select']> = {
    eq: vi.fn(() => query),
    order: vi.fn(() => query),
    range: vi.fn(async () => result)
  };
  return query;
};

const fakeClient = (overrides: Partial<CommissionPaymentClient> = {}): CommissionPaymentClient => ({
  from: vi.fn(() => ({
    select: vi.fn(() => chainableQuery({ data: [row], error: null }))
  })),
  rpc: vi.fn(async () => ({ data: [row], error: null })),
  ...overrides
});

const input = {
  barberId: 'barber-1',
  periodMonth: '2026-12',
  amountPaid: 250,
  paymentMethod: 'pix' as const,
  paidAt: '2027-01-05T15:00:00.000Z',
  note: 'Primeira parte',
  commissionAmount: 500,
  advancesAmount: 100,
  balanceAmount: 400,
  idempotencyKey: 'chave-unica-1'
};

describe('repositório de pagamentos de comissão', () => {
  it('mapeia a linha do banco com valores, forma e responsável', () => {
    expect(mapCommissionPaymentRow(row)).toMatchObject({
      id: 'payment-1',
      barberId: 'barber-1',
      periodMonth: '2026-12',
      commissionAmount: 500,
      advancesAmount: 100,
      balanceAmount: 400,
      amountPaid: 250,
      paymentMethod: 'pix',
      status: 'paid',
      createdBy: 'owner-1'
    });
  });

  it('lista pagamentos da barbearia e do período informados', async () => {
    const client = fakeClient();
    const result = await listCommissionPayments('shop-1', '2026-12', client);
    expect(result.available).toBe(true);
    expect(result.payments).toHaveLength(1);
    expect(client.from).toHaveBeenCalledWith('commission_payments');
  });

  it('sem a tabela no ambiente, sinaliza indisponível sem inventar pagamentos', async () => {
    const client = fakeClient({
      from: vi.fn(() => ({
        select: vi.fn(() => chainableQuery({
          data: null,
          error: { message: 'relation "public.commission_payments" does not exist' }
        }))
      }))
    });
    await expect(listCommissionPayments('shop-1', '2026-12', client))
      .resolves.toEqual({ payments: [], available: false });
  });

  it('lista pagamentos de todos os períodos para o histórico de fechamentos', async () => {
    const client = fakeClient();
    const result = await listAllCommissionPayments('shop-1', client);
    expect(result.available).toBe(true);
    expect(result.payments).toHaveLength(1);
    expect(result.payments[0]).toMatchObject({ periodMonth: '2026-12', amountPaid: 250 });
  });

  it('registra pela função dedicada com retrato dos valores e idempotência', async () => {
    const client = fakeClient();
    const payment = await createCommissionPayment(input, client);
    expect(payment.amountPaid).toBe(250);
    expect(client.rpc).toHaveBeenCalledWith('create_commission_payment', {
      p_barber_id: 'barber-1',
      p_period_month: '2026-12',
      p_amount_paid: 250,
      p_payment_method: 'pix',
      p_paid_at: '2027-01-05T15:00:00.000Z',
      p_note: 'Primeira parte',
      p_commission_amount: 500,
      p_advances_amount: 100,
      p_balance_amount: 400,
      p_idempotency_key: 'chave-unica-1'
    });
  });

  it('pagamento acima do saldo falha sem sucesso falso', async () => {
    const client = fakeClient({
      rpc: vi.fn(async () => ({
        data: null,
        error: { message: 'COMMISSION_PAYMENT_EXCEEDS_BALANCE' }
      }))
    });
    await expect(createCommissionPayment(input, client))
      .rejects.toThrow('já foi pago até o saldo');
  });

  it('resposta perdida é resultado desconhecido, sem afirmar que nada foi gravado', async () => {
    const client = fakeClient({
      rpc: vi.fn(async () => ({ data: null, error: { message: 'network failure' } }))
    });
    const failure = createCommissionPayment(input, client);
    await expect(failure).rejects.toBeInstanceOf(CommissionPaymentUnknownOutcomeError);
    await expect(failure).rejects.toThrow('Não foi possível confirmar se o pagamento foi gravado');
    await expect(failure).rejects.not.toThrow('Nada foi gravado');
  });

  it('mesma chave com valores diferentes é recusada como conflito de idempotência', async () => {
    const client = fakeClient({
      rpc: vi.fn(async () => ({
        data: null,
        error: { message: 'COMMISSION_PAYMENT_IDEMPOTENCY_CONFLICT' }
      }))
    });
    await expect(createCommissionPayment({ ...input, amountPaid: 300 }, client))
      .rejects.toThrow('já foi usada com outros valores');
  });

  it('intenção igual mantém a impressão e intenção diferente muda', () => {
    const { idempotencyKey: _key, ...intent } = input;
    expect(commissionPaymentIntentFingerprint(intent))
      .toBe(commissionPaymentIntentFingerprint({ ...intent }));
    expect(commissionPaymentIntentFingerprint({ ...intent, amountPaid: 300 }))
      .not.toBe(commissionPaymentIntentFingerprint(intent));
    expect(commissionPaymentIntentFingerprint({ ...intent, barberId: 'barber-2' }))
      .not.toBe(commissionPaymentIntentFingerprint(intent));
  });

  it('estorna pela função dedicada preservando o registro', async () => {
    const reversed = { ...row, status: 'reversed' as const, reversed_at: '2027-01-06T15:00:00.000Z' };
    const client = fakeClient({
      rpc: vi.fn(async () => ({ data: [reversed], error: null }))
    });
    const payment = await reverseCommissionPayment('payment-1', 'Valor lançado errado', client);
    expect(payment.status).toBe('reversed');
    expect(client.rpc).toHaveBeenCalledWith('reverse_commission_payment', {
      p_payment_id: 'payment-1',
      p_reason: 'Valor lançado errado'
    });
  });
});

describe('resumo pago × pendente', () => {
  const commissionRow: CommissionRow = {
    id: 'id:barber-1',
    period: '2026-12',
    professional: 'Leo Barber',
    services: 10,
    base: 1000,
    effectiveRate: 50,
    commission: 500,
    vales: 100,
    balance: 400
  };

  it('pagamento parcial deixa pendente e estornado sai da soma', () => {
    const payments = [
      mapCommissionPaymentRow(row),
      mapCommissionPaymentRow({ ...row, id: 'payment-2', amount_paid: '150.00', status: 'reversed' })
    ];
    const summary = summarizeCommissionPayments([commissionRow], payments).get('id:barber-1');
    expect(summary).toMatchObject({ paid: 250, pending: 150, overpaid: 0, status: 'partial' });
  });

  it('soma completa marca pago e excedente aparece para conferência', () => {
    const payments = [
      mapCommissionPaymentRow({ ...row, amount_paid: '400.00' })
    ];
    expect(summarizeCommissionPayments([commissionRow], payments).get('id:barber-1'))
      .toMatchObject({ paid: 400, pending: 0, status: 'paid' });

    const reduced = { ...commissionRow, balance: 300 };
    expect(summarizeCommissionPayments([reduced], payments).get('id:barber-1'))
      .toMatchObject({ paid: 400, pending: 0, overpaid: 100 });
  });

  it('linha sem barber_id recebe pagamento do profissional de mesmo nome', () => {
    const named = { ...commissionRow, id: 'name:Leo Barber' };
    const summary = summarizeCommissionPayments([named], [mapCommissionPaymentRow(row)])
      .get('name:Leo Barber');
    expect(summary).toMatchObject({ paid: 250, pending: 150, status: 'partial' });
  });

  it('linha sem barber_id não recebe pagamento de outro nome e pagamento sem linha entra nos totais', () => {
    const named = { ...commissionRow, id: 'name:Outro', professional: 'Outro' };
    const summaries = summarizeCommissionPayments([named], [mapCommissionPaymentRow(row)]);
    expect(summaries.get('name:Outro')).toMatchObject({ paid: 0, pending: 400, status: 'unpaid' });
    expect(summaries.get('id:barber-1')).toMatchObject({
      professional: 'Leo Barber', paid: 250, pending: 0, status: 'paid'
    });
  });

  it('saldo zerado ou negativo com pagamento marca pago', () => {
    const zero = { ...commissionRow, balance: 0 };
    expect(summarizeCommissionPayments([zero], [mapCommissionPaymentRow(row)]).get('id:barber-1'))
      .toMatchObject({ paid: 250, pending: 0, status: 'paid' });
  });
});

describe('leitura completa de pagamentos de comissão', () => {
  it('lê além de 1000 pagamentos do período em lotes', async () => {
    const rows = Array.from({ length: 1500 }, (_, index) => ({ ...row, id: `payment-${index}` }));
    const ranges: Array<[number, number]> = [];
    const query = chainableQuery({ data: [], error: null });
    query.range = vi.fn(async (from: number, to: number) => {
      ranges.push([from, to]);
      return { data: rows.slice(from, to + 1), error: null };
    });
    const client = fakeClient({
      from: vi.fn(() => ({ select: vi.fn(() => query) }))
    });

    const result = await listCommissionPayments('shop-1', '2026-12', client);

    expect(result.available).toBe(true);
    expect(result.payments).toHaveLength(1500);
    expect(ranges).toEqual([[0, 999], [1000, 1999]]);
  });
});
