/**
 * Cliente Asaas — SOMENTE servidor (Vercel Functions).
 *
 * Fontes oficiais (docs.asaas.com, conferidas na etapa E2):
 * - Autenticação: chave de API no header `access_token` (+ `User-Agent`
 *   obrigatório para contas novas). Nunca expor a chave no frontend/logs.
 *   https://docs.asaas.com/docs/authentication-2
 * - Base URL: sandbox `https://api-sandbox.asaas.com/v3`,
 *   produção `https://api.asaas.com/v3` (chaves diferentes por ambiente).
 * - Cliente: `POST /v3/customers` (name + cpfCnpj obrigatórios,
 *   externalReference liga ao nosso tenant) e
 *   `GET /v3/customers?externalReference=` para reencontrar o cliente já
 *   criado numa tentativa anterior que falhou depois da criação — sem
 *   isso, cada repetição criaria um cliente órfão novo no provedor.
 *   https://docs.asaas.com/docs/creating-customers
 * - Assinatura: `POST /v3/subscriptions` (customer, billingType, value,
 *   nextDueDate = primeira cobrança, cycle MONTHLY ou YEARLY conforme
 *   o ciclo contratado (082), externalReference);
 *   `PUT /v3/subscriptions/{id}` troca valor/forma e, com
 *   `updatePendingPayments: true`, também atualiza a cobrança de
 *   renovação já emitida e ainda pendente (sem isso o PUT só afeta
 *   as cobranças futuras); `DELETE
 *   /v3/subscriptions/{id}` encerra a recorrência;
 *   `GET /v3/subscriptions/{id}/payments` lista as cobranças (invoiceUrl).
 *   https://docs.asaas.com/docs/creating-a-subscription
 * - Cobrança avulsa da diferença proporcional do upgrade:
 *   `POST /v3/payments` (customer, billingType, value, dueDate,
 *   description, externalReference) e `DELETE /v3/payments/{id}` para
 *   desfazer uma cobrança ainda não paga.
 *   https://docs.asaas.com/docs/creating-a-new-charge
 * - Cartão sem dado de cartão aqui: billingType CREDIT_CARD gera a cobrança
 *   e o pagador informa o cartão na fatura hospedada do Asaas (invoiceUrl).
 *   https://docs.asaas.com/docs/payments-via-credit-card
 *
 * Sem ASAAS_API_KEY (ou ASAAS_ENV inválido) a configuração é null e os
 * endpoints respondem indisponível — nada quebra no app atual.
 */

const ASAAS_TIMEOUT_MS = 15_000;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export type AsaasEnvironment = 'sandbox' | 'production';

export type AsaasConfig = {
  apiKey: string;
  environment: AsaasEnvironment;
  baseUrl: string;
};

export const ASAAS_BASE_URLS: Record<AsaasEnvironment, string> = {
  sandbox: 'https://api-sandbox.asaas.com/v3',
  production: 'https://api.asaas.com/v3'
};

/**
 * Lê a configuração só de variáveis de servidor (nunca VITE_).
 * ASAAS_ENV ausente = sandbox (seguro por padrão); valor inválido = null
 * (fail-closed, em vez de adivinhar o ambiente e cobrar de verdade).
 */
export const getAsaasConfig = (
  env: Record<string, string | undefined> = process.env
): AsaasConfig | null => {
  const apiKey = env.ASAAS_API_KEY?.trim();
  if (!apiKey) return null;
  const rawEnvironment = env.ASAAS_ENV?.trim().toLowerCase();
  if (rawEnvironment && rawEnvironment !== 'sandbox' && rawEnvironment !== 'production') {
    return null;
  }
  const environment: AsaasEnvironment = rawEnvironment === 'production' ? 'production' : 'sandbox';
  return { apiKey, environment, baseUrl: ASAAS_BASE_URLS[environment] };
};

/** Erro sanitizado: só o status HTTP, nunca corpo/chave/payload do Asaas. */
export class AsaasError extends Error {
  readonly status: number;

  constructor(status: number) {
    super('ASAAS_PROVIDER_ERROR');
    this.name = 'AsaasError';
    this.status = status;
  }
}

export type AsaasCustomerInput = {
  name: string;
  cpfCnpj: string;
  email?: string | null;
  /** barbershop_id: liga o cliente Asaas ao tenant sem depender de CPF/e-mail. */
  externalReference: string;
};

export type AsaasBillingType = 'PIX' | 'CREDIT_CARD';

/** Ciclo da recorrência no provedor: mensal ou anual (082). */
export type AsaasCycle = 'MONTHLY' | 'YEARLY';

export const asaasCycleFor = (cycle: 'monthly' | 'annual'): AsaasCycle => (
  cycle === 'annual' ? 'YEARLY' : 'MONTHLY'
);

