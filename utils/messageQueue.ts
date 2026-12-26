import type { Appointment, Client } from '../types';
import { getBrazilianLocalDigits, getBrazilianWhatsAppError, getBrazilianWhatsAppUrl } from './brazilianPhone';
import { clientHistoryKey } from './clientHistory';

/**
 * Fila de mensagens assistidas (fase 6 — automação sem custo).
 *
 * Nada é enviado automaticamente: o sistema monta a lista do que vale
 * enviar (confirmação, lembrete, aviso de cancelamento e recuperação de
 * cliente inativo) com o texto pronto e o link wa.me pré-preenchido; o
 * dono ou o barbeiro confere e envia com um toque no próprio WhatsApp.
 * Sem API paga, sem spam: cada item tem uma chave de envio única
 * (`dispatchKey`) para não repetir, e telefones que pediram para não
 * receber (opt-out) ficam fora da fila.
 *
 * Isolamento de tenant estrito: só entra agendamento cuja barbearia é
 * exatamente a atual. Agendamento sem barbearia é ignorado, nunca tratado
 * como da barbearia atual, e sem barbearia atual a fila fica vazia. Os
 * clientes financeiros já vêm escopados pela barbearia de quem está logado.
 */

export type MessageKind = 'confirmation' | 'reminder' | 'cancellation' | 'inactive';

export const MESSAGE_KIND_LABELS: Record<MessageKind, string> = {
  confirmation: 'Confirmação',
  reminder: 'Lembrete',
  cancellation: 'Cancelamento',
  inactive: 'Cliente inativo'
};

export type MessageTemplates = Record<MessageKind, string>;

/**
 * Modelos padrão editáveis pela barbearia. Marcadores disponíveis:
 * {nome} {barbearia} {servico} {barbeiro} {data} {hora} {link}
 */
export const DEFAULT_MESSAGE_TEMPLATES: MessageTemplates = {
  confirmation:
    'Olá, {nome}! Aqui é da {barbearia}. Seu horário de {servico} com {barbeiro} está agendado para {data} às {hora}. Pode confirmar pra gente? Se precisar remarcar, é só responder aqui.',
  reminder:
    'Olá, {nome}! Passando para lembrar do seu horário de {servico} com {barbeiro} na {barbearia}, {data} às {hora}. Te esperamos! Se não puder vir, avisa a gente por aqui.',
  cancellation:
    'Olá, {nome}. Aqui é da {barbearia}. Seu horário de {servico} com {barbeiro}, que era {data} às {hora}, foi cancelado. Quer remarcar? É só responder aqui ou agendar pelo link: {link}',
  inactive:
    'Olá, {nome}! Aqui é da {barbearia}. Faz um tempo que você não aparece por aqui e bateu a saudade. Que tal agendar um horário essa semana? {link}'
};

/** Modelo vazio ou só com espaços volta ao texto padrão, nunca fica sem saída. */
export const resolveMessageTemplates = (
  templates?: Partial<MessageTemplates> | null
): MessageTemplates => {
  const resolved = { ...DEFAULT_MESSAGE_TEMPLATES };
  (Object.keys(DEFAULT_MESSAGE_TEMPLATES) as MessageKind[]).forEach((kind) => {
    const value = templates?.[kind];
    if (typeof value === 'string' && value.trim()) resolved[kind] = value;
  });
  return resolved;
};

export interface MessageQueueItem {
  /** Chave única de envio: marcar como enviado impede repetir o mesmo aviso. */
  dispatchKey: string;
  kind: MessageKind;
  clientName: string;
  /** Telefone local normalizado (DDD + número), sem o código do Brasil. */
  clientPhone: string;
  appointmentId?: string;
  /** Momento de referência (início do horário ou última visita). */
  referenceAt: string;
  detail: string;
  message: string;
  whatsappUrl: string;
  sent: boolean;
}

export interface BuildMessageQueueInput {
  appointments: Appointment[];
  clients: Client[];
  barbershopId?: string;
  barbershopName: string;
  bookingUrl?: string;
  now?: Date;
  templates?: Partial<MessageTemplates>;
  /** Chaves já enviadas (não repetir). */
  sentKeys?: ReadonlySet<string>;
  /** Telefones (qualquer formato) que pediram para não receber mensagens. */
  optOutPhones?: ReadonlySet<string>;
  includeSent?: boolean;
  /** Dias sem visita para considerar o cliente inativo. Padrão: 30. */
  inactiveDays?: number;
  /** Janela do lembrete em horas antes do horário. Padrão: 48. */
  reminderWindowHours?: number;
  timezone?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const KIND_PRIORITY: Record<MessageKind, number> = {
  reminder: 0,
  confirmation: 1,
  cancellation: 2,
  inactive: 3
};

/** Telefone local válido (DDD + número) ou null quando não dá para chamar no WhatsApp. */
export const normalizeMessagePhone = (value: string | undefined | null): string | null => {
  if (!value || getBrazilianWhatsAppError(value)) return null;
  const digits = getBrazilianLocalDigits(value);
  return digits.length === 10 || digits.length === 11 ? digits : null;
};

export const renderMessageTemplate = (
  template: string,
  values: Record<string, string>
): string => template
  .replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match)
  .replace(/[ \t]{2,}/g, ' ')
  .replace(/\s+([.!?])/g, '$1')
  .trim();

const formatDate = (iso: string, timezone?: string): string => new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: '2-digit', year: 'numeric', timeZone: timezone
}).format(new Date(iso));

