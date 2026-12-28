/**
 * Confirmação de agendamento por e-mail (transacional, via Resend).
 *
 * O cliente informa o e-mail opcionalmente no agendamento público; sem
 * e-mail, nada muda. O envio acontece no servidor, depois que a RPC
 * confirma a reserva, com barbearia/profissional/serviço lidos do banco
 * com filtro de tenant — o navegador não escolhe nomes nem destinatário
 * de outra barbearia. Qualquer falha aqui devolve false e nunca desfaz
 * nem bloqueia o agendamento já criado.
 *
 * Configuração só por variáveis de servidor: RESEND_API_KEY e, se
 * definida, INVITATION_EMAIL_FROM (mesmo remetente verificado do convite
 * de equipe). Sem RESEND_API_KEY, o envio é pulado em silêncio.
 *
 * Repetição idempotente do agendamento devolve o mesmo id de reserva
 * (a RPC não distingue criação nova de repetição), então o envio usa a
 * chave de idempotência do Resend derivada desse id: a mesma reserva
 * gera no máximo um e-mail de confirmação, e a repetição recebe a
 * resposta original do primeiro envio sem reenviar. O Resend guarda a
 * chave por 24 horas, janela maior que a validade do formulário
 * público (2 horas); repetição artesanal depois disso pode reenviar —
 * fechar esse resíduo exige a RPC sinalizar a repetição (migração).
 * Lembrete antes do horário fica como próximo passo: não há fila/cron
 * gratuito configurado hoje.
 */
import { getServerCredentials } from './_shared.js';
import { escapeHtml, getInvitationEmailConfig } from '../invitations/_email.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_TIMEOUT_MS = 8_000;
const DEFAULT_FROM = 'Job & Comissões <nao-responda@jobecomissoes.com.br>';

export const normalizeClientEmail = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) return null;
  return email;
};

export type BookingConfirmationContext = {
  recipientEmail: string;
  clientName: string;
  barbershopName: string;
  barberName: string;
  serviceName: string;
  startAt: string;
  timeZone: string;
  address: string | null;
  whatsapp: string | null;
};

export const buildBookingConfirmationEmail = (context: BookingConfirmationContext) => {
  const when = new Date(context.startAt).toLocaleString('pt-BR', {
    timeZone: context.timeZone,
    weekday: 'long', day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit'
  });
  const subject = `Horário confirmado na ${context.barbershopName}`;
  const lines = [
    `Olá, ${context.clientName}!`,
    '',
    `Seu horário na ${context.barbershopName} está confirmado.`,
    '',
    `Serviço: ${context.serviceName}`,
    `Profissional: ${context.barberName}`,
    `Quando: ${when}`,
    ...(context.address ? [`Endereço: ${context.address}`] : []),
    ...(context.whatsapp ? [`WhatsApp da barbearia: ${context.whatsapp}`] : []),
    '',
    'Precisa remarcar ou cancelar? Fale com a barbearia pelo WhatsApp.',
    '',
    'Você recebeu este e-mail porque informou seu endereço ao agendar. A barbearia pode usar este canal para avisos de retorno e fidelidade relacionados ao seu atendimento. Se você não fez este agendamento, ignore esta mensagem.'
  ];
  const rows = [
    ['Serviço', context.serviceName],
    ['Profissional', context.barberName],
    ['Quando', when],
    ...(context.address ? [['Endereço', context.address]] : []),
    ...(context.whatsapp ? [['WhatsApp da barbearia', context.whatsapp]] : [])
  ].map(([label, value]) => `<p style="margin:6px 0"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</p>`).join('');
  const html = [
    '<div style="background:#f7f7f5;color:#14150f;font-family:Arial,sans-serif;padding:32px;border:1px solid #dcdcd8;border-radius:6px;max-width:560px;margin:0 auto">',
    '<p style="color:#1f4a38;font-weight:bold;letter-spacing:2px;text-transform:uppercase;font-size:12px">Job &amp; Comissões</p>',
    `<h1 style="font-size:24px;margin:12px 0">Horário confirmado na ${escapeHtml(context.barbershopName)}</h1>`,
    `<p>Olá, ${escapeHtml(context.clientName)}! Seu horário está confirmado.</p>`,
    rows,
    '<p style="color:#5c5f55;font-size:14px">Precisa remarcar ou cancelar? Fale com a barbearia pelo WhatsApp.</p>',
    '<p style="color:#5c5f55;font-size:13px;border-top:1px solid #dcdcd8;padding-top:12px;margin-top:16px">Você recebeu este e-mail porque informou seu endereço ao agendar. A barbearia pode usar este canal para avisos de retorno e fidelidade relacionados ao seu atendimento. Se você não fez este agendamento, ignore esta mensagem.</p>',
    '</div>'
  ].join('');
  return { subject, text: lines.join('\n'), html };
};

