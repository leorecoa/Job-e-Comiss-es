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

const sql081 = readFileSync(
  new URL(
    '../../supabase/migrations/20260809008100_validacao_completa_retrato_fechamento.sql',
    import.meta.url
  ),
  'utf8'
);

describe('migração 081: validação completa do retrato do fechamento', () => {
  it('confere forma exata, linhas, todos os totais e históricos', () => {
    expect(sql081).toContain('financial_closing_snapshot_well_formed');
    expect(sql081).toContain('FINANCIAL_CLOSING_INVALID_SNAPSHOT');
    expect(sql081).toContain('FINANCIAL_CLOSING_STALE_TOTALS');
    expect(sql081).toContain("'paymentsHistory', 'periodMonth', 'rows', 'totals', 'valesHistory'");
    expect(sql081).toContain('official_by_name');
    expect(sql081).toContain('official_payment_history');
    expect(sql081).toContain('official_vale_history');
    expect(sql081).toContain('snapshot_totals');
  });

  it('registra preparada e não aplicada, com degradação segura', () => {
    expect(sql081).toContain('001-080');
    expect(sql081).toContain('autorização explícita, depois de backup lógico');
    expect(sql081).toContain('nunca sucesso falso');
    expect(sql081).not.toContain('drop table');
  });

  it('mantém trava do mês, fechamento repetido e privilégios', () => {
    expect(sql081).toContain('private.financial_month_lock');
    expect(sql081).toContain('FINANCIAL_CLOSING_FUTURE_MONTH');
    expect(sql081).toContain('FINANCIAL_CLOSING_EMPTY_MONTH');
    expect(sql081).toContain(
      "revoke all on function public.close_financial_month(text, jsonb)"
    );
    expect(sql081).toContain(
      "grant execute on function public.close_financial_month(text, jsonb)"
    );
  });
});
