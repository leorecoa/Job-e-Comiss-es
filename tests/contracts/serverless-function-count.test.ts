import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Plano Hobby da Vercel: no máximo 12 Serverless Functions por deploy.
// Arquivos _*.ts em api/ são módulos de apoio e não viram função; cada
// grupo de endpoints é despachado por um único [...path].ts.
const listFunctions = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listFunctions(full);
    return entry.name.endsWith('.ts') && !entry.name.startsWith('_') ? [full] : [];
  });

describe('serverless function count (Vercel Hobby)', () => {
  it('keeps at most 10 functions, with headroom under the 12 limit', () => {
    const functions = listFunctions(resolve(process.cwd(), 'api'));
    expect(functions.length).toBeLessThanOrEqual(10);
  });
});
