import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Auditoria final de segurança e produção (fase 7) — testes negativos
 * consolidados das fases 2–6.
 *
 * Estes testes travam o contrato que impede vazamento entre barbearias e
 * escalada de papel nas superfícies novas (migrações 046–050 e endpoints
 * /api/admin, /api/support, /api/billing, /api/invitations):
 *
 * - usuário da barbearia A não lê nem escreve dados da barbearia B
 *   (RLS por barbershop_id nas tabelas novas; RPCs só do servidor);
 * - suporte não enxerga financeiro/comissões da barbearia;
 * - dono/barbeiro comum não vira admin nem suporte (401/403 sem dado);
 * - anônimo não recebe dado nenhum (sem grant para anon, sessão exigida);
 * - webhook falha fechado, compara token em tempo constante e não loga
 *   payload, token nem dado pessoal;
 * - segredo de servidor nunca leva prefixo VITE_ nem valor no repositório.
 *
 * O isolamento em tempo de execução continua provado pelos pgTAP em
 * supabase/tests/ (tenant_isolation, platform_admin, platform_support,
 * billing_webhook_robustness), executados com `npm run test:db` contra
 * banco local/staging — fora da CI atual (ver docs/checklist-producao.md,
 * seção "Riscos restantes").
 */

const read = (path: string) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const migrations = {
  webhook: read('supabase/migrations/20260809004600_billing_webhook_robustness.sql'),
  admin: read('supabase/migrations/20260809004700_platform_super_admin.sql'),
  support: read('supabase/migrations/20260809004800_platform_support.sql'),
  invitation: read('supabase/migrations/20260809004900_invitation_email_context.sql'),
  queue: read('supabase/migrations/20260809005000_message_queue_and_financial_closing.sql')
};

describe('fase 7 — RPCs novas só executam no servidor (service_role)', () => {
  it('nenhuma migração 046–050 concede grant para anon', () => {
    for (const sql of Object.values(migrations)) {
      expect(sql).not.toMatch(/grant[^;]*\bto\s+anon\b/);
      expect(sql).not.toMatch(/grant[^;]*,\s*anon\b/);
    }
  });

  it('RPCs de cobrança, admin, suporte e convite não são executáveis pelo navegador', () => {
    for (const sql of [migrations.webhook, migrations.admin, migrations.support, migrations.invitation]) {
      expect(sql).not.toMatch(/grant execute[^;]*\bto\s+(anon|authenticated|public)\b/);
      expect(sql).toMatch(/revoke all on function[^;]*from public, anon, authenticated/);
      expect(sql).toContain('to service_role');
    }
  });

  it('toda função security definer nova fixa o search_path', () => {
    for (const sql of Object.values(migrations)) {
      const code = sql.replace(/^--.*$/gm, '');
      const definers = code.match(/security definer/g) ?? [];
      const pinned = sql.match(/set search_path = pg_catalog/g) ?? [];
      expect(pinned.length).toBeGreaterThanOrEqual(definers.length);
    }
  });
});

describe('fase 7 — isolamento entre barbearias nas tabelas novas', () => {
  it('tabelas de plataforma têm RLS ligada e nenhum CRUD direto do cliente', () => {
    for (const table of ['platform_admins', 'platform_admin_audit_log']) {
      expect(migrations.admin).toContain(`alter table public.${table} enable row level security`);
    }
    expect(migrations.support).toContain(
      'alter table public.platform_support_notes enable row level security'
    );
    expect(migrations.admin).not.toMatch(/create policy/);
    expect(migrations.support).not.toMatch(/create policy/);
  });

  it('fila, opt-out, fechamento e auditoria são presos ao barbershop_id da sessão', () => {
    for (const table of [
      'message_dispatches',
      'message_opt_outs',
      'financial_month_closings',
      'financial_audit_log'
    ]) {
      expect(migrations.queue).toContain(`alter table public.${table} enable row level security`);
      expect(migrations.queue).toContain(`revoke all on table public.${table} from anon, authenticated`);
    }
    // Nenhuma política da 050 é aberta: todas amarram tenant e papel.
    const policies = migrations.queue.match(/create policy[\s\S]*?;/g) ?? [];
    expect(policies.length).toBeGreaterThan(0);
    for (const policy of policies) {
      expect(policy).toContain('barbershop_id = private.current_user_barbershop_id()');
      expect(policy).toContain('to authenticated');
      expect(policy).not.toContain('using (true)');
    }
  });

  it('convite por e-mail de outra barbearia é "não encontrado", sem vazar existência', () => {
    expect(migrations.invitation).toContain("p.role = 'owner'");
    expect(migrations.invitation).toContain('p.barbershop_id = v_invitation.barbershop_id');
    expect(migrations.invitation).toContain("'status', 'not_found'");
    // Destinatário vem do banco; o token bruto nunca é retornado.
    expect(migrations.invitation).not.toContain("'token',");
  });
});

