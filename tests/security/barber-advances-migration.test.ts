import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../supabase/migrations/20260809005100_barber_advances.sql', import.meta.url),
  'utf8'
);

describe('migração de vales persistidos', () => {
  it('cria a tabela com isolamento por barbearia e profissional da mesma barbearia', () => {
    expect(migration).toContain('create table public.barber_advances');
    expect(migration).toContain('alter table public.barber_advances enable row level security');
    expect(migration).toContain('foreign key (barber_id, barbershop_id)');
    expect(migration).toContain('references public.barbers (id, barbershop_id)');
    expect(migration).toContain('unique (barbershop_id, idempotency_key)');
    expect(migration).toContain('check (amount > 0)');
  });

  it('dono lê a própria barbearia e profissional lê apenas os próprios vales', () => {
    expect(migration).toContain('barber_advances_owner_read_own_barbershop');
    expect(migration).toContain('barber_advances_barber_read_own');
    expect(migration).toContain('barber_id = private.current_user_barber_id()');
    expect(migration).toContain('grant select on table public.barber_advances to authenticated');
  });

  it('escrita direta e exclusão física são negadas ao cliente', () => {
    expect(migration).toContain('revoke all on table public.barber_advances from public, anon, authenticated');
    expect(migration).not.toMatch(/grant[^;]*(insert|update|delete)[^;]*barber_advances[^;]*authenticated/);
    expect(migration).not.toMatch(/grant[^;]*to anon/);
  });

  it('criação e estorno passam por funções que derivam barbearia e autor da sessão', () => {
    expect(migration).toContain('create or replace function public.create_barber_advance');
    expect(migration).toContain('create or replace function public.reverse_barber_advance');
    expect(migration).toContain("v_profile.role <> 'owner'");
    expect(migration).toContain('BARBER_ADVANCE_MONTH_CLOSED');
    expect(migration).toContain('on conflict (barbershop_id, idempotency_key) do nothing');
    expect(migration).toContain('grant execute on function public.create_barber_advance');
    expect(migration).toContain('revoke all on function public.create_barber_advance');
  });

  it('audita criação e estorno sem escrita direta na trilha', () => {
    expect(migration).toContain('create trigger barber_advances_audit');
    expect(migration).toContain("'barber_advance_created'");
    expect(migration).toContain("'barber_advance_reversed'");
  });
});