export type AsaasSubscriptionInput = {
  customerId: string;
  billingType: AsaasBillingType;
  /** Valor do ciclo em reais, vindo do retrato contratado no banco. */
  value: number;
  /** Ciclo contratado; ausente = mensal (contratos anteriores à 082). */
  cycle?: AsaasCycle;
  /** Primeira cobrança (AAAA-MM-DD): fim do teste de 14 dias, se houver. */
  nextDueDate: string;
  description: string;
  externalReference: string;
};

export type AsaasSubscriptionUpdate = {
  billingType: AsaasBillingType;
  value: number;
  /** Ciclo contratado; ausente = mensal (contratos anteriores à 082). */
  cycle?: AsaasCycle;
  /**
   * Troca de valor: atualiza também a cobrança pendente já emitida
   * (renovação gerada antes da troca), não só as futuras.
   */
  updatePendingPayments?: boolean;
};

export type AsaasPaymentInput = {
  customerId: string;
  billingType: AsaasBillingType;
  /** Diferença proporcional em reais, calculada no banco (migração 059). */
  value: number;
  dueDate: string;
  description: string;
  externalReference: string;
};

export type AsaasClient = {
  createCustomer: (input: AsaasCustomerInput) => Promise<{ id: string }>;
  /** Cliente já existente para a barbearia (externalReference), ou null. */
  findCustomerByExternalReference: (externalReference: string) => Promise<{ id: string } | null>;
  createSubscription: (input: AsaasSubscriptionInput) => Promise<{ id: string }>;
  updateSubscription: (id: string, input: AsaasSubscriptionUpdate) => Promise<{ id: string }>;
  cancelSubscription: (id: string) => Promise<void>;
  createPayment: (input: AsaasPaymentInput) => Promise<{ id: string; invoiceUrl: string | null }>;
  deletePayment: (id: string) => Promise<void>;
  firstInvoiceUrl: (subscriptionId: string) => Promise<string | null>;
  listSubscriptionPayments: (subscriptionId: string) => Promise<AsaasCharge[]>;
};

/**
 * Cobrança do histórico do dono, já sanitizada no servidor: só o necessário
 * para a tela (vencimento, valor, estado, forma e fatura hospedada).
 * Nenhum dado de cartão/cliente do Asaas atravessa esta fronteira.
 */
export type AsaasCharge = {
  id: string;
  dueDate: string;
  paymentDate: string | null;
  valueCents: number;
  /** Líquido informado pelo provedor (netValue); nulo quando ausente. */
  netValueCents: number | null;
  status: string;
  billingType: 'PIX' | 'CREDIT_CARD' | null;
  invoiceUrl: string | null;
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const STATUS_PATTERN = /^[A-Z][A-Z0-9_]{0,39}$/;

export const sanitizeCharge = (value: unknown): AsaasCharge | null => {
  if (!value || typeof value !== 'object') return null;
  const charge = value as Record<string, unknown>;
  if (typeof charge.id !== 'string' || !ID_PATTERN.test(charge.id)) return null;
  if (typeof charge.dueDate !== 'string' || !DATE_PATTERN.test(charge.dueDate)) return null;
  if (typeof charge.value !== 'number' || !Number.isFinite(charge.value)
    || charge.value < 0 || charge.value > 1_000_000) return null;
  if (typeof charge.status !== 'string' || !STATUS_PATTERN.test(charge.status)) return null;
  return {
    id: charge.id,
    dueDate: charge.dueDate,
    paymentDate: typeof charge.paymentDate === 'string'
      && DATE_PATTERN.test(charge.paymentDate) ? charge.paymentDate : null,
    valueCents: Math.round(charge.value * 100),
    netValueCents: typeof charge.netValue === 'number'
      && Number.isFinite(charge.netValue)
      && charge.netValue >= 0 && charge.netValue <= charge.value
      ? Math.round(charge.netValue * 100)
      : null,
    status: charge.status,
    billingType: charge.billingType === 'PIX' || charge.billingType === 'CREDIT_CARD'
      ? charge.billingType : null,
    invoiceUrl: sanitizeInvoiceUrl(charge.invoiceUrl)
  };
};

const readId = (body: unknown): string => {
  const id = (body as { id?: unknown } | null)?.id;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw new AsaasError(502);
  return id;
};

/** Só aceita fatura hospedada do próprio Asaas (https, domínio asaas.com). */
export const sanitizeInvoiceUrl = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    if (url.hostname !== 'asaas.com' && !url.hostname.endsWith('.asaas.com')) return null;
    return url.toString();
  } catch {
    return null;
  }
};