const formatTime = (iso: string, timezone?: string): string => new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timezone
}).format(new Date(iso));

const firstName = (name: string): string => name.trim().split(/\s+/)[0] || name.trim();

export const buildMessageQueue = (input: BuildMessageQueueInput): MessageQueueItem[] => {
  if (!input.barbershopId) return [];
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const reminderWindowMs = (input.reminderWindowHours ?? 48) * 60 * 60 * 1000;
  const inactiveMs = (input.inactiveDays ?? 30) * DAY_MS;
  const templates = resolveMessageTemplates(input.templates);
  const sentKeys = input.sentKeys ?? new Set<string>();
  const optOut = new Set(
    Array.from(input.optOutPhones ?? [])
      .map((phone) => normalizeMessagePhone(phone))
      .filter((phone): phone is string => phone !== null)
  );

  const items: MessageQueueItem[] = [];
  const push = (item: Omit<MessageQueueItem, 'message' | 'whatsappUrl' | 'sent'>, values: Record<string, string>) => {
    if (optOut.has(item.clientPhone)) return;
    const sent = sentKeys.has(item.dispatchKey);
    if (sent && !input.includeSent) return;
    const message = renderMessageTemplate(templates[item.kind], {
      nome: firstName(item.clientName),
      barbearia: input.barbershopName,
      link: input.bookingUrl ?? '',
      ...values
    });
    items.push({
      ...item,
      message,
      whatsappUrl: getBrazilianWhatsAppUrl(item.clientPhone, message) ?? '',
      sent
    });
  };

  const tenantAppointments = input.appointments.filter(
    (appointment) => appointment.barbershopId === input.barbershopId
  );

  tenantAppointments.forEach((appointment) => {
    const phone = normalizeMessagePhone(appointment.clientPhone);
    if (!phone) return;
    const startMs = new Date(appointment.startAt).getTime();
    if (!Number.isFinite(startMs)) return;
    const values = {
      servico: appointment.serviceType,
      barbeiro: appointment.barberName,
      data: formatDate(appointment.startAt, input.timezone),
      hora: formatTime(appointment.startAt, input.timezone)
    };
    const base = {
      clientName: appointment.clientName,
      clientPhone: phone,
      appointmentId: appointment.id,
      referenceAt: appointment.startAt,
      detail: `${appointment.serviceType} com ${appointment.barberName} · ${values.data} às ${values.hora}`
    };

    if ((appointment.status === 'scheduled' || appointment.status === 'confirmed')
      && startMs > nowMs && startMs - nowMs <= reminderWindowMs) {
      push({ ...base, kind: 'reminder', dispatchKey: `reminder:${appointment.id}` }, values);
    } else if (appointment.status === 'scheduled'
      && startMs > nowMs && startMs - nowMs <= 7 * DAY_MS) {
      // Fora da janela do lembrete, pede a confirmação uma única vez.
      push({ ...base, kind: 'confirmation', dispatchKey: `confirmation:${appointment.id}` }, values);
    } else if (appointment.status === 'cancelled') {
      const updatedMs = new Date(appointment.updatedAt).getTime();
      const recentlyCancelled = Number.isFinite(updatedMs) && nowMs - updatedMs <= 7 * DAY_MS;
      if (recentlyCancelled && startMs > nowMs - DAY_MS) {
        push({ ...base, kind: 'cancellation', dispatchKey: `cancellation:${appointment.id}` }, values);
      }
    }
  });

  // Recuperação de inativos: última visita antiga, com telefone, sem
  // horário futuro marcado e sem aviso já enviado para essa última visita.
  const phonesWithFutureAppointment = new Set(
    tenantAppointments
      .filter((appointment) => (appointment.status === 'scheduled' || appointment.status === 'confirmed')
        && new Date(appointment.startAt).getTime() > nowMs)
      .map((appointment) => normalizeMessagePhone(appointment.clientPhone))
      .filter((phone): phone is string => phone !== null)
  );
  const lastVisitByClient = new Map<string, Client>();
  input.clients.forEach((client) => {
    if (!normalizeMessagePhone(client.phone)) return;
    const key = clientHistoryKey(client);
    const existing = lastVisitByClient.get(key);
    if (!existing || client.timestamp > existing.timestamp) lastVisitByClient.set(key, client);
  });
  Array.from(lastVisitByClient.values())
    .filter((client) => nowMs - client.timestamp >= inactiveMs)
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(0, 50)
    .forEach((client) => {
      const phone = normalizeMessagePhone(client.phone);
      if (!phone || phonesWithFutureAppointment.has(phone)) return;
      const lastVisit = new Date(client.timestamp);
      const daysAway = Math.floor((nowMs - client.timestamp) / DAY_MS);
      push({
        kind: 'inactive',
        dispatchKey: `inactive:${phone}:${lastVisit.toISOString().slice(0, 10)}`,
        clientName: client.name,
        clientPhone: phone,
        referenceAt: lastVisit.toISOString(),
        detail: `Última visita há ${daysAway} dias · ${client.serviceType} com ${client.barberName}`
      }, {
        servico: client.serviceType,
        barbeiro: client.barberName,
        data: formatDate(lastVisit.toISOString(), input.timezone),
        hora: formatTime(lastVisit.toISOString(), input.timezone)
      });
    });

  return items.sort((a, b) => KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind]
    || new Date(a.referenceAt).getTime() - new Date(b.referenceAt).getTime()
    || a.clientName.localeCompare(b.clientName, 'pt-BR'));
};
