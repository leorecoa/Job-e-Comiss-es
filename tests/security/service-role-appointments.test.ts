import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// Etapa 7 — regressão estática: nenhum endpoint em api/** pode voltar a
// inserir direto em `appointments` (nem ler a tabela direto) usando a
// credencial service_role. A criação pública oficial é a RPC
// `create_public_appointment` (security definer, com locks, validações e
// entitlement), chamada pelo proxy em api/public-booking/_create.ts.
// Ver docs/service-role-hardening.md.
const apiRoot = join(process.cwd(), 'api');

const listApiFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return listApiFiles(full);
    return /\.(ts|tsx|js|mjs)$/.test(entry) ? [full] : [];
  });

const apiFiles = listApiFiles(apiRoot).map((full) => ({
  path: relative(process.cwd(), full).replaceAll('\\', '/'),
  text: readFileSync(full, 'utf8')
}));

// Únicos arquivos que podem ler a credencial service_role do ambiente.
// Um endpoint novo que precise dela deve passar por um destes apoios —
// ou atualizar esta lista numa revisão explícita de segurança.
const SERVICE_ROLE_ALLOWLIST = new Set([
  'api/public-booking/_shared.ts',
  'api/billing/_shared.ts'
]);

const DIRECT_APPOINTMENTS_PATTERNS: Array<[string, RegExp]> = [
  ['endpoint REST direto da tabela', /\/rest\/v1\/appointments\b/],
  ['query builder direto na tabela', /\.from\(\s*['"`]appointments['"`]\s*\)/],
  ['INSERT SQL direto', /insert\s+into\s+(public\.)?appointments\b/i],
  ['UPDATE SQL direto', /update\s+(public\.)?appointments\b/i],
  ['DELETE SQL direto', /delete\s+from\s+(public\.)?appointments\b/i]
];

describe('service_role e appointments (etapa 7)', () => {
  it('nenhum endpoint acessa a tabela appointments diretamente', () => {
    const offenders = apiFiles.flatMap(({ path, text }) =>
      DIRECT_APPOINTMENTS_PATTERNS
        .filter(([, pattern]) => pattern.test(text))
        .map(([label]) => `${path}: ${label}`)
    );
    expect(offenders).toEqual([]);
  });

  it('a credencial service_role só é lida nos apoios allowlisted', () => {
    const readers = apiFiles
      .filter(({ text }) => text.includes('SUPABASE_SERVICE_ROLE_KEY'))
      .map(({ path }) => path)
      .sort();
    expect(readers).toEqual([...SERVICE_ROLE_ALLOWLIST].sort());
  });

  it('nenhum endpoint expõe service_role com prefixo de frontend', () => {
    const offenders = apiFiles
      .filter(({ text }) => /VITE_[A-Z_]*SERVICE_ROLE/.test(text))
      .map(({ path }) => path);
    expect(offenders).toEqual([]);
  });

  it('a criação pública continua pela RPC create_public_appointment', () => {
    const create = apiFiles.find(({ path }) => path === 'api/public-booking/_create.ts');
    expect(create).toBeDefined();
    expect(create?.text).toContain("callBookingRpc<string>('create_public_appointment'");
  });
});