export const createAsaasClient = (
  config: AsaasConfig,
  fetchFn: typeof fetch = fetch
): AsaasClient => {
  const request = async (
    method: string,
    path: string,
    body?: Record<string, unknown>
  ): Promise<unknown> => {
    let response: Response;
    try {
      response = await fetchFn(`${config.baseUrl}${path}`, {
        method,
        headers: {
          access_token: config.apiKey,
          'user-agent': 'Job-e-Comissoes/1.0',
          'content-type': 'application/json'
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(ASAAS_TIMEOUT_MS)
      });
    } catch {
      throw new AsaasError(0);
    }
    if (!response.ok) {
      // Corpo de erro do provedor nunca é propagado nem logado.
      throw new AsaasError(response.status);
    }
    return response.json().catch(() => null);
  };

  return {
    createCustomer: async (input) => {
      const body = await request('POST', '/customers', {
        name: input.name,
        cpfCnpj: input.cpfCnpj,
        ...(input.email ? { email: input.email } : {}),
        externalReference: input.externalReference,
        notificationDisabled: false
      });
      return { id: readId(body) };
    },

    findCustomerByExternalReference: async (externalReference) => {
      if (!ID_PATTERN.test(externalReference)) return null;
      const body = await request(
        'GET',
        `/customers?externalReference=${encodeURIComponent(externalReference)}&limit=10`
      ) as { data?: unknown[] } | null;
      if (!body || !Array.isArray(body.data)) return null;
      for (const entry of body.data) {
        if (!entry || typeof entry !== 'object') continue;
        const customer = entry as Record<string, unknown>;
        if (customer.deleted === true) continue;
        if (customer.externalReference !== externalReference) continue;
        if (typeof customer.id === 'string' && ID_PATTERN.test(customer.id)) {
          return { id: customer.id };
        }
      }
      return null;
    },

    createSubscription: async (input) => {
      const body = await request('POST', '/subscriptions', {
        customer: input.customerId,
        billingType: input.billingType,
        value: input.value,
        nextDueDate: input.nextDueDate,
        cycle: input.cycle ?? 'MONTHLY',
        description: input.description.slice(0, 500),
        externalReference: input.externalReference
      });
      return { id: readId(body) };
    },

    updateSubscription: async (id, input) => {
      if (!ID_PATTERN.test(id)) throw new AsaasError(400);
      const body = await request('PUT', `/subscriptions/${encodeURIComponent(id)}`, {
        billingType: input.billingType,
        value: input.value,
        cycle: input.cycle ?? 'MONTHLY',
        ...(input.updatePendingPayments
          ? { updatePendingPayments: true }
          : {})
      });
      return { id: readId(body) };
    },

    cancelSubscription: async (id) => {
      if (!ID_PATTERN.test(id)) throw new AsaasError(400);
      try {
        await request('DELETE', `/subscriptions/${encodeURIComponent(id)}`);
      } catch (error) {
        // Já removida no Asaas = cancelamento cumprido (idempotente).
        if (error instanceof AsaasError && error.status === 404) return;
        throw error;
      }
    },

    createPayment: async (input) => {
      const body = await request('POST', '/payments', {
        customer: input.customerId,
        billingType: input.billingType,
        value: input.value,
        dueDate: input.dueDate,
        description: input.description.slice(0, 500),
        externalReference: input.externalReference
      }) as { invoiceUrl?: unknown } | null;
      return { id: readId(body), invoiceUrl: sanitizeInvoiceUrl(body?.invoiceUrl) };
    },

    deletePayment: async (id) => {
      if (!ID_PATTERN.test(id)) throw new AsaasError(400);
      try {
        await request('DELETE', `/payments/${encodeURIComponent(id)}`);
      } catch (error) {
        if (error instanceof AsaasError && error.status === 404) return;
        throw error;
      }
    },

    listSubscriptionPayments: async (subscriptionId) => {
      if (!ID_PATTERN.test(subscriptionId)) return [];
      const body = await request(
        'GET',
        `/subscriptions/${encodeURIComponent(subscriptionId)}/payments?limit=12`
      ) as { data?: unknown[] } | null;
      if (!body || !Array.isArray(body.data)) return [];
      return body.data
        .map(sanitizeCharge)
        .filter((charge): charge is AsaasCharge => charge !== null)
        .slice(0, 12);
    },

    firstInvoiceUrl: async (subscriptionId) => {
      if (!ID_PATTERN.test(subscriptionId)) return null;
      try {
        const body = await request(
          'GET',
          `/subscriptions/${encodeURIComponent(subscriptionId)}/payments?limit=1`
        ) as { data?: Array<{ invoiceUrl?: unknown }> } | null;
        return sanitizeInvoiceUrl(body?.data?.[0]?.invoiceUrl);
      } catch {
        // A fatura é conveniência; a assinatura já existe e o Asaas notifica
        // o pagador. Falha aqui não desfaz a assinatura.
        return null;
      }
    }
  };
};

/**
 * Comparação de token em tempo (quase) constante, sem vazar o tamanho útil:
 * percorre sempre o maior comprimento e acumula diferenças.
 */
export const timingSafeTokenEqual = (received: string, expected: string): boolean => {
  if (!received || !expected) return false;
  const length = Math.max(received.length, expected.length);
  let difference = received.length ^ expected.length;
  for (let index = 0; index < length; index += 1) {
    difference |= (received.charCodeAt(index) || 0) ^ (expected.charCodeAt(index) || 0);
  }
  return difference === 0;
};
