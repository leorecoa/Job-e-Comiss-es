import { callBookingRpc, getServerCredentials, jsonResponse, statusForPublicCode } from './_shared.js';
import { normalizeClientEmail, sendBookingConfirmationEmail } from './_confirmation-email.js';

const MAX_BODY_BYTES = 8_192;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_KEYS = new Set([
  'barbershopId', 'barberId', 'serviceId', 'clientName', 'clientPhone', 'clientEmail', 'startAt', 'endAt', 'notes',
  // Camada 1 anti-robô: campo-armadilha (honeypot) e instante em que o formulário foi exibido.
  'website', 'formStartedAt',
  // Camada 2 anti-robô: token do Cloudflare Turnstile, sempre exigido.
  'turnstileToken',
  // Chave de idempotência da intenção de reserva (repetição segura).
  'idempotencyKey'
]);

// Envio humano leva alguns segundos para escolher barbeiro, serviço, horário e digitar os dados.
const MIN_FORM_FILL_MS = 3_000;
// Formulário aberto há mais de 2h provavelmente é replay de payload antigo.
const MAX_FORM_AGE_MS = 2 * 60 * 60 * 1_000;

type CreatePayload = {
  barbershopId: string;
  barberId: string;
  serviceId: string;
  clientName: string;
  clientPhone: string;
  clientEmail?: string | null;
  startAt: string;
  endAt: string;
  notes?: string | null;
  website?: string | null;
  formStartedAt?: number | null;
  turnstileToken?: string | null;
  idempotencyKey?: string | null;
};

/**
 * Valida e normaliza um telefone brasileiro.
 * Aceita formatos comuns: "(81) 99999-9999", "+55 81 99999-9999", "81999999999", "81 3333-4444".
 * Retorna só os dígitos com DDD (10 ou 11 dígitos, sem o 55) ou null se inválido.
 */
export const normalizeBrazilianPhone = (value: string): string | null => {
  const trimmed = value.trim();
  // Só dígitos e os separadores usuais; qualquer letra invalida.
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;

  let digits = trimmed.replace(/\D/g, '');
  // Remove o código do país quando presente (55 + DDD + número).
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  if (digits.length !== 10 && digits.length !== 11) return null;

  const ddd = Number(digits.slice(0, 2));
  if (ddd < 11 || ddd > 99) return null;

  // Celular (11 dígitos) precisa começar com 9 depois do DDD.
  if (digits.length === 11 && digits[2] !== '9') return null;

  return digits;
};

/**
 * Checagens anti-robô da Camada 1.
 * Compatibilidade: clientes antigos que não enviam website/formStartedAt não são bloqueados;
 * as regras só valem quando os campos vêm preenchidos. O telefone, porém, é sempre validado.
 */
const passesAntiSpamChecks = (payload: CreatePayload, now: number): boolean => {
  // Honeypot: humano não vê o campo, então ele chega vazio. Preenchido = robô.
  if (typeof payload.website === 'string' && payload.website.trim().length > 0) return false;

  if (payload.formStartedAt !== undefined && payload.formStartedAt !== null) {
    if (typeof payload.formStartedAt !== 'number' || !Number.isFinite(payload.formStartedAt)) return false;
    const elapsed = now - payload.formStartedAt;
    // Futuro, rápido demais (< 3s) ou velho demais (> 2h) = envio suspeito.
    if (elapsed < MIN_FORM_FILL_MS || elapsed > MAX_FORM_AGE_MS) return false;
  }

  return true;
};

const isValidPayload = (value: unknown): value is CreatePayload => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const payload = value as Record<string, unknown>;
  if (Object.keys(payload).some((key) => !ALLOWED_KEYS.has(key))) return false;

  return ['barbershopId', 'barberId', 'serviceId'].every((key) => (
    typeof payload[key] === 'string' && UUID_PATTERN.test(payload[key] as string)
  ))
    && typeof payload.clientName === 'string' && payload.clientName.trim().length >= 2 && payload.clientName.length <= 120
    && typeof payload.clientPhone === 'string' && payload.clientPhone.length <= 30
    && normalizeBrazilianPhone(payload.clientPhone as string) !== null
    && (payload.clientEmail === undefined || payload.clientEmail === null || payload.clientEmail === '' || normalizeClientEmail(payload.clientEmail) !== null)
    && typeof payload.startAt === 'string' && !Number.isNaN(Date.parse(payload.startAt))
    && typeof payload.endAt === 'string' && !Number.isNaN(Date.parse(payload.endAt))
    && (payload.notes === undefined || payload.notes === null || (typeof payload.notes === 'string' && payload.notes.length <= 500))
    && (payload.website === undefined || payload.website === null || (typeof payload.website === 'string' && payload.website.length <= 200))
    && (payload.formStartedAt === undefined || payload.formStartedAt === null || typeof payload.formStartedAt === 'number')
    && (payload.turnstileToken === undefined || payload.turnstileToken === null || (typeof payload.turnstileToken === 'string' && payload.turnstileToken.length <= 2048))
    && (payload.idempotencyKey === undefined || payload.idempotencyKey === null || (typeof payload.idempotencyKey === 'string' && UUID_PATTERN.test(payload.idempotencyKey)));
};

