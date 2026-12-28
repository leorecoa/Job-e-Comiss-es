import {
  authenticateOwner as authenticateSession,
  callBillingRpc as callServerRpc,
  jsonResponse
} from '../billing/_shared.js';
import {
  buildPlatformAdminOverview,
  type AdminChargesSummary
} from './_overview.js';

const asCents = (value: unknown): number => (
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(value) : 0
);

/** Resumo do livro de cobranças; nulo antes da migração 054 ser aplicada. */
const parseChargesSummary = (value: unknown): AdminChargesSummary | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  return {
    chargesCount: asCents(raw.charges_count),
    receivedGrossCents: asCents(raw.received_gross_cents),
    receivedNetCents: asCents(raw.received_net_cents),
    receivedWithoutNetCount: asCents(raw.received_without_net_count),
    confirmedGrossCents: asCents(raw.confirmed_gross_cents),
    pendingGrossCents: asCents(raw.pending_gross_cents),
    overdueGrossCents: asCents(raw.overdue_gross_cents),
    feesCents: asCents(raw.fees_cents),
    refundedCents: asCents(raw.refunded_cents),
    chargebackGrossCents: asCents(raw.chargeback_gross_cents),
    reconciliationPendingCount: asCents(raw.reconciliation_pending_count)
  };
};

/**
 * Visão global do Super Admin: GET /api/admin/overview?q=termo&page=1.
 * A lista de barbearias é paginada no servidor (page/pageSize limitados);
 * indicadores continuam globais.
 *
 * Segurança/isolamento:
 * - Sessão Supabase validada no servidor; o user id validado é o único
 *   dado de identidade — nenhum id de barbearia/usuário é aceito da
 *   requisição, então não há como pedir a visão "como outra pessoa".
 * - Quem decide é o banco: a RPC platform_admin_overview (migração 047,
 *   só service_role) confere platform_admins e retorna null para quem
 *   não é super admin (dono/barbeiro comum recebe 403 e nenhum dado).
 * - Sem sessão: 401. Sem a migração 047 aplicada (ou sem credenciais de
 *   servidor): 503 ADMIN_UNAVAILABLE e o restante do app não muda.
 * - Toda leitura (e tentativa negada) fica na auditoria administrativa.
 * - A resposta não traz IDs do Asaas, CPF, cartão nem chave alguma.
 */

const MAX_SEARCH_LENGTH = 120;

export async function GET(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const user = await authenticateSession(request);
  if (!user) return jsonResponse({ code: 'ADMIN_UNAUTHORIZED' }, 401);

  const params = new URL(request.url).searchParams;
  const search = (params.get('q') || '').slice(0, MAX_SEARCH_LENGTH);
  const page = Number(params.get('page')) || 1;
  const pageSize = Number(params.get('pageSize')) || undefined;

  const result = await callServerRpc<unknown>('platform_admin_overview', {
    p_user_id: user.id,
    p_search: search || null
  });
  if (result.errorCode) {
    return jsonResponse({ code: 'ADMIN_UNAVAILABLE' }, 503);
  }
  if (!result.data) {
    return jsonResponse({ code: 'ADMIN_FORBIDDEN' }, 403);
  }

  const overview = buildPlatformAdminOverview(result.data, search, new Date(), page, pageSize);
  if (!overview) {
    return jsonResponse({ code: 'ADMIN_UNAVAILABLE' }, 503);
  }
  // Livro de cobranças (migração 054): ausência degrada para nulo e o
  // painel avisa, sem derrubar a visão administrativa.
  const summaryResult = await callServerRpc<unknown>('billing_charges_summary', {
    p_user_id: user.id
  });
  overview.chargesSummary = summaryResult.errorCode
    ? null
    : parseChargesSummary(summaryResult.data);
  return jsonResponse(overview, 200);
}