type Row = Record<string, unknown>;
const asRow = (value: unknown): Row | null =>
  Array.isArray(value) && value.length === 1 && value[0] && typeof value[0] === 'object'
    ? value[0] as Row : null;
const asText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const fetchRow = async (path: string, key: string, fetchFn: typeof fetch): Promise<Row | null> => {
  const response = await fetchFn(path, {
    headers: { apikey: key, authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(RESEND_TIMEOUT_MS)
  });
  if (!response.ok) return null;
  return asRow(await response.json().catch(() => null));
};

/** Lê nomes do banco com filtro de tenant; qualquer desvio devolve null. */
export const loadBookingConfirmationContext = async (input: {
  recipientEmail: string; clientName: string; barbershopId: string;
  barberId: string; serviceId: string; startAt: string;
}, fetchFn: typeof fetch = fetch): Promise<BookingConfirmationContext | null> => {
  const credentials = getServerCredentials();
  if (!credentials) return null;
  const base = `${credentials.url}/rest/v1`;
  const shopQuery = new URLSearchParams({
    select: 'name,address,whatsapp,operational_timezone',
    id: `eq.${input.barbershopId}`, active: 'eq.true', limit: '1'
  });
  const barberQuery = new URLSearchParams({
    select: 'name', id: `eq.${input.barberId}`,
    barbershop_id: `eq.${input.barbershopId}`, limit: '1'
  });
  const serviceQuery = new URLSearchParams({
    select: 'name', id: `eq.${input.serviceId}`,
    barbershop_id: `eq.${input.barbershopId}`, limit: '1'
  });
  const [shop, barber, service] = await Promise.all([
    fetchRow(`${base}/barbershops?${shopQuery}`, credentials.key, fetchFn),
    fetchRow(`${base}/barbers?${barberQuery}`, credentials.key, fetchFn),
    fetchRow(`${base}/services?${serviceQuery}`, credentials.key, fetchFn)
  ]);
  const barbershopName = shop && asText(shop.name);
  const barberName = barber && asText(barber.name);
  const serviceName = service && asText(service.name);
  if (!barbershopName || !barberName || !serviceName) return null;
  return {
    recipientEmail: input.recipientEmail,
    clientName: input.clientName,
    barbershopName, barberName, serviceName,
    startAt: input.startAt,
    timeZone: asText(shop.operational_timezone) || 'America/Sao_Paulo',
    address: asText(shop.address),
    whatsapp: asText(shop.whatsapp)
  };
};

/** Uma confirmação por reserva: a chave nasce do id devolvido pela RPC. */
export const bookingConfirmationIdempotencyKey = (appointmentId: string): string =>
  `public-booking-confirmation/${appointmentId}`;

/** Envia a confirmação; false em qualquer falha, sem lançar. */
export const sendBookingConfirmationEmail = async (
  input: Parameters<typeof loadBookingConfirmationContext>[0] & { appointmentId: string },
  fetchFn: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env
): Promise<boolean> => {
  try {
    const config = getInvitationEmailConfig(env)
      || (env.RESEND_API_KEY?.trim()
        ? { apiKey: env.RESEND_API_KEY.trim(), from: DEFAULT_FROM } : null);
    if (!config) return false;
    const context = await loadBookingConfirmationContext(input, fetchFn);
    if (!context) return false;
    const message = buildBookingConfirmationEmail(context);
    const response = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        'content-type': 'application/json',
        // Repetição da mesma reserva (mesmo id) não reenvia: o Resend
        // devolve a resposta do primeiro envio dentro de 24 horas.
        'idempotency-key': bookingConfirmationIdempotencyKey(input.appointmentId)
      },
      body: JSON.stringify({
        from: config.from,
        to: [context.recipientEmail],
        subject: message.subject,
        text: message.text,
        html: message.html
      }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS)
    });
    return response.ok;
  } catch {
    return false;
  }
};