/**
 * Camada 2: valida o token do Cloudflare Turnstile.
 * Fail-closed sempre: sem TURNSTILE_SECRET_KEY no servidor, token ausente,
 * inválido ou erro de rede recusam o envio — nunca passa sem verificação.
 * Token e secret nunca são logados.
 */
type TurnstileResult = 'ok' | 'rejected' | 'unconfigured';

const passesTurnstileCheck = async (payload: CreatePayload): Promise<TurnstileResult> => {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return 'unconfigured';
  const token = typeof payload.turnstileToken === 'string' ? payload.turnstileToken.trim() : '';
  if (!token) return 'rejected';
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(5_000)
    });
    if (!response.ok) return 'rejected';
    const result = await response.json().catch(() => null) as { success?: unknown } | null;
    return result?.success === true ? 'ok' : 'rejected';
  } catch {
    return 'rejected';
  }
};

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405, 'no-store');
  }
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return jsonResponse({ code: 'INVALID_CONTENT_TYPE' }, 415, 'no-store');
  }

  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (declaredLength > MAX_BODY_BYTES) return jsonResponse({ code: 'INVALID_PAYLOAD' }, 413, 'no-store');

  const rawBody = await request.text().catch(() => '');
  if (!rawBody || new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ code: 'INVALID_PAYLOAD' }, 400, 'no-store');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ code: 'INVALID_JSON' }, 400, 'no-store');
  }
  if (!isValidPayload(payload)) return jsonResponse({ code: 'PUBLIC_APPOINTMENT_INVALID_INPUT' }, 400, 'no-store');
  // Horizonte e antecedência do agendamento público: pelo menos 30
  // minutos à frente e no máximo 60 dias. O banco repete a regra.
  const startMs = Date.parse(payload.startAt);
  const nowMs = Date.now();
  if (startMs < nowMs + 30 * 60_000 || startMs > nowMs + 60 * 24 * 60 * 60_000) {
    return jsonResponse({ code: 'PUBLIC_APPOINTMENT_INVALID_TIME' }, 400, 'no-store');
  }
  // Mesma resposta genérica dos dados inválidos: não ensina o robô a contornar a proteção.
  if (!passesAntiSpamChecks(payload, Date.now())) {
    return jsonResponse({ code: 'PUBLIC_APPOINTMENT_INVALID_INPUT' }, 400, 'no-store');
  }
  if (!getServerCredentials()) {
    return jsonResponse({ code: 'PUBLIC_BOOKING_UNAVAILABLE' }, 503, 'no-store');
  }
  const turnstile = await passesTurnstileCheck(payload);
  if (turnstile === 'unconfigured') {
    // Configuração ausente pausa o agendamento público com mensagem clara,
    // sem tela quebrada e sem deixar envio sem verificação anti-robô.
    return jsonResponse({
      code: 'PUBLIC_BOOKING_TURNSTILE_UNCONFIGURED',
      message: 'O agendamento online está temporariamente indisponível. Fale com a barbearia pelo WhatsApp para marcar seu horário.'
    }, 503, 'no-store');
  }
  if (turnstile !== 'ok') {
    return jsonResponse({ code: 'PUBLIC_APPOINTMENT_INVALID_INPUT' }, 400, 'no-store');
  }

  const rpcPayload = {
    p_barbershop_id: payload.barbershopId,
    p_barber_id: payload.barberId,
    p_service_id: payload.serviceId,
    p_client_name: payload.clientName.trim(),
    // Telefone normalizado (só dígitos com DDD), mesmo formato que o front já enviava.
    p_client_phone: normalizeBrazilianPhone(payload.clientPhone) as string,
    p_start_at: payload.startAt,
    p_end_at: payload.endAt,
    p_notes: payload.notes?.trim() || null
  };
  let result = await callBookingRpc<string>('create_public_appointment', {
    ...rpcPayload,
    p_idempotency_key: payload.idempotencyKey || null
  });
  if (result.missingFunction) {
    // Código publicado antes da migração da idempotência: cria pela
    // assinatura antiga, sem quebrar o agendamento. A repetição segura
    // passa a valer assim que a migração entra.
    result = await callBookingRpc<string>('create_public_appointment', rpcPayload);
  }

  if (result.errorCode) {
    return jsonResponse({ code: result.errorCode }, statusForPublicCode(result.errorCode), 'no-store');
  }
  // Confirmação por e-mail opcional: falha de envio nunca desfaz a reserva.
  // A RPC devolve só o id, igual na criação e na repetição idempotente;
  // o id ancora a chave de idempotência do envio, para a repetição não
  // reenviar a confirmação. Sem id não há como deduplicar: não envia.
  const clientEmail = normalizeClientEmail(payload.clientEmail);
  const appointmentId = typeof result.data === 'string' && result.data ? result.data : null;
  const emailConfirmation = !clientEmail
    ? 'skipped'
    : appointmentId && await sendBookingConfirmationEmail({
        appointmentId,
        recipientEmail: clientEmail,
        clientName: payload.clientName.trim(),
        barbershopId: payload.barbershopId,
        barberId: payload.barberId,
        serviceId: payload.serviceId,
        startAt: payload.startAt
      }) ? 'sent' : 'failed';
  return jsonResponse({ id: result.data, emailConfirmation }, 201, 'no-store');
}
