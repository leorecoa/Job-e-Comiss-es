import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../supabase/migrations/20260809005200_commission_payments.sql', import.meta.url),
  'utf8'
);

const integrityMigration = readFileSync(
  new URL(
    '../../supabase/migrations/20260809005300_commission_payment_balance_integrity.sql',
    import.meta.url
  ),
  'utf8'
);

describe('migração de pagamentos de comissão', () => {
  it('cria a tabela separada do fechamento, com período, forma e retrato dos valores', () => {
    expect(migration).toContain('create table public.commission_payments');
    expect(migration).toContain('alter table public.commission_payments enable row level security');
    expect(migration).toContain('foreign key (barber_id, barbershop_id)');
    expect(migration).toContain('references public.barbers (id, barbershop_id)');
    expect(migration).toContain('unique (barbershop_id, idempotency_key)');
    expect(migration).toContain("check (status in ('paid', 'reversed'))");
    expect(migration).toContain("payment_method in ('pix', 'cash', 'bank_transfer', 'card', 'other')");
    expect(migration).toContain('check (amount_paid <= balance_amount)');
  });

  it('dono lê a própria barbearia e profissional lê apenas os próprios pagamentos', () => {
    expect(migration).toContain('commission_payments_owner_read_own_barbershop');
    expect(migration).toContain('commission_payments_barber_read_own');
    expect(migration).toContain('barber_id = private.current_user_barber_id()');
    expect(migration).toContain('grant select on table public.commission_payments to authenticated');
  });

  it('escrita direta e exclusão física são negadas ao cliente', () => {
    expect(migration).toContain('revoke all on table public.commission_payments from public, anon, authenticated');
    expect(migration).not.toMatch(/grant[^;]*(insert|update|delete)[^;]*commission_payments[^;]*authenticated/);
    expect(migration).not.toMatch(/grant[^;]*to anon/);
  });

  it('registro deriva barbearia e autor da sessão e bloqueia soma acima do saldo', () => {
    expect(migration).toContain('create or replace function public.create_commission_payment');
    expect(migration).toContain('create or replace function public.reverse_commission_payment');
    expect(migration).toContain("v_profile.role <> 'owner'");
    expect(migration).toContain('pg_advisory_xact_lock');
    expect(migration).toContain("and status = 'paid'");
    expect(migration).toContain('COMMISSION_PAYMENT_EXCEEDS_BALANCE');
    expect(migration).toContain('grant execute on function public.create_commission_payment');
    expect(migration).toContain('revoke all on function public.create_commission_payment');
  });

  it('audita registro e estorno sem escrita direta na trilha', () => {
    expect(migration).toContain('create trigger commission_payments_audit');
    expect(migration).toContain("'commission_payment_created'");
    expect(migration).toContain("'commission_payment_reversed'");
  });
  it('saldo é recalculado no banco a partir dos registros oficiais', () => {
    expect(integrityMigration).toContain('sum(record.commission_value)');
    expect(integrityMigration).toContain('from public.financial_records record');
    expect(integrityMigration).toContain('sum(advance.amount)');
    expect(integrityMigration).toContain('from public.barber_advances advance');
    expect(integrityMigration).toContain("advance.status = 'active'");
    expect(integrityMigration).toContain('financial_timezone');
    expect(integrityMigration).toContain('v_balance := round(v_commission - v_advances, 2)');
    // O teto e o retrato usam o recálculo, nunca os parâmetros do cliente.
    expect(integrityMigration).not.toContain('round(p_balance_amount');
    expect(integrityMigration).not.toContain('round(p_commission_amount');
    expect(integrityMigration).not.toContain('round(p_advances_amount');
    expect(integrityMigration).toContain('round(v_already_paid + p_amount_paid, 2) > v_balance');
  });

  it('idempotência confere o payload e serializa pela chave', () => {
    expect(integrityMigration).toContain('COMMISSION_PAYMENT_IDEMPOTENCY_CONFLICT');
    expect(integrityMigration).toContain("':idempotency:'");
    expect(integrityMigration).toContain('on conflict (barbershop_id, idempotency_key) do nothing');
    expect(integrityMigration).toContain('v_payment.amount_paid <> round(p_amount_paid, 2)');
    expect(integrityMigration).toContain('v_payment.barber_id <> v_barber.id');
  });

  it('profissional de outra barbearia e valor fora de centavos são recusados', () => {
    expect(integrityMigration).toContain('and barbershop_id = v_profile.barbershop_id');
    expect(integrityMigration).toContain('COMMISSION_PAYMENT_BARBER_NOT_FOUND');
    expect(integrityMigration).toContain('round(p_amount_paid, 2) <> p_amount_paid');
    expect(integrityMigration).toContain("v_profile.role <> 'owner'");
  });
});
