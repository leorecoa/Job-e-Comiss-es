#!/usr/bin/env node
// Testes SQL (pgTAP) em PostgreSQL descartável local, sem Docker,
// sem staging e sem tocar produção.
//
// Sobe um cluster temporário ouvindo só em socket local, aplica o
// bootstrap mínimo da plataforma Supabase
// (scripts/sql/supabase-platform-bootstrap.sql), todas as migrações de
// supabase/migrations/ em ordem, o seed fictício e roda cada arquivo de
// supabase/tests/ conferindo a saída TAP (plano, ok/not ok). Encerra e
// apaga o cluster ao final, mesmo em falha.
//
// É o portão de banco da CI: o contrato
// tests/contracts/pgtap-ci.test.ts executa este script no job de
// verificação existente, então PR com migração ou teste SQL quebrado
// não mergeia. Uso manual: npm run test:db:descartavel [-- --only nome]
//
// Códigos de saída: 0 = tudo verde; 1 = migração/teste falhou;
// 2 = PostgreSQL ou extensão pgTAP indisponível neste ambiente
// (fora da CI o contrato pula; na CI é falha).
//
// pgTAP: a extensão precisa existir na instalação do PostgreSQL. Na CI
// (variável CI presente), se ela faltar, o script instala o pacote
// postgresql-<versão>-pgtap via apt com sudo, como o runner do GitHub
// permite. Fora da CI nada é instalado na máquina de quem roda.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = process.cwd();
const onlyArg = process.argv.indexOf("--only");
const only = onlyArg >= 0 ? process.argv[onlyArg + 1] || "" : "";

