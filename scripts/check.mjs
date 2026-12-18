#!/usr/bin/env node
// Validação portável (Linux, macOS e Windows): testes, typecheck, build e
// auditoria de dependências. Substitui a dependência de PowerShell do
// `npm run validate`; o scripts/check.ps1 continua disponível como opcional.
import { spawnSync } from "node:child_process";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";

const steps = [
  ["testes", ["run", "test"]],
  ["typecheck", ["run", "typecheck"]],
  ["build", ["run", "build"]],
  ["auditoria de dependências", ["audit", "--audit-level=moderate"]],
];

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
    process.exit(result.status ?? 1);
  }
}

console.log("\n✔ Validação concluída: testes, typecheck, build e auditoria aprovados.");
