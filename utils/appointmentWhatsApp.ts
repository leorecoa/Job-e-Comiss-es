import type { Appointment } from '../types';
import { getBrazilianWhatsAppUrl } from './brazilianPhone';

/**
 * Link de confirmação do agendamento para o WhatsApp do cliente. O número
 * salvo em formato nacional ganha o código do Brasil (55) e o já
 * internacional não duplica o código.
 */
export const buildWhatsAppLink = (appointment: Appointment): string | null => {
  const localDate = new Date(appointment.startAt);
  const date = localDate.toLocaleDateString('pt-BR');
  const time = localDate.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit'
  });
  const message = `Olá, ${appointment.clientName}. Seu horário com ${appointment.barberName} está agendado para ${date} às ${time}. Serviço: ${appointment.serviceType}.`;
  return getBrazilianWhatsAppUrl(appointment.clientPhone, message);
};
