#!/usr/bin/env node
// Ensaio de restauração do backup manual em JSON (formato praticado antes
// de cada migração): valida o arquivo e, fora do modo --validate-only,
// restaura as tabelas em um PostgreSQL descartável e confere contagens,
// integridade referencial e o resumo (digest) dos valores restaurados.
//
// Trava de destino: só aceita host local ou o serviço descartável da CI
// (localhost, 127.0.0.1, ::1, postgres). Qualquer outro host — incluindo
// Supabase remoto — é recusado antes de conectar. Este script nunca
// restaura em produção e nunca imprime valores das linhas, só contagens.
//
// Uso:
//   node scripts/backup-restore-rehearsal.mjs <backup.json> --validate-only
//   RESTORE_REHEARSAL_DATABASE_URL=postgres://... \
//     node scripts/backup-restore-rehearsal.mjs <backup.json>
//   node scripts/backup-restore-rehearsal.mjs <backup.json> --disposable-local
//     (sobe um PostgreSQL temporário só em socket local, restaura,
//     confere, encerra e apaga; é o modo executado pelo contrato na CI)
//
// Limite honesto: as colunas são restauradas como texto JSON para provar
// que o arquivo está íntegro e completo; o esquema real (tipos, RLS,
// funções) vem das migrações versionadas, e Auth/Storage físicos seguem
// o runbook em docs/supabase-backup-recovery-runbook.md.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ALLOWED_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "postgres"]);
const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

// Relações conhecidas do esquema público: [tabela, coluna, tabela destino].
// Só são conferidas quando as duas tabelas existem no backup.
const RELATIONS = [
  ["barbers", "barbershop_id", "barbershops"],
  ["profiles", "barbershop_id", "barbershops"],
  ["profiles", "barber_id", "barbers"],
  ["services", "barbershop_id", "barbershops"],
  ["appointments", "barbershop_id", "barbershops"],
  ["appointments", "barber_id", "barbers"],
  ["appointments", "service_id", "services"],
  ["appointments", "financial_record_id", "financial_records"],
  ["financial_records", "appointment_id", "appointments"],
  ["financial_records", "barber_id", "barbers"],
  ["financial_records", "barbershop_id", "barbershops"],
  ["financial_records", "service_id", "services"],
  ["loyalty_cards", "barbershop_id", "barbershops"],
  ["loyalty_programs", "barbershop_id", "barbershops"],
  ["loyalty_stamp_events", "card_id", "loyalty_cards"],
  ["loyalty_stamp_events", "barbershop_id", "barbershops"],
  ["tenant_subscriptions", "barbershop_id", "barbershops"],
  ["billing_charges", "barbershop_id", "barbershops"],
  ["billing_webhook_events", "barbershop_id", "barbershops"],
  ["team_invitations", "barbershop_id", "barbershops"],
  ["team_invitations", "barber_id", "barbers"],
];

const fail = (message) => {
  console.error(`✖ ${message}`);
  process.exit(1);
};

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function validateBackup(backup) {
  if (!isPlainObject(backup)) fail("Backup não é um objeto JSON.");
  for (const key of ["tables", "columns", "counts"]) {
    if (!isPlainObject(backup[key])) fail(`Backup sem o objeto "${key}".`);
  }
  const tables = Object.keys(backup.tables);
  if (tables.length === 0) fail("Backup sem nenhuma tabela.");
  let totalRows = 0;
  for (const table of tables) {
    if (!IDENTIFIER.test(table)) fail(`Nome de tabela inválido: ${table}`);
    const rows = backup.tables[table];
    const columns = backup.columns[table];
    if (!Array.isArray(rows)) fail(`Tabela ${table}: linhas não são uma lista.`);
    if (!Array.isArray(columns) || columns.some((c) => !IDENTIFIER.test(c))) {
      fail(`Tabela ${table}: lista de colunas ausente ou inválida.`);
    }
    if (backup.counts[table] !== rows.length) {
      fail(
        `Tabela ${table}: contagem registrada (${backup.counts[table]}) ` +
          `difere das linhas do arquivo (${rows.length}).`,
      );
    }
    const seenIds = new Set();
    for (const row of rows) {
      if (!isPlainObject(row)) fail(`Tabela ${table}: linha não é um objeto.`);
      const keys = Object.keys(row).sort();
      if (JSON.stringify(keys) !== JSON.stringify([...columns].sort())) {
        fail(`Tabela ${table}: linha com colunas divergentes do manifesto.`);
      }
      if ("id" in row && row.id !== null) {
        if (seenIds.has(row.id)) fail(`Tabela ${table}: id duplicado no backup.`);
        seenIds.add(row.id);
      }
    }
    totalRows += rows.length;
  }
  for (const [table, column, target] of RELATIONS) {
    if (!backup.tables[table] || !backup.tables[target]) continue;
    const targetIds = new Set(
      backup.tables[target].map((row) => row.id).filter((id) => id != null),
    );
    const orphans = backup.tables[table].filter(
      (row) => row[column] != null && !targetIds.has(row[column]),
    ).length;
    if (orphans > 0) {
      fail(
        `Integridade: ${orphans} linha(s) de ${table}.${column} sem ` +
          `correspondência em ${target}.`,
      );
    }
  }
  return { tables: tables.length, totalRows };
}

