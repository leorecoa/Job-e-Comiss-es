import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Etapa 5: `npm run test:db` é opcional e nunca toca produção.
// Sem variáveis de staging ele ignora (código 0); com staging, o plano é
// db push + testes SQL só no staging; ref igual à de produção é recusada.
const runScript = (env: Record<string, string>, args: string[] = ['--dry-run']) =>
  spawnSync(process.execPath, ['scripts/test-db.mjs', ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH || '', ...env }
  });

const stagingEnv = {
  SUPABASE_STAGING_PROJECT_REF: 'stagingrefstagingref',
  SUPABASE_ACCESS_TOKEN: 'token-ficticio',
  SUPABASE_STAGING_DB_PASSWORD: 'senha-ficticia'
};

describe('scripts/test-db.mjs (npm run test:db)', () => {
  it('sem variáveis de staging: ignora sem falhar e sem executar nada', () => {
    const result = runScript({});
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ignorado');
    expect(result.stdout).toContain('SUPABASE_STAGING_PROJECT_REF');
    expect(result.stdout).not.toContain('db push');
  });

  it('com staging: plano é link + db push com seed + testes SQL, sem reset', () => {
    const result = runScript(stagingEnv);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('supabase link --project-ref stagingrefstagingref');
    expect(result.stdout).toContain('supabase db push --linked --include-seed');
    expect(result.stdout).toContain('supabase test db --linked supabase/tests');
    expect(result.stdout).not.toContain('db reset');
    // Segredos nunca aparecem no plano/log.
    expect(result.stdout).not.toContain('token-ficticio');
    expect(result.stdout).not.toContain('senha-ficticia');
  });

  it('ref de staging igual à de produção: recusa e não executa nada', () => {
    const result = runScript({
      ...stagingEnv,
      SUPABASE_PRODUCTION_PROJECT_REF: 'stagingrefstagingref'
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('nunca aplica migrations nem testes em produção');
    expect(result.stdout).not.toContain('db push');
  });

  it('ref inválida: recusa antes de qualquer comando', () => {
    const result = runScript({ ...stagingEnv, SUPABASE_STAGING_PROJECT_REF: 'producao' });
    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain('db push');
  });

  it('package.json expõe test:db apontando para o script', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts['test:db']).toBe('node scripts/test-db.mjs');
    // test:db fica fora do check: o CI normal não depende de staging.
    expect(pkg.scripts.check).not.toContain('test:db');
  });
});
