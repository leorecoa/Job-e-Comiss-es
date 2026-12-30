import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Migração 070: equipe desativada não lê selos, link novo de cliente
 * existente exige confirmação no servidor e desfazer usa ajuste.
 */
const migration = readFileSync(
  'supabase/migrations/20260809007000_fidelidade_equipe_ativa.sql',
  'utf8'
);
const repository = readFileSync('services/loyaltyRepository.ts', 'utf8');

describe('contrato: fidelidade com equipe ativa', () => {
  it('leitura das três tabelas exige membro ativo', () => {
    expect(migration).toContain('current_user_active_barbershop_id');
    expect(migration).toContain('p.active = true');
    expect(migration.match(/current_user_active_barbershop_id\(\)/g)?.length)
      .toBeGreaterThanOrEqual(3);
  });

  it('cliente existente sem confirmação não troca token', () => {
    expect(migration).toContain('LOYALTY_CARD_EXISTS');
    expect(migration).toContain('p_replace_existing');
    expect(repository).toContain('p_replace_existing: replaceExisting');
  });

  it('desfazer grava ajuste sem apagar o livro', () => {
    expect(migration).toContain('undo_last_loyalty_stamp');
    expect(migration).toContain("'adjust', -v_last.stamps");
    expect(migration).not.toMatch(/delete from public\.loyalty/i);
  });
});