// Resumo canônico dos valores de uma tabela, replicável no PostgreSQL:
// cada valor vira "tamanho:json" (nulo vira "-1:"), colunas unidas por
// "|", linhas ordenadas e unidas por quebra de linha, md5 do conjunto.
function expectedDigest(backup, table) {
  const columns = backup.columns[table];
  const lines = backup.tables[table].map((row) =>
    columns
      .map((column) => {
        if (row[column] === null || row[column] === undefined) return "-1:";
        const text = JSON.stringify(row[column]);
        return `${[...text].length}:${text}`;
      })
      .join("|"),
  );
  lines.sort();
  return createHash("md5").update(lines.join("\n"), "utf8").digest("hex");
}

const quoteIdent = (name) => `"${name}"`;
const quoteLiteral = (text) => `'${text.replaceAll("'", "''")}'`;

function buildRestoreSql(backup) {
  const statements = [
    "DROP SCHEMA IF EXISTS restore_rehearsal CASCADE;",
    "CREATE SCHEMA restore_rehearsal;",
  ];
  for (const table of Object.keys(backup.tables)) {
    const columns = backup.columns[table];
    const definitions = columns.map((c) => `${quoteIdent(c)} text`).join(", ");
    statements.push(
      `CREATE TABLE restore_rehearsal.${quoteIdent(table)} (${definitions});`,
    );
    for (const row of backup.tables[table]) {
      const values = columns
        .map((column) =>
          row[column] === null || row[column] === undefined
            ? "NULL"
            : quoteLiteral(JSON.stringify(row[column])),
        )
        .join(", ");
      statements.push(
        `INSERT INTO restore_rehearsal.${quoteIdent(table)} VALUES (${values});`,
      );
    }
  }
  return statements.join("\n") + "\n";
}

function buildDigestQuery(backup, table) {
  const parts = backup.columns[table].map(
    (column) =>
      `(CASE WHEN ${quoteIdent(column)} IS NULL THEN '-1:' ` +
      `ELSE length(${quoteIdent(column)}) || ':' || ${quoteIdent(column)} END)`,
  );
  const joined = `concat_ws('|', ${parts.join(", ")})`;
  return (
    `SELECT count(*) || ' ' || md5(coalesce(string_agg(${joined}, ` +
    `E'\\n' ORDER BY ${joined}), '')) ` +
    `FROM restore_rehearsal.${quoteIdent(table)};`
  );
}

function runPsql(databaseUrl, args, label) {
  const result = spawnSync(
    "psql",
    ["--no-psqlrc", "--variable", "ON_ERROR_STOP=1", "--dbname", databaseUrl, ...args],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  if (result.error) fail(`${label}: psql indisponível (${result.error.message}).`);
  if (result.status !== 0) {
    const detail = (result.stderr || "").trim().split("\n").slice(-3).join(" ");
    const hint = detail.includes("cannot be run as root")
      ? " Execute como usuário sem privilégios (o PostgreSQL recusa root)."
      : "";
    fail(`${label} falhou. ${detail}${hint}`);
  }
  return result.stdout;
}

function assertDisposableTarget(databaseUrl) {
  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    fail("RESTORE_REHEARSAL_DATABASE_URL não é uma URL válida.");
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    fail(
      `Destino recusado: host "${host}" não é local nem o serviço ` +
        "descartável da CI. O ensaio nunca restaura em banco remoto.",
    );
  }
  return host;
}

function main() {
  const [backupPath, ...flags] = process.argv.slice(2);
  if (!backupPath) {
    fail("Uso: backup-restore-rehearsal.mjs <backup.json> [--validate-only]");
  }
  const validateOnly = flags.includes("--validate-only");
  const raw = readFileSync(backupPath);
  let backup;
  try {
    backup = JSON.parse(raw.toString("utf8"));
  } catch {
    fail("Arquivo de backup não é JSON válido.");
  }
  const { tables, totalRows } = validateBackup(backup);
  const fileHash = createHash("sha256").update(raw).digest("hex");
  console.log(
    `Backup válido: ${tables} tabelas, ${totalRows} linhas, ` +
      `sha256 ${fileHash}.`,
  );
  if (validateOnly) {
    console.log("✔ Validação concluída (--validate-only): nenhum banco tocado.");
    return;
  }
  if (flags.includes("--disposable-local")) {
    withDisposableCluster((databaseUrl) => restoreAndVerify(backup, databaseUrl));
    console.log(
      `✔ Ensaio concluído em PostgreSQL descartável local: ${tables} tabelas ` +
        `e ${totalRows} linhas restauradas e conferidas.`,
    );
    return;
  }
  const databaseUrl = (process.env.RESTORE_REHEARSAL_DATABASE_URL || "").trim();
  if (!databaseUrl) {
    fail(
      "Defina RESTORE_REHEARSAL_DATABASE_URL apontando para um PostgreSQL " +
        "descartável local, use --disposable-local ou --validate-only.",
    );
  }
  const host = assertDisposableTarget(databaseUrl);
  restoreAndVerify(backup, databaseUrl);
  console.log(
    `✔ Ensaio concluído em destino descartável (${host}): ${tables} tabelas ` +
      `e ${totalRows} linhas restauradas e conferidas.`,
  );
}

