import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Diagnóstico de CI: expõe o erro dos fluxos críticos como anotação do
// GitHub Actions, já que o log completo exige autenticação para leitura.
export default function globalTeardown() {
  const root = join(process.cwd(), 'test-results');
  if (!existsSync(root)) return;
  for (const entry of readdirSync(root)) {
    const context = join(root, entry, 'error-context.md');
    if (!existsSync(context)) continue;
    const text = readFileSync(context, 'utf8').slice(0, 1800).replace(/\r?\n/g, '%0A');
    console.log(`::error title=E2E ${entry}::${text}`);
  }
}
