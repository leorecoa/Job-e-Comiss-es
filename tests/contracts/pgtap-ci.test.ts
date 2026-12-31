import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf8');

/**
 * Portão de banco: migrações e testes SQL (pgTAP) rodam na CI.
 *
 * O job de verificação existente executa este contrato, que sobe um
 * PostgreSQL descartável local, aplica o bootstrap mínimo da
 * plataforma Supabase, todas as migrações e o seed fictício, e roda
 * cada arquivo de supabase/tests/ conferindo a saída TAP. PR com
 * migração ou teste SQL quebrado falha aqui e não mergeia.
 *
 * Fora da CI, sem PostgreSQL ou sem a extensão pgTAP o ensaio é
 * limitação declarada do ambiente (código 2) e o contrato pula; na
 * CI é falha, para o portão nunca sumir em silêncio.
 */
describe('Banco: testes SQL pgTAP no portão da CI', () => {
  it(
    'aplica migrações e roda todos os testes SQL em PostgreSQL descartável',
    (ctx) => {
      let status = 0;
      let output = '';
      try {
        output = execFileSync(
          process.execPath,
          ['scripts/test-db-disposable.mjs'],
          {
            cwd: process.cwd(),
            encoding: 'utf8',
            env: process.env,
            timeout: 280_000,
            maxBuffer: 64 * 1024 * 1024,
          },
        );
      } catch (error) {
        const failure = error as {
          status?: number;
          stdout?: string;
          stderr?: string;
        };
        status = failure.status ?? 1;
        output = `${failure.stdout ?? ''}${failure.stderr ?? ''}`;
      }
      if (status === 2 && !process.env.CI) {
        ctx.skip();
      }
      if (status !== 0) {
        throw new Error(
          `FAIL pgtap-ci (código ${status}):\n` +
            output
              .split('\n')
              .filter((line) => /^(FAIL|pgTAP|  )/.test(line))
              .slice(0, 60)
              .join('\n'),
        );
      }
      const testFiles = readdirSync(
        resolve(process.cwd(), 'supabase/tests'),
      ).filter((name) => name.endsWith('.sql')).length;
      expect(output).toContain(`${testFiles} arquivos`);
      expect(output).toContain('0 arquivo(s) com falha');
      expect(output).not.toContain('FAIL ');
    },
    300_000,
  );

  it('script do portão está registrado e documentado', () => {
    const pkg = JSON.parse(read('package.json')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts['test:db:descartavel']).toBe(
      'node scripts/test-db-disposable.mjs',
    );
    const docs = read('docs/supabase-local-development.md');
    expect(docs).toContain('test:db:descartavel');
    expect(docs).toContain('pgtap-ci.test.ts');
  });
});
