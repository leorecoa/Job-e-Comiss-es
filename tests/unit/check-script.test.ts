import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Prova no CI (Linux) que o `npm run validate` é portável: o script Node
// executa sem PowerShell e cobre testes, typecheck, build e auditoria.
describe('scripts/check.mjs (npm run validate portável)', () => {
  it('executa em Node e lista todas as etapas', () => {
    const output = execFileSync(process.execPath, ['scripts/check.mjs', '--dry-run'], {
      encoding: 'utf8'
    });
    expect(output).toContain('testes: npm run test');
    expect(output).toContain('typecheck: npm run typecheck');
    expect(output).toContain('build: npm run build');
    expect(output).toContain('auditoria de dependências: npm audit --audit-level=moderate');
  });

  it('package.json não depende de PowerShell para validar', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      license?: string;
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.validate).toBe('node scripts/check.mjs');
    expect(pkg.scripts.validate).not.toContain('powershell');
    expect(pkg.license).toBe('UNLICENSED');
  });
});