function postgresBinDir() {
  // Mesmo critério do ensaio de backup: binários reais primeiro,
  // wrappers de distribuição no PATH podem exigir nome de cluster.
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

const binDir = postgresBinDir();
if (!binDir) {
  console.error(
    "FAIL pgtap-ci: PostgreSQL local não encontrado " +
      "(procurado em PGBIN, /usr/lib/postgresql, pg_config e PATH).",
  );
  process.exit(2);
}

const root = mkdtempSync(join(tmpdir(), "pgtap-ci-pg-"));
const dataDir = join(root, "data");
const socketDir = join(root, "sock");
mkdirSync(socketDir);
const port = 55432 + (process.pid % 500);
let started = false;

function runBin(name, args, label) {
  const result = spawnSync(join(binDir, name), args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    const detail = (result.stderr || result.error?.message || "")
      .trim()
      .split("\n")
      .slice(-2)
      .join(" ");
    const hint = detail.includes("cannot be run as root")
      ? " Execute como usuário sem privilégios (o PostgreSQL recusa root)."
      : "";
    throw new Error(`${label} falhou. ${detail}${hint}`);
  }
  return result.stdout;
}

function psql(args, { singleTransaction = false } = {}) {
  const result = spawnSync(
    join(binDir, "psql"),
    [
      "--no-psqlrc",
      ...(singleTransaction ? ["--single-transaction"] : []),
      "-v",
      "ON_ERROR_STOP=1",
      "-h",
      socketDir,
      "-p",
      String(port),
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-qAt",
      ...args,
    ],
    {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      timeout: 180_000,
      env: {
        ...process.env,
        PGOPTIONS: "-c search_path=public,extensions -c timezone=UTC",
      },
    },
  );
  return {
    status: result.status ?? 1,
    output: `${result.stdout || ""}${result.stderr || ""}`,
  };
}

function psqlFile(path, label, options) {
  const result = psql(["-f", path], options);
  if (result.status !== 0) {
    const detail = result.output.trim().split("\n").slice(-3).join(" ");
    throw new Error(`${label} falhou: ${detail}`);
  }
  return result.output;
}

function psqlCommand(sql, label) {
  const result = psql(["-c", sql], { singleTransaction: true });
  if (result.status !== 0) {
    const detail = result.output.trim().split("\n").slice(-3).join(" ");
    throw new Error(`${label} falhou: ${detail}`);
  }
  return result.output.trim();
}

// A migração 072 restaura a barbearia da validação de cobrança e para
// sem alterar nada se ela não estiver no estado esperado de produção;
// num banco novo esse estado não existe. O portão reproduz o estado
// mínimo esperado antes da 072 e remove a fixture depois das
// migrações, sem editar migração já aplicada. Limite conhecido:
// `supabase db reset` num banco vazio para na 072 pelo mesmo motivo.
const FIXTURE_ID = "cccccccc-cccc-4ccc-8ccc-ccccccccccc3";
const pre072 = `
insert into public.barbershops (id, name, slug, active)
values ('${FIXTURE_ID}', 'Leandro Jessé', 'fixture-072', true);
insert into public.tenant_subscriptions
  (barbershop_id, plan_code, status, cancel_at_period_end, canceled_at,
   cancellation_effective_at)
values ('${FIXTURE_ID}', 'validacao_cobranca', 'active', true, now(),
        now() + interval '30 days');`;
const postMigrations = `
delete from public.tenant_subscriptions where barbershop_id = '${FIXTURE_ID}';
delete from public.barbershops where id = '${FIXTURE_ID}';`;

function installPgtap() {
  const create =
    "create extension if not exists pgtap with schema extensions;" +
    "grant execute on all functions in schema extensions" +
    " to anon, authenticated, service_role;";
  if (psql(["-c", create], { singleTransaction: true }).status === 0) {
    return true;
  }
  if (!process.env.CI || process.platform !== "linux") return false;
  const version = psqlCommand(
    "show server_version_num",
    "Leitura da versão do PostgreSQL",
  );
  const major = Math.floor(Number(version) / 10000);
  const pkg = `postgresql-${major}-pgtap`;
  console.log(`Extensão pgTAP ausente na CI; instalando ${pkg} via apt...`);
  for (const args of [
    ["apt-get", "update", "-qq"],
    ["apt-get", "install", "-y", "-qq", pkg],
  ]) {
    const result = spawnSync("sudo", args, {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      timeout: 300_000,
      env: { ...process.env, DEBIAN_FRONTEND: "noninteractive" },
    });
    if (result.error || result.status !== 0) {
      console.error(
        `FAIL pgtap-ci: sudo ${args.join(" ")} falhou ` +
          `(código ${result.status ?? "desconhecido"}).`,
      );
      return false;
    }
  }
  return psql(["-c", create], { singleTransaction: true }).status === 0;
}

function main() {
  runBin(
    "initdb",
    ["-D", dataDir, "-U", "postgres", "--auth=trust",
     "--encoding=UTF8", "--no-locale"],
    "Inicialização do PostgreSQL descartável",
  );
  runBin(
    "pg_ctl",
    ["-D", dataDir, "-l", join(root, "server.log"),
     "-o", `-k ${socketDir} -p ${port} -c listen_addresses=''`,
     "-w", "-t", "30", "start"],
    "Partida do PostgreSQL descartável",
  );
  started = true;

  psqlFile(
    join(ROOT, "scripts/sql/supabase-platform-bootstrap.sql"),
    "Bootstrap da plataforma Supabase",
    { singleTransaction: true },
  );
  if (!installPgtap()) {
    console.error(
      "FAIL pgtap-ci: extensão pgTAP indisponível neste PostgreSQL. " +
        "Instale o pacote postgresql-<versão>-pgtap ou rode na CI.",
    );
    return 2;
  }

  const migrations = readdirSync(join(ROOT, "supabase/migrations"))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const name of migrations) {
    if (name.includes("07200")) {
      psqlCommand(pre072, "Fixture do estado esperado pela migração 072");
    }
    psqlFile(
      join(ROOT, "supabase/migrations", name),
      `Migração ${name}`,
      { singleTransaction: true },
    );
  }
  psqlCommand(postMigrations, "Remoção da fixture da migração 072");
  psqlFile(join(ROOT, "supabase/seed.sql"), "Seed fictício", {
    singleTransaction: true,
  });
  console.log(
    `${migrations.length} migrações aplicadas e seed fictício carregado.`,
  );

  const tests = readdirSync(join(ROOT, "supabase/tests"))
    .filter((name) => name.endsWith(".sql"))
    .filter((name) => !only || name.includes(only))
    .sort();
  if (tests.length === 0) {
    throw new Error("Nenhum arquivo de teste SQL encontrado.");
  }

  let failedFiles = 0;
  let totalAssertions = 0;
  for (const name of tests) {
    const result = psql(["-f", join(ROOT, "supabase/tests", name)]);
    const lines = result.output.split("\n");
    const ok = lines.filter((line) => /^ok \d+/.test(line)).length;
    const notOk = lines.filter((line) => /^not ok \d+/.test(line));
    const plans = lines
      .map((line) => line.match(/^1\.\.(\d+)$/))
      .filter(Boolean)
      .map((match) => Number(match[1]));
    // Arquivos com no_plan() não imprimem o plano; o finish() do
    // pgTAP ainda diagnostica divergência, conferida abaixo.
    const planned = plans.length
      ? plans[plans.length - 1]
      : ok + notOk.length;
    totalAssertions += ok + notOk.length;
    const failed =
      result.status !== 0 ||
      notOk.length > 0 ||
      ok + notOk.length !== planned ||
      result.output.includes("Looks like you planned");
    if (failed) {
      failedFiles += 1;
      console.log(
        `FAIL ${name}: ${ok} ok, ${notOk.length} not ok, ` +
          `plano ${planned ?? "ausente"}, código ${result.status}`,
      );
      for (const line of lines) {
        if (/^not ok|^# |ERROR|Looks like/.test(line)) {
          console.log(`  ${line}`);
        }
      }
    } else {
      console.log(`PASS ${name}: ${ok} asserções`);
    }
  }

  console.log(
    `pgTAP descartável: ${tests.length} arquivos, ` +
      `${totalAssertions} asserções, ${failedFiles} arquivo(s) com falha.`,
  );
  return failedFiles > 0 ? 1 : 0;
}

let exitCode = 0;
try {
  exitCode = main();
} catch (error) {
  console.error(`FAIL pgtap-ci: ${error.message}`);
  exitCode = 1;
} finally {
  if (started) {
    spawnSync(join(binDir, "pg_ctl"), ["-D", dataDir, "stop", "-m", "immediate"], {
      encoding: "utf8",
    });
  }
  rmSync(root, { recursive: true, force: true });
}
process.exit(exitCode);
