#!/usr/bin/env node
// Aviso de tamanho de arquivo: nenhum arquivo de tela/componente/hook deve
// passar de 400 linhas sem justificativa registrada. Modo aviso: lista os
// arquivos acima do teto e sai com sucesso, para a quebra ser planejada em
// frentes pequenas em vez de travar entregas. Testes ficam fora do teto.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const LIMIT = 400;
const ROOTS = ['App.tsx', 'src', 'components', 'hooks', 'services', 'utils', 'lib', 'api'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'test-results', 'playwright-report']);

function collect(path, out) {
  const stat = statSync(path);
  if (stat.isFile()) {
    if (/\.(ts|tsx)$/.test(path)) out.push(path);
    return;
  }
  for (const entry of readdirSync(path)) {
    if (SKIP_DIRS.has(entry)) continue;
    collect(join(path, entry), out);
  }
}

const files = [];
for (const root of ROOTS) {
  try { collect(root, files); } catch { /* raiz ausente nao e erro */ }
}

const over = files
  .map((file) => ({ file: relative('.', file), lines: readFileSync(file, 'utf8').split('\n').length }))
  .filter(({ lines }) => lines > LIMIT)
  .sort((a, b) => b.lines - a.lines);

if (over.length === 0) {
  console.log(`✔ Nenhum arquivo acima de ${LIMIT} linhas.`);
} else {
  console.log(`⚠ Arquivos acima do teto de ${LIMIT} linhas (quebrar em frentes pequenas ou justificar):`);
  for (const { file, lines } of over) console.log(`  ${lines}\t${file}`);
}
