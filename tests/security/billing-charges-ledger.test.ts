import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chargeFromWebhookPayment } from '../../api/billing/_charges';
import { sanitizeCharge } from '../../api/billing/_asaas';

const migration = readFileSync(
  new URL('../../supabase/migrations/20260809005400_billing_charges_ledger.sql', import.meta.url),
  'utf8'
);

describe('livro de cobranças da assinatura', () => {
  it('extrai bruto e líquido somente quando o provedor informa', () => {
    const charge = chargeFromWebhookPayment('evt_1_2', {
      id: 'pay_1', subscription: 'sub_1', externalReference: 'shop-1',
      status: 'RECEIVED', value: 49.9, netValue: 48.31,
      dueDate: '2027-01-03', paymentDate: '2027-01-03', billingType: 'PIX'
    });
    expect(charge).toMatchObject({
      paymentId: 'pay_1', grossCents: 4990, netCents: 4831, source: 'webhook'
    });

    const semLiquido = chargeFromWebhookPayment('evt_2', {
      id: 'pay_2', status: 'PENDING', value: 49.9, dueDate: '2027-02-03'
    });
    expect(semLiquido?.netCents).toBeNull();

    // Líquido acima do bruto é descartado, nunca inventado.
    const invalido = chargeFromWebhookPayment('evt_3', {
      id: 'pay_3', status: 'RECEIVED', value: 49.9, netValue: 60
    });
    expect(invalido?.netCents).toBeNull();
    expect(chargeFromWebhookPayment('evt_4', null)).toBeNull();
    expect(chargeFromWebhookPayment('evt_5', { id: 'pay_5' })).toBeNull();
  });

  it('sanitizeCharge carrega o líquido do histórico para a reconciliação', () => {
    expect(sanitizeCharge({
      id: 'pay_1', dueDate: '2027-01-03', value: 79.9, netValue: 77.2,
      status: 'RECEIVED', billingType: 'CREDIT_CARD'
    })).toMatchObject({ valueCents: 7990, netValueCents: 7720 });
  });

  it('migração fecha o livro para o cliente e deriva o tenant da assinatura', () => {
    expect(migration).toContain('create table public.billing_charges');
    expect(migration).toContain('enable row level security');
    expect(migration).toContain('revoke all on table public.billing_charges');
    expect(migration).toContain('where s.asaas_subscription_id = p_asaas_subscription_id');
    expect(migration).toContain("'ignored_tenant_mismatch'");
    expect(migration).toContain('grant execute on function public.billing_record_charge');
    expect(migration).toContain('to service_role');
    expect(migration).not.toMatch(/grant execute[^;]*to (anon|authenticated)/);
  });

  it('migração trata duplicidade, fora de ordem e estorno sem regredir', () => {
    expect(migration).toContain('asaas_payment_id text not null unique');
    expect(migration).toContain("'duplicate'");
    expect(migration).toContain("'ignored_stale_status'");
    expect(migration).toContain('billing_charge_status_rank');
    expect(migration).toContain("when 'REFUNDED' then 'refunded'");
    expect(migration).toContain('refunded_cents');
    // Taxa só existe quando bruto e líquido foram informados.
    expect(migration).toContain('p_gross_cents - p_net_cents');
    expect(migration).toContain('billing_charges_fee_consistent');
  });

  it('resumo separa recebido, pendente, vencido, taxas e estornos, sem lucro', () => {
    expect(migration).toContain('billing_charges_summary');
    expect(migration).toContain('platform_admins');
    for (const key of [
      'received_net_cents', 'confirmed_gross_cents', 'pending_gross_cents',
      'overdue_gross_cents', 'fees_cents', 'refunded_cents'
    ]) {
      expect(migration).toContain(key);
    }
    expect(migration).not.toContain('profit');
    expect(migration).not.toContain('lucro_cents');
  });
});
