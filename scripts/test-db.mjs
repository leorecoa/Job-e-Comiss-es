#!/usr/bin/env node
// Teste de integração real do Supabase (etapa 5) — opcional e seguro.
//
// Comportamento:
// - Sem as variáveis de staging, imprime "ignorado" e sai com código 0:
//   o PR não falha e nada é tocado.
// - Com as variáveis de staging, aplica as migrations SOMENTE no projeto
//   de staging dedicado (supabase db push) e roda os testes SQL pgTAP de
//   supabase/tests/ contra ele. Nunca aponta para produção: se a ref de
//   staging for igual à ref de produção informada, recusa e sai com erro.
// - `--local` roda os testes pgTAP contra a stack local (Docker), como já
//   documentado em docs/supabase-local-development.md.
// - `--dry-run` só imprime o plano, sem executar nada (usado nos testes).
//
// Variáveis (detalhes em docs/supabase-local-development.md):
// - SUPABASE_STAGING_PROJECT_REF: ref do projeto de staging (variável, não
//   é segredo).
// - SUPABASE_ACCESS_TOKEN: token de acesso da conta Supabase (segredo).
// - SUPABASE_STAGING_DB_PASSWORD: senha do banco de staging (segredo).
// - SUPABASE_PRODUCTION_PROJECT_REF: ref de produção (opcional, variável);
//   serve só como trava anti-erro — nunca é usada como destino.
import { spawnSync } from "node:child_process";

const REQUIRED = [
  "SUPABASE_STAGING_PROJECT_REF",
  "SUPABASE_ACCESS_TOKEN",
  "SUPABASE_STAGING_DB_PASSWORD",
];

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const local = args.includes("--local");

const env = (name) => (process.env[name] || "").trim();

const run = (label, command, commandArgs, extraEnv = {}) => {
  console.log(`\n▶ ${label}: ${command} ${commandArgs.join(" ")}`);
  if (dryRun) return;
  const result = spawnSync(command, commandArgs, {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...extraEnv },
  });
  if (result.error) {
    console.error(`✖ Falha ao executar ${label}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`✖ ${label} falhou (código ${result.status ?? "desconhecido"}).`);
    process.exit(result.status ?? 1);
  }
};

const npx = process.platform === "win32" ? "npx.cmd" : "npx";

if (local) {
  run("testes SQL locais (pgTAP)", npx, ["supabase", "test", "db", "--local", "supabase/tests"]);
  console.log(dryRun ? "\nPlano impresso (--dry-run): nada foi executado." : "\n✔ Testes SQL locais concluídos.");
  process.exit(0);
}

const missing = REQUIRED.filter((name) => !env(name));
if (missing.length > 0) {
  console.log(
    "Teste de integração do Supabase ignorado: faltam as variáveis de staging " +
      `(${missing.join(", ")}). Nada foi executado e nenhum banco foi tocado. ` +
      "Para ativar, siga docs/supabase-local-development.md."
  );
  process.exit(0);
}

const stagingRef = env("SUPABASE_STAGING_PROJECT_REF");
const productionRef = env("SUPABASE_PRODUCTION_PROJECT_REF");

if (!/^[a-z0-9]{20}$/.test(stagingRef)) {
  console.error(
    "✖ SUPABASE_STAGING_PROJECT_REF não parece uma ref de projeto Supabase " +
      "(20 caracteres minúsculos). Nada foi executado."
  );
  process.exit(1);
}

if (productionRef && productionRef === stagingRef) {
  console.error(
    "✖ Recusado: a ref de staging é igual à ref de produção. " +
      "Este script nunca aplica migrations nem testes em produção."
  );
  process.exit(1);
}

// A senha do banco vai só pelo ambiente do processo filho, nunca pela
// linha de comando nem para o log.
const childEnv = {
  SUPABASE_ACCESS_TOKEN: env("SUPABASE_ACCESS_TOKEN"),
  SUPABASE_DB_PASSWORD: env("SUPABASE_STAGING_DB_PASSWORD"),
};

console.log("Destino: projeto Supabase de staging dedicado (nunca produção).");
run("vincular projeto de staging", npx, ["supabase", "link", "--project-ref", stagingRef], childEnv);
// --include-seed: os testes pgTAP esperam os dois tenants fictícios do
// seed.sql (idempotente). O seed é fictício e só pode ir para staging/local.
run(
  "aplicar migrations no staging",
  npx,
  ["supabase", "db", "push", "--linked", "--include-seed"],
  childEnv
);
run(
  "testes SQL no staging (pgTAP)",
  npx,
  ["supabase", "test", "db", "--linked", "supabase/tests"],
  childEnv
);

console.log(
  dryRun
    ? "\nPlano impresso (--dry-run): nada foi executado."
    : "\n✔ Integração Supabase (staging) concluída: migrations aplicadas e testes SQL aprovados."
);
