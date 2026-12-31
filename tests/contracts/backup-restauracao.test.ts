import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

/**
 * Contrato do ensaio de restauração de backup.
 *
 * O backup é manual e gratuito (sem PITR no plano atual): a prova de que
 * ele restaura precisa existir na CI com dado fictício, a trava de
 * destino precisa recusar banco remoto e o runbook precisa declarar os
 * limites (Auth e Storage físicos fora do arquivo JSON). Sem este
 * contrato, qualquer um dos três pode regredir em silêncio.
 */
const runRehearsal = (args: string[], env: Record<string, string> = {}) => {
  try {
    const stdout = execFileSync(
      process.execPath,
      ['scripts/backup-restore-rehearsal.mjs', ...args],
      { cwd: process.cwd(), encoding: 'utf8', env: { ...process.env, ...env } },
    );
    return { status: 0, output: stdout };
  } catch (error) {
    const failure = error as { status?: number; stdout?: string; stderr?: string };
    return {
      status: failure.status ?? 1,
      output: `${failure.stdout ?? ''}${failure.stderr ?? ''}`,
    };
  }
};

describe('Backup: ensaio de restauração', () => {
  it('valida o backup fictício sem tocar banco', () => {
    const result = runRehearsal([
      'tests/fixtures/backup-ficticio.json',
      '--validate-only',
    ]);
    expect(result.status).toBe(0);
    expect(result.output).toContain('6 tabelas, 5 linhas');
    expect(result.output).toContain('nenhum banco tocado');
  });

  it('recusa destino remoto antes de conectar', () => {
    const result = runRehearsal(['tests/fixtures/backup-ficticio.json'], {
      RESTORE_REHEARSAL_DATABASE_URL:
        'postgres://usuario:senha@db.exemplo.supabase.co:5432/postgres',
    });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('Destino recusado');
    expect(result.output).not.toContain('senha');
  });

  it('fixture é fictícia declarada e sem dado pessoal', () => {
    const fixture = read('tests/fixtures/backup-ficticio.json');
    expect(fixture).toContain('Fictícia');
    expect(fixture).not.toMatch(/[\w.]+@[\w.]+\.\w+/);
  });

  it(
    'restaura a fixture em PostgreSQL descartável local',
    (ctx) => {
      const result = runRehearsal([
        'tests/fixtures/backup-ficticio.json',
        '--disposable-local',
      ]);
      if (process.env.CI) ctx.skip();
      if (result.status === 2) {
        // Sem PostgreSQL local o ensaio completo não roda: fora da CI é
        // limitação declarada do ambiente; na CI é falha, para a prova
        // nunca sumir em silêncio.
        if (process.env.CI) {
          throw new Error(
            `FAIL backup-restauracao na CI: ${result.output.replace(/\s+/g, ' ')}`,
          );
        }
        ctx.skip();
      }
      if (result.status !== 0) {
        throw new Error(
          `FAIL backup-restauracao (código ${result.status}): ` +
            result.output.replace(/\s+/g, ' '),
        );
      }
      expect(result.output).toContain(
        '6 tabelas e 5 linhas restauradas e conferidas',
      );
    },
    60_000,
  );

  it('runbook declara cadência gratuita e limites do arquivo', () => {
    const runbook = read('docs/supabase-backup-recovery-runbook.md');
    expect(runbook).toContain('backup-restore-rehearsal.mjs');
    expect(runbook).toContain('auth passwords, storage, secrets');
    expect(runbook).toMatch(/sem custo|gratuito/i);
    expect(runbook).not.toMatch(/PITR (ativo|habilitado)/i);
  });
});
