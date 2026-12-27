import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  new URL('../../supabase/migrations/20260809006500_financial_closing_integrity.sql', import.meta.url),
  'utf8'
);

describe('migração 065: fechamento e trava comum do mês', () => {
  it('backfill do fuso financeiro para America/Sao_Paulo', () => {
    expect(sql).toContain("set financial_timezone = 'America/Sao_Paulo'");
    expect(sql).toContain('where financial_timezone is null');
  });

  it('fechar e reabrir são funções do servidor com autor e instante dele', () => {
    expect(sql).toContain('create or replace function public.close_financial_month');
    expect(sql).toContain('create or replace function public.reopen_financial_month');
    expect(sql).toContain('auth.uid(), now()');
    expect(sql).toContain('reopened_by = auth.uid()');
    expect(sql).toContain('FINANCIAL_CLOSING_FUTURE_MONTH');
    expect(sql).toContain('FINANCIAL_CLOSING_EMPTY_MONTH');
    expect(sql).toContain('FINANCIAL_CLOSING_STALE_TOTALS');
    expect(sql).toContain('FINANCIAL_CLOSING_NOT_CLOSED');
  });

  it('escrita direta e exclusão do fechamento são revogadas', () => {
    expect(sql).toContain('revoke insert, update, delete on table public.financial_month_closings');
    expect(sql).toContain('financial_month_closings_owner_read_own_barbershop');
    expect(sql).toContain('month_closing_deleted');
  });

  it('vale, pagamento, fechamento e conclusão usam a mesma trava do mês', () => {
    const locks = sql.match(/private\.financial_month_lock\(/g) ?? [];
    // definição não conta: criar/estornar vale, registrar/estornar
    // pagamento, fechar, reabrir e o gatilho de conclusão.
    expect(locks.length).toBeGreaterThanOrEqual(7);
    expect(sql).toContain('financial_records_month_closed_guard');
    expect(sql).toContain("message = 'FINANCIAL_MONTH_CLOSED'");
  });

  it('idempotência do vale recusa payload diferente com a mesma chave', () => {
    expect(sql).toContain('BARBER_ADVANCE_IDEMPOTENCY_CONFLICT');
  });
});
