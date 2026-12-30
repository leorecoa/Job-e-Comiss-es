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
 * A mensagem veste a barbearia do agendamento: logo, nome e cor dela
 * abrem o e-mail (sem logo, inicial e nome na cor dela sustentam a
 * identidade), sobre superfície clara editorial declarada como esquema
 * claro para o cliente de e-mail não inverter para fundo escuro. A
 * plataforma aparece só no rodapé discreto de quem enviou; o remetente
 * mostra o nome da barbearia e continua no domínio verificado do
 * sistema. Assunto e texto puro seguem a mesma identidade.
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
// Superfícies claras editoriais (mesmos tokens da identidade do sistema):
// fundo da página, cartão branco e tinta — nunca bloco escuro/marrom.
const PAGE_BACKGROUND = '#f7f7f5';
const CARD_BACKGROUND = '#ffffff';
const INK = '#14150f';
const MUTED = '#5c5f55';
const LINE = '#dcdcd8';
// Verde-garrafa: reserva quando a barbearia não tem cor utilizável.
const ACCENT_FALLBACK = '#1f4a38';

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
  logoUrl: string | null;
  primaryColor: string | null;
};

/** Logo só entra com endereço https limpo; qualquer desvio vira inicial. */
const cleanLogoUrl = (value: string | null): string | null => {
  const url = value?.trim();
  if (!url || url.length > 600 || /[\s"'<>]/.test(url)) return null;
  return /^https:\/\//i.test(url) ? url : null;
};

type RgbColor = { red: number; green: number; blue: number };

const parseHexColor = (value: string | null): RgbColor | null => {
  const match = value?.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return null;
  const hex = match[1].length === 3
    ? match[1].split('').map((digit) => digit + digit).join('')
    : match[1];
  return {
    red: parseInt(hex.slice(0, 2), 16),
    green: parseInt(hex.slice(2, 4), 16),
    blue: parseInt(hex.slice(4, 6), 16)
  };
};

const relativeLuminance = ({ red, green, blue }: RgbColor): number => {
  const channel = (value: number): number => {
    const normalized = value / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
};

const toHexColor = ({ red, green, blue }: RgbColor): string => {
  const channel = (value: number) =>
    Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0');
  return `#${channel(red)}${channel(green)}${channel(blue)}`;
};

/**
 * Cor da barbearia em tom legível sobre a superfície clara: preserva o
 * matiz e escurece até contraste AA (4,5:1) com o cartão branco, igual
 * ao destaque do agendamento público. Cor ausente, inválida ou quase
 * branca (sem matiz para preservar) cai para o verde-garrafa.
 */
export const getConfirmationAccentColor = (primaryColor: string | null): string => {
  const rgb = parseHexColor(primaryColor);
  if (!rgb) return ACCENT_FALLBACK;
  const channels = [rgb.red, rgb.green, rgb.blue];
  const isNearWhite = Math.min(...channels) >= 235
    && Math.max(...channels) - Math.min(...channels) <= 16;
  if (isNearWhite) return ACCENT_FALLBACK;
  let candidate = rgb;
  let factor = 1;
  // Contraste com o branco: (1,05) / (luminância + 0,05) >= 4,5.
  while ((1.05 / (relativeLuminance(candidate) + 0.05)) < 4.5 && factor > 0.05) {
    factor *= 0.92;
    candidate = { red: rgb.red * factor, green: rgb.green * factor, blue: rgb.blue * factor };
  }
  return toHexColor(candidate);
};

/**
 * Remetente com o nome da barbearia e o endereço verificado do sistema:
 * o cliente reconhece de qual barbearia é o horário já na caixa de
 * entrada, sem trocar o domínio de envio. Nome saneado para o cabeçalho
 * (sem quebra de linha nem delimitadores) e citado quando tem caractere
 * especial; sem endereço reconhecível, o remetente configurado segue.
 */
export const formatBookingConfirmationSender = (from: string, barbershopName: string): string => {
  const address = from.match(/<([^<>]+)>/)?.[1]?.trim() || from.trim();
  if (!EMAIL_PATTERN.test(address)) return from;
  const name = barbershopName.replace(/[\r\n"<>\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) return from;
  const displayName = /^[A-Za-z0-9À-ÖØ-öø-ÿ '&.-]+$/.test(name) ? name : `"${name}"`;
  return `${displayName} <${address}>`;
};

export const buildBookingConfirmationEmail = (context: BookingConfirmationContext) => {
  const when = new Date(context.startAt).toLocaleString('pt-BR', {
    timeZone: context.timeZone,
    weekday: 'long', day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit'
  });
  const shopName = escapeHtml(context.barbershopName);
  const accent = getConfirmationAccentColor(context.primaryColor);
  const logoUrl = cleanLogoUrl(context.logoUrl);
  const subject = `Horário confirmado na ${context.barbershopName}`;
  const lines = [
    context.barbershopName,
    '',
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
    'Você recebeu este e-mail porque informou seu endereço ao agendar. A barbearia pode usar este canal para avisos de retorno e fidelidade relacionados ao seu atendimento. Se você não fez este agendamento, ignore esta mensagem.',
    '',
    `Enviado por Job & Comissões a pedido da ${context.barbershopName}.`
  ];
  const detailRows = [
    ['Serviço', context.serviceName],
    ['Profissional', context.barberName],
    ['Quando', when],
    ...(context.address ? [['Endereço', context.address]] : []),
    ...(context.whatsapp ? [['WhatsApp da barbearia', context.whatsapp]] : [])
  ].map(([label, value], index) => [
    `<tr><td style="padding:${index === 0 ? '0' : '10px'} 0 10px;border-top:${index === 0 ? 'none' : `1px solid ${LINE}`};color:${MUTED};font-size:14px;line-height:1.5;width:38%;vertical-align:top">${escapeHtml(label)}</td>`,
    `<td style="padding:${index === 0 ? '0' : '10px'} 0 10px;border-top:${index === 0 ? 'none' : `1px solid ${LINE}`};color:${INK};font-size:15px;line-height:1.5;font-weight:bold;vertical-align:top">${escapeHtml(value)}</td></tr>`
  ].join('')).join('');
  // Logo discreta (48px) ao lado do nome; sem logo, a inicial da
  // barbearia na cor dela ocupa o mesmo lugar, sem quebrar o layout.
  // Alt vazio de propósito: o nome da barbearia está ao lado e cliente
  // de e-mail que bloqueia imagem não mostra texto quebrado no lugar.
  const shopMark = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" width="48" height="48" alt="" style="display:block;width:48px;height:48px;object-fit:contain;border:1px solid ${LINE};border-radius:6px;background:${CARD_BACKGROUND}">`
    : `<div aria-hidden="true" style="width:48px;height:48px;border-radius:6px;background:${accent};color:${CARD_BACKGROUND};font-size:22px;font-weight:bold;line-height:48px;text-align:center">${escapeHtml(context.barbershopName.trim().charAt(0).toUpperCase() || 'B')}</div>`;
  const html = [
    '<!DOCTYPE html>',
    '<html lang="pt-BR" xmlns="http://www.w3.org/1999/xhtml">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    // Esquema claro declarado: cliente de e-mail em modo escuro mantém
    // a superfície clara editorial em vez de inverter para bloco escuro.
    '<meta name="color-scheme" content="light">',
    '<meta name="supported-color-schemes" content="light">',
    `<title>${escapeHtml(subject)}</title>`,
    `<style>:root{color-scheme:light}body{margin:0;padding:0;background:${PAGE_BACKGROUND}}`,
    `@media (prefers-color-scheme:dark){body,.email-page{background:${PAGE_BACKGROUND}!important}.email-card{background:${CARD_BACKGROUND}!important;color:${INK}!important}}</style>`,
    '</head>',
    `<body style="margin:0;padding:0;background:${PAGE_BACKGROUND};color:${INK};font-family:Arial,Helvetica,sans-serif">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">Seu horário na ${shopName} está confirmado: ${escapeHtml(when)}.</div>`,
    `<table class="email-page" role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${PAGE_BACKGROUND}" style="background:${PAGE_BACKGROUND};padding:24px 16px">`,
    '<tr><td align="center">',
    `<table class="email-card" role="presentation" width="560" cellpadding="0" cellspacing="0" bgcolor="${CARD_BACKGROUND}" style="width:100%;max-width:560px;background:${CARD_BACKGROUND};border:1px solid ${LINE};border-radius:6px;color:${INK}">`,
    // Faixa fina na cor da barbearia: identidade sem bloco escuro.
    `<tr><td style="height:4px;line-height:4px;font-size:4px;background:${accent};border-radius:6px 6px 0 0">&nbsp;</td></tr>`,
    '<tr><td style="padding:24px 28px 0">',
    '<table role="presentation" cellpadding="0" cellspacing="0"><tr>',
    `<td style="padding-right:12px;vertical-align:middle">${shopMark}</td>`,
    `<td style="vertical-align:middle"><p style="margin:0;color:${accent};font-size:12px;font-weight:bold;letter-spacing:2px;text-transform:uppercase">Horário confirmado</p>`,
    `<p style="margin:4px 0 0;color:${INK};font-size:18px;font-weight:bold;line-height:1.3">${shopName}</p></td>`,
    '</tr></table>',
    '</td></tr>',
    '<tr><td style="padding:20px 28px 0">',
    `<h1 style="margin:0;color:${INK};font-size:24px;line-height:1.25">Seu horário está confirmado</h1>`,
    `<p style="margin:12px 0 0;color:${INK};font-size:16px;line-height:1.6">Olá, ${escapeHtml(context.clientName)}! Seu horário na ${shopName} está reservado.</p>`,
    '</td></tr>',
    `<tr><td style="padding:20px 28px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${detailRows}</table></td></tr>`,
    `<tr><td style="padding:8px 28px 0"><p style="margin:0;color:${MUTED};font-size:14px;line-height:1.6">Precisa remarcar ou cancelar? Fale com a barbearia pelo WhatsApp.</p></td></tr>`,
    `<tr><td style="padding:20px 28px 24px"><p style="margin:0;border-top:1px solid ${LINE};padding-top:16px;color:${MUTED};font-size:13px;line-height:1.6">Você recebeu este e-mail porque informou seu endereço ao agendar. A barbearia pode usar este canal para avisos de retorno e fidelidade relacionados ao seu atendimento. Se você não fez este agendamento, ignore esta mensagem.</p>`,
    // Plataforma só aqui: rodapé discreto de quem enviou.
    `<p style="margin:12px 0 0;color:${MUTED};font-size:12px;line-height:1.6">Enviado por Job &amp; Comissões a pedido da ${shopName}.</p></td></tr>`,
    '</table>',
    '</td></tr></table>',
    '</body></html>'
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

/** Lê nomes e identidade do banco com filtro de tenant; desvio vira null. */
export const loadBookingConfirmationContext = async (input: {
  recipientEmail: string; clientName: string; barbershopId: string;
  barberId: string; serviceId: string; startAt: string;
}, fetchFn: typeof fetch = fetch): Promise<BookingConfirmationContext | null> => {
  const credentials = getServerCredentials();
  if (!credentials) return null;
  const base = `${credentials.url}/rest/v1`;
  const shopQuery = new URLSearchParams({
    select: 'name,address,whatsapp,operational_timezone,logo_url,primary_color',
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
    whatsapp: asText(shop.whatsapp),
    logoUrl: asText(shop.logo_url),
    primaryColor: asText(shop.primary_color)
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
        from: formatBookingConfirmationSender(config.from, context.barbershopName),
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