describe('fase 7 — RBAC: suporte sem financeiro, dono comum sem admin', () => {
  it('suporte não lê registros financeiros nem comissões da barbearia', () => {
    const supportApi = [
      read('api/support/_support.ts'),
      read('api/support/_overview.ts'),
      read('api/support/_barbershop.ts'),
      read('api/support/_action.ts')
    ].join('\n');
    for (const forbidden of ['financial_records', 'commission', 'financial_month_closings']) {
      expect(migrations.support).not.toContain(forbidden);
      expect(supportApi).not.toContain(forbidden);
    }
  });

  it('endpoints de admin e suporte exigem sessão (401) e papel (403 sem dado)', () => {
    for (const path of [
      'api/admin/_overview-endpoint.ts',
      'api/support/_overview.ts',
      'api/support/_barbershop.ts',
      'api/support/_action.ts'
    ]) {
      const source = read(path);
      expect(source).toContain('401');
      expect(source).toContain('403');
      expect(source).toContain('authenticate');
    }
    for (const path of ['api/admin/_session.ts', 'api/support/_session.ts']) {
      const source = read(path);
      expect(source).toContain('401');
      // A checagem de sessão só devolve o estado do próprio usuário.
      expect(source).toContain('p_user_id: user.id');
    }
  });

  it('cobrança e convite exigem sessão; tenant nunca vem do corpo da requisição', () => {
    for (const path of [
      'api/billing/_subscription.ts',
      'api/billing/_history.ts',
      'api/billing/_health.ts',
      'api/invitations/send-email.ts'
    ]) {
      expect(read(path)).toContain('401');
    }
    // O id usado nas RPCs é o da sessão validada no servidor.
    expect(read('api/billing/_health.ts')).toContain('p_user_id: user.id');
    expect(read('api/invitations/send-email.ts')).toContain('p_actor_id: user.id');
  });
});

describe('fase 7 — webhook, logs e segredos', () => {
  it('webhook falha fechado sem token, compara em tempo constante e não loga payload', () => {
    const webhook = read('api/billing/_webhook.ts');
    const prorationWebhook = read('api/billing/_prorationWebhook.ts');
    expect(webhook).toContain('BILLING_WEBHOOK_UNAVAILABLE');
    expect(webhook).toContain('timingSafeTokenEqual');
    expect(webhook).toContain('BILLING_WEBHOOK_UNAUTHORIZED');
    // Logs permitidos: alertas estruturados da conferência de valor
    // (ausente, leitura indisponível e divergência), metadados do
    // evento não casado, falha ao gravar a cobrança no livro e, no
    // arquivo da diferença proporcional, valor divergente, pendência
    // de reconciliação, falha no livro e falha ao atualizar a
    // recorrência depois da liberação. Nenhum loga
    // payload/token/dado pessoal.
    const logs = [
      ...(webhook.match(/console\.\w+\([\s\S]*?\);/g) ?? []),
      ...(prorationWebhook.match(/console\.\w+\([\s\S]*?\);/g) ?? [])
    ];
    expect(logs).toHaveLength(9);
    expect(logs[0]).toContain('BILLING_WEBHOOK_VALUE_MISSING');
    expect(logs[1]).toContain('BILLING_WEBHOOK_VALUE_CHECK_UNAVAILABLE');
    expect(logs[2]).toContain('BILLING_WEBHOOK_VALUE_MISMATCH');
    expect(logs[3]).toContain('BILLING_WEBHOOK_UNMATCHED');
    expect(logs[4]).toContain('BILLING_CHARGE_RECORD_FAILED');
    expect(logs[5]).toContain('BILLING_PRORATION_VALUE_MISMATCH');
    expect(logs[6]).toContain('BILLING_PRORATION_RECONCILIATION_PENDING');
    expect(logs[7]).toContain('BILLING_CHARGE_RECORD_FAILED');
    expect(logs[8]).toContain('BILLING_PRORATION_PROVIDER_UPDATE_FAILED');
    for (const log of logs) {
      for (const forbidden of ['payload', 'token', 'cpf', 'email', 'body']) {
        expect(log.toLowerCase()).not.toContain(forbidden);
      }
    }
  });

  it('nenhum endpoint registra log além do alerta estruturado do webhook', () => {
    for (const path of [
      'api/admin/_overview.ts',
      'api/admin/_overview-endpoint.ts',
      'api/admin/_session.ts',
      'api/support/_support.ts',
      'api/support/_overview.ts',
      'api/support/_barbershop.ts',
      'api/support/_action.ts',
      'api/support/_session.ts',
      'api/billing/_asaas.ts',
      'api/billing/_shared.ts',
      'api/billing/_subscription.ts',
      'api/billing/_billingTypes.ts',
      'api/billing/_cancellation.ts',
      'api/billing/_planChange.ts',
      'api/billing/_history.ts',
      'api/billing/_health.ts',
      'api/invitations/_email.ts',
      'api/invitations/send-email.ts',
      'api/public-booking/_shared.ts',
      'api/public-booking/_create.ts'
    ]) {
      expect(read(path)).not.toContain('console.');
    }
  });

  it('segredos de servidor não têm prefixo VITE_ nem valor versionado', () => {
    const env = read('.env.example');
    for (const secret of [
      'SUPABASE_SERVICE_ROLE_KEY',
      'TURNSTILE_SECRET_KEY',
      'ASAAS_API_KEY',
      'ASAAS_WEBHOOK_TOKEN',
      'RESEND_API_KEY'
    ]) {
      expect(env).toContain(`${secret}=`);
      expect(env).not.toContain(`VITE_${secret}`);
    }
    // Nenhuma variável do exemplo carrega valor (só ASAAS_ENV=sandbox,
    // o padrão seguro documentado).
    for (const line of env.split('\n')) {
      const match = line.match(/^([A-Z_]+)=(.*)$/);
      if (match && match[1] !== 'ASAAS_ENV') expect(match[2]).toBe('');
    }
  });

  it('booking público mantém honeypot, Turnstile e limite de taxa', () => {
    const create = read('api/public-booking/_create.ts');
    expect(create).toContain('website');
    expect(create).toContain('passesTurnstileCheck');
    expect(read('api/public-booking/_shared.ts')).toContain('PUBLIC_APPOINTMENT_RATE_LIMITED');
  });
});
