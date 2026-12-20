import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../supabase/migrations/20260809005200_commission_payments.sql', import.meta.url),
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
});