function restoreAndVerify(backup, databaseUrl) {
  const workDir = mkdtempSync(join(tmpdir(), "restore-rehearsal-"));
  try {
    const sqlPath = join(workDir, "restore.sql");
    writeFileSync(sqlPath, buildRestoreSql(backup));
    runPsql(
      databaseUrl,
      ["--single-transaction", "--quiet", "--file", sqlPath],
      "Restauração no banco descartável",
    );
    for (const table of Object.keys(backup.tables)) {
      const output = runPsql(
        databaseUrl,
        ["--tuples-only", "--no-align", "--command", buildDigestQuery(backup, table)],
        `Conferência da tabela ${table}`,
      ).trim();
      const [count, digest] = output.split(" ");
      if (Number(count) !== backup.counts[table]) {
        fail(
          `Tabela ${table}: restauradas ${count} linhas, ` +
            `esperadas ${backup.counts[table]}.`,
        );
      }
      if (digest !== expectedDigest(backup, table)) {
        fail(`Tabela ${table}: valores restaurados divergem do backup.`);
      }
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

// Localiza os binários do PostgreSQL no PATH ou na instalação padrão do
// Ubuntu (/usr/lib/postgresql/<versão>/bin), como na imagem da CI.
function postgresBinDir() {
  // Binários reais primeiro: wrappers de distribuição no PATH podem
  // exigir nome de cluster e não servem para cluster temporário.
  const candidates = [];
  if (process.env.PGBIN) candidates.push(process.env.PGBIN);
  for (const base of ["/usr/lib/postgresql", "/usr/pgsql", "/opt/homebrew/opt"]) {
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base).sort().reverse()) {
      candidates.push(join(base, entry, "bin"));
    }
  }
  const pgConfig = spawnSync("pg_config", ["--bindir"], { encoding: "utf8" });
  if (pgConfig.status === 0 && pgConfig.stdout.trim()) {
    candidates.push(pgConfig.stdout.trim());
  }
  const fromPath = spawnSync("sh", ["-c", "command -v initdb"], {
    encoding: "utf8",
  });
  if (fromPath.status === 0 && fromPath.stdout.trim()) {
    candidates.push(fromPath.stdout.trim().replace(/\/initdb$/, ""));
  }
  return candidates.find((dir) => existsSync(join(dir, "initdb"))) || null;
}

function runBin(binDir, name, args, label) {
  const result = spawnSync(join(binDir, name), args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    const detail = (result.stderr || result.error?.message || "")
      .trim().split("\n").slice(-2).join(" ");
    const hint = detail.includes("cannot be run as root")
      ? " Execute como usuário sem privilégios (o PostgreSQL recusa root)."
      : "";
    fail(`${label} falhou. ${detail}${hint}`);
  }
  return result.stdout;
}

// Sobe um cluster temporário ouvindo só em socket local (sem rede),
// entrega a URL ao ensaio e sempre encerra e apaga o diretório.
function withDisposableCluster(run) {
  const binDir = postgresBinDir();
  if (!binDir) {
    console.error(
      "FAIL backup-restauracao: PostgreSQL local não encontrado " +
        "(procurado em PGBIN, /usr/lib/postgresql, pg_config e PATH); " +
        "instale o PostgreSQL ou use --validate-only.",
    );
    process.exit(2);
  }
  process.env.PATH = `${binDir}:${process.env.PATH || ""}`;
  const root = mkdtempSync(join(tmpdir(), "restore-rehearsal-pg-"));
  const dataDir = join(root, "data");
  const socketDir = join(root, "sock");
  mkdirSync(socketDir);
  const port = 55432 + (process.pid % 500);
  let started = false;
  try {
    runBin(binDir, "initdb", ["-D", dataDir, "-U", "rehearsal",
      "--auth=trust", "--encoding=UTF8", "--no-locale"],
      "Inicialização do PostgreSQL descartável");
    runBin(binDir, "pg_ctl", [
      "-D", dataDir, "-l", join(root, "server.log"),
      "-o", `-k ${socketDir} -p ${port} -c listen_addresses=''`,
      "-w", "-t", "30", "start",
    ], "Partida do PostgreSQL descartável");
    started = true;
    runBin(binDir, "createdb", ["-h", socketDir, "-p", String(port),
      "-U", "rehearsal", "rehearsal"], "Criação do banco descartável");
    run(`postgres://rehearsal@localhost:${port}/rehearsal?host=${socketDir}`);
  } finally {
    if (started) {
      spawnSync(join(binDir, "pg_ctl"),
        ["-D", dataDir, "stop", "-m", "immediate"], { encoding: "utf8" });
    }
    rmSync(root, { recursive: true, force: true });
  }
}

main();
