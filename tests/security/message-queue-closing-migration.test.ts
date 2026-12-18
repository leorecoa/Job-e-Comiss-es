import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../supabase/migrations/20260809005000_message_queue_and_financial_closing.sql', import.meta.url),
  'utf8'
);

describe('migração 050 — fila de mensagens, fechamento e auditoria (fase 6)', () => {
  it('cria as tabelas com RLS e isolamento por barbearia', () => {
    for (const table of ['message_dispatches', 'message_opt_outs', 'financial_month_closings', 'financial_audit_log']) {
      expect(migration).toContain(`create table public.${table}`);
      expect(migration).toContain(`alter table public.${table} enable row level security`);
    }
    expect(migration).toContain('barbershop_id = private.current_user_barbershop_id()');
    expect(migration).toContain('unique (barbershop_id, dispatch_key)');
    expect(migration).toContain('unique (barbershop_id, period_month)');
  });

  it('fechamento e auditoria são só do dono; barbeiro só registra envio/opt-out', () => {
    expect(migration).toContain("private.current_user_role() = 'owner'");
    expect(migration).toContain("private.current_user_role() in ('owner', 'barber')");
    // Auditoria sem escrita direta do cliente: só leitura para authenticated.
    expect(migration).toContain('grant select on table public.financial_audit_log to authenticated');
    expect(migration).not.toMatch(/grant[^;]*insert[^;]*financial_audit_log/);
    expect(migration).toContain('revoke all on table public.financial_audit_log from anon, authenticated');
  });

  it('audita fechamento/reabertura e alterações financeiras por gatilho', () => {
    expect(migration).toContain('create trigger financial_month_closings_audit');
    expect(migration).toContain('create trigger financial_records_audit');
    expect(migration).toContain("'month_closed'");
    expect(migration).toContain("'month_reopened'");
  });

  it('não cria envio automático nem concede acesso anônimo', () => {
    expect(migration.toLowerCase()).not.toContain('pg_cron');
    expect(migration).not.toMatch(/grant[^;]*to anon/);
  });
});
