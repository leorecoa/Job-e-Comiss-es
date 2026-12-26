#!/usr/bin/env node
// Validação portável (Linux, macOS e Windows): testes, typecheck, build e
// auditoria de dependências. Substitui a dependência de PowerShell do
// `npm run validate`; o scripts/check.ps1 continua disponível como opcional.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";

const allSteps = [
  ["testes", ["run", "test"]],
  ["typecheck", ["run", "typecheck"]],
  ["build", ["run", "build"]],
  ["auditoria de dependências", ["audit", "--audit-level=moderate"]],
];
// `npm run check` usa --sem-auditoria porque a CI audita em etapa própria.
const steps = process.argv.includes("--sem-auditoria")
  ? allSteps.filter(([label]) => label !== "auditoria de dependências")
  : allSteps;

if (process.argv.includes("--dry-run")) {
  for (const [label, args] of steps) console.log(`${label}: npm ${args.join(" ")}`);
  process.exit(0);
}

for (const [label, args] of steps) {
  console.log(`\n▶ ${label}: npm ${args.join(" ")}`);
  const result = spawnSync(npm, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (result.error) {
    console.error(`✖ Falha ao executar ${label}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`✖ ${label} falhou (código ${result.status ?? "desconhecido"}).`);
    // Na CI, nomeia a etapa que falhou como anotação visível no PR, sem
    // precisar abrir o log completo da execução.
    if (process.env.GITHUB_ACTIONS) {
      console.log(`::error file=package.json,line=1,title=Etapa que falhou::${label}`);
      if (process.env.GITHUB_STEP_SUMMARY) {
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Etapa que falhou: ${label}\n`);
      }
    }
    process.exit(result.status ?? 1);
  }
}

console.log("\n✔ Validação concluída: testes, typecheck, build e auditoria aprovados.");
