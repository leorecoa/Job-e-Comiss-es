import type { Appointment } from '../types';
import { getBrazilianWhatsAppUrl } from './brazilianPhone';

/**
 * Link de confirmação do agendamento para o WhatsApp do cliente. O número
 * salvo em formato nacional ganha o código do Brasil (55) e o já
 * internacional não duplica o código.
 */
export const buildWhatsAppLink = (
  appointment: Appointment,
  operationalTimezone?: string | null
): string | null => {
  // Data/hora no fuso operacional da barbearia, não no fuso do aparelho
  // de quem clica: o cliente recebe o horário da loja.
  const localDate = new Date(appointment.startAt);
  const timeZone = operationalTimezone || undefined;
  const date = localDate.toLocaleDateString('pt-BR', { timeZone });
  const time = localDate.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone
  });
  const message = `Olá, ${appointment.clientName}. Seu horário com ${appointment.barberName} está agendado para ${date} às ${time}. Serviço: ${appointment.serviceType}.`;
  return getBrazilianWhatsAppUrl(appointment.clientPhone, message);
};
