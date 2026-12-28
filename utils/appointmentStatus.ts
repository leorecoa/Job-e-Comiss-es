import type { Appointment } from '../types';

/**
 * Regras de status da agenda: atendimento futuro não pode ser concluído
 * nem marcado como falta, porque isso liberaria o horário para outra
 * reserva e lançaria financeiro antes da hora. O banco repete a trava
 * (migração 066); aqui a tela bloqueia antes e explica o motivo.
 */

export const FUTURE_APPOINTMENT_STATUS_MESSAGE =
  'Este atendimento ainda não começou. Concluir ou marcar falta só é possível a partir do horário agendado.';

export const isFutureAppointment = (
  appointment: Pick<Appointment, 'startAt'>,
  now: Date = new Date()
): boolean => {
  const start = new Date(appointment.startAt).getTime();
  return Number.isFinite(start) && start > now.getTime();
};

/** Concluir/falta exigem início já alcançado (start_at <= agora). */
export const canFinishAppointment = (
  appointment: Pick<Appointment, 'startAt' | 'status'>,
  now: Date = new Date()
): boolean => (
  (appointment.status === 'scheduled' || appointment.status === 'confirmed')
  && !isFutureAppointment(appointment, now)
);
