import React, { useState } from 'react';
import { CheckCircle, Clock, Edit3, MessageCircle, RotateCcw, UserCheck, UserX, XCircle } from 'lucide-react';
import { Appointment, AppointmentStatus, BarberOption } from '../types';
import { buildWhatsAppLink } from '../utils/scheduling';
import { formatCurrency } from '../utils';
import { operationalTime } from '../utils/operationalTime';
import { FUTURE_APPOINTMENT_STATUS_MESSAGE, isFutureAppointment } from '../utils/appointmentStatus';
import { Badge, Button, ConfirmDialog, EmptyState, Input, Label, Select, Surface } from './ui';

interface DailyScheduleProps {
  appointments: Appointment[];
  selectedDate: string;
  selectedBarber: string;
  barberOptions: (string | BarberOption)[];
  onDateChange: (date: string) => void;
  onBarberChange: (barber: string) => void;
  onNew: () => void;
  onEdit: (appointment: Appointment) => void;
  onStatusChange: (appointment: Appointment, status: AppointmentStatus) => Promise<void> | void;
  onCancel: (appointment: Appointment) => Promise<void> | void;
  remoteOwner?: boolean;
  operationalTimezone?: string | null;
  /** Bloqueio suave (E3): agenda visível, sem novos agendamentos. */
  newAppointmentDisabled?: boolean;
  newAppointmentDisabledReason?: string;
}

export const appointmentStatusLabels: Record<AppointmentStatus, string> = {
  scheduled: 'Agendado',
  confirmed: 'Confirmado',
  completed: 'Concluído',
  cancelled: 'Cancelado',
  no_show: 'Não veio'
};

const formatAppointmentTime = (iso: string) => (
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
);

/**
 * Semana (segunda a domingo) que contém a data selecionada, para a faixa
 * de dias da Agenda. Só apresentação: trocar o dia usa o mesmo
 * `onDateChange` do campo de data existente.
 */
export const getScheduleWeek = (selectedDate: string): { date: string; weekday: string; day: string }[] => {
  const [year, month, day] = selectedDate.split('-').map(Number);
  if (!year || !month || !day) return [];
  const base = new Date(Date.UTC(year, month - 1, day));
  const mondayOffset = (base.getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(base);
    date.setUTCDate(base.getUTCDate() - mondayOffset + index);
    const key = date.toISOString().slice(0, 10);
    return {
      date: key,
      weekday: new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' })
        .format(date).replace('.', ''),
      day: String(date.getUTCDate())
    };
  });
};

/**
 * Post-it suave por profissional: cor determinística a partir do nome,
 * só apresentação, dentro do sistema papel/verde. O mesmo profissional
 * mantém sempre a mesma cor na agenda.
 */
const professionalPostItPalette = [
  { backgroundColor: '#dce7e0', borderLeftColor: '#1f4a38' },
  { backgroundColor: '#ece3cf', borderLeftColor: '#8a6d1f' },
  { backgroundColor: '#ecd9d2', borderLeftColor: '#a85b3f' },
  { backgroundColor: '#d9e2ec', borderLeftColor: '#3f5a78' },
  { backgroundColor: '#e2dcec', borderLeftColor: '#5f4f78' },
  { backgroundColor: '#e4e8d8', borderLeftColor: '#5c6b3f' }
] as const;

export const professionalPostItStyle = (barberName: string) => {
  let hash = 0;
  for (const char of barberName.trim().toLowerCase()) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return professionalPostItPalette[hash % professionalPostItPalette.length];
};

export const DailySchedule: React.FC<DailyScheduleProps> = ({
  appointments,
  selectedDate,
  selectedBarber,
  barberOptions,
  onDateChange,
  onBarberChange,
  onNew,
  onEdit,
  onStatusChange,
  onCancel,
  remoteOwner = false,
  operationalTimezone,
  newAppointmentDisabled = false,
  newAppointmentDisabledReason
}) => {
  const displayTime = (iso: string) => remoteOwner
    ? operationalTimezone ? operationalTime(iso, operationalTimezone) : '--:--'
    : formatAppointmentTime(iso);
  const orderedAppointments = [...appointments].sort(
    (a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime()
  );
  const [pendingCancel, setPendingCancel] = useState<Appointment | null>(null);
  const [pendingStatusId, setPendingStatusId] = useState<string | null>(null);
  // Duplo clique não dispara duas mudanças de status do mesmo agendamento.
  const runStatusChange = async (appointment: Appointment, status: AppointmentStatus) => {
    if (pendingStatusId) return;
    setPendingStatusId(appointment.id);
    try {
      await onStatusChange(appointment, status);
    } finally {
      setPendingStatusId(null);
    }
  };
  const weekDays = getScheduleWeek(selectedDate);
  const statusCounts = orderedAppointments.reduce<Partial<Record<AppointmentStatus, number>>>(
    (acc, appointment) => ({ ...acc, [appointment.status]: (acc[appointment.status] || 0) + 1 }),
    {}
  );

  return (
    <section className="ui-schedule" aria-labelledby="daily-schedule-title">
      <Surface className="ui-schedule-toolbar">
        <div className="ui-schedule-toolbar-copy">
          <span>Operação do dia</span>
          <h2 id="daily-schedule-title">Agenda do dia</h2>
          <p>Organize horários futuros sem misturar com o financeiro.</p>
        </div>

        <div className="ui-schedule-controls">
          <div className="ui-field">
            <Label htmlFor="schedule-date">Data da agenda</Label>
            <Input id="schedule-date" type="date" value={selectedDate} onChange={(event) => onDateChange(event.target.value)} />
          </div>
          <Select
            id="schedule-barber"
            label="Barbeiro"
            value={selectedBarber}
            onChange={(event) => onBarberChange(event.target.value)}
          >
            {barberOptions.map((barber) => typeof barber === 'string'
              ? <option key={barber} value={barber}>{barber}</option>
              : <option key={barber.id} value={barber.id}>{barber.name}</option>)}
          </Select>
          <Button type="button" onClick={onNew} disabled={newAppointmentDisabled}
            title={newAppointmentDisabled ? newAppointmentDisabledReason : undefined}
            className="ui-schedule-primary-action">Agendar</Button>
        </div>
      </Surface>

      {weekDays.length > 0 && (
        <div className="ui-schedule-week" role="group" aria-label="Dias da semana">
          {weekDays.map((weekDay) => (
            <button
              key={weekDay.date}
              type="button"
              className="ui-schedule-week-day"
              aria-current={weekDay.date === selectedDate ? 'date' : undefined}
              aria-label={`Ver agenda de ${weekDay.date.split('-').reverse().join('/')}`}
              onClick={() => onDateChange(weekDay.date)}
            >
              <span>{weekDay.weekday}</span>
              <strong>{weekDay.day}</strong>
            </button>
          ))}
        </div>
      )}

      {orderedAppointments.length > 0 && (
        <div className="ui-schedule-status-summary" aria-label="Resumo por status">
          {(Object.keys(appointmentStatusLabels) as AppointmentStatus[])
            .filter((status) => statusCounts[status])
            .map((status) => (
              <Badge key={status} className={`ui-appointment-status ui-appointment-status-${status}`}>
                {appointmentStatusLabels[status]}: {statusCounts[status]}
              </Badge>
            ))}
        </div>
      )}

      {remoteOwner && !operationalTimezone && <p className="ui-owner-status-info rounded-md p-3 text-sm" role="status">
        Fuso operacional não configurado. Exibindo o histórico sem filtro de data; configure o fuso para consultar horários.
      </p>}
      <div className="ui-schedule-list" aria-live="polite">
        {orderedAppointments.length === 0 ? (
          <Surface>
            <EmptyState
              title="Nenhum agendamento nesta data."
              description={selectedBarber === 'TODOS'
                ? 'Quando clientes agendarem pelo agendamento público ou você criar um agendamento manual, eles aparecerão aqui.'
                : `Quando ${barberOptions.map(barber => typeof barber === 'string' ? { id: barber, name: barber } : barber).find(barber => barber.id === selectedBarber)?.name || 'o barbeiro'} tiver agendamentos nesta data, eles aparecerão aqui.`}
              action={<Button type="button" className="mt-5" onClick={onNew} disabled={newAppointmentDisabled}
                title={newAppointmentDisabled ? newAppointmentDisabledReason : undefined}>Criar agendamento</Button>}
            />
          </Surface>
        ) : orderedAppointments.map((appointment) => {
          const whatsappLink = buildWhatsAppLink(appointment, operationalTimezone);
          const isDone = appointment.status === 'completed' || appointment.status === 'cancelled' || appointment.status === 'no_show';
          const isFuture = isFutureAppointment(appointment);
          const statusPending = pendingStatusId === appointment.id;

          return (
            <article key={appointment.id} className="ui-appointment" style={professionalPostItStyle(appointment.barberName)} aria-labelledby={`appointment-client-${appointment.id}`}>
              <div className="ui-appointment-time">
                <Clock size={16} aria-hidden="true" />
                <span>{displayTime(appointment.startAt)}</span>
                <small>até {displayTime(appointment.endAt)}</small>
              </div>

              <div className="ui-appointment-details">
                <div className="ui-appointment-heading">
                  <h3 id={`appointment-client-${appointment.id}`} title={appointment.clientName}>{appointment.clientName}</h3>
                  <Badge className={`ui-appointment-status ui-appointment-status-${appointment.status}`}>
                    {appointmentStatusLabels[appointment.status]}
                  </Badge>
                </div>
                <p>{appointment.serviceType} <span aria-hidden="true">&middot;</span> {formatCurrency(appointment.serviceValue)}</p>
                <p className="ui-appointment-barber">Profissional: {appointment.barberName}</p>
                {appointment.notes && <p className="ui-appointment-notes">{appointment.notes}</p>}
              </div>

              <div className="ui-appointment-actions" aria-label={`Ações do agendamento de ${appointment.clientName}`}>
                {whatsappLink && (
                  <a href={whatsappLink} target="_blank" rel="noreferrer" className="ui-appointment-action ui-appointment-action-success">
                    <MessageCircle size={15} aria-hidden="true" /> WhatsApp
                  </a>
                )}
                <Button variant="secondary" type="button" onClick={() => onEdit(appointment)}>
                  <Edit3 size={15} aria-hidden="true" /> {remoteOwner && (appointment.status === 'completed' || appointment.financialRecordId) ? 'Ver detalhes' : 'Editar'}
                </Button>
                {appointment.status === 'scheduled' && (
                  <Button variant="secondary" type="button" disabled={statusPending} onClick={() => void runStatusChange(appointment, 'confirmed')}>
                    <UserCheck size={15} aria-hidden="true" /> Confirmar
                  </Button>
                )}
                {appointment.status === 'cancelled' && (
                  <Button variant="secondary" type="button" disabled={statusPending}
                    title="Reativa o agendamento se o horário continuar livre e válido"
                    onClick={() => void runStatusChange(appointment, 'scheduled')}>
                    <RotateCcw size={15} aria-hidden="true" /> Reativar
                  </Button>
                )}
                {!isDone && (
                  <>
                    <Button type="button" disabled={statusPending || isFuture}
                      title={isFuture ? FUTURE_APPOINTMENT_STATUS_MESSAGE : undefined}
                      onClick={() => void runStatusChange(appointment, 'completed')}>
                      <CheckCircle size={15} aria-hidden="true" /> Concluir
                    </Button>
                    <Button variant="ghost" type="button" disabled={statusPending || isFuture}
                      title={isFuture ? FUTURE_APPOINTMENT_STATUS_MESSAGE : undefined}
                      onClick={() => void runStatusChange(appointment, 'no_show')}>
                      <UserX size={15} aria-hidden="true" /> Não veio
                    </Button>
                    <Button variant="destructive" type="button" disabled={statusPending} onClick={() => setPendingCancel(appointment)}>
                      <XCircle size={15} aria-hidden="true" /> Cancelar
                    </Button>
                  </>
                )}
              </div>
              {!isDone && isFuture && (
                <p className="ui-appointment-notes">Concluir e falta liberam a partir do horário agendado.</p>
              )}
            </article>
          );
        })}
      </div>

      <ConfirmDialog
        open={pendingCancel !== null}
        title="Cancelar este agendamento?"
        description={pendingCancel
          ? `${pendingCancel.clientName} · ${pendingCancel.serviceType} com ${pendingCancel.barberName}.`
          : undefined}
        confirmLabel="Cancelar agendamento"
        destructive
        onCancel={() => setPendingCancel(null)}
        onConfirm={() => {
          if (pendingCancel && !pendingStatusId) {
            setPendingStatusId(pendingCancel.id);
            void Promise.resolve(onCancel(pendingCancel)).finally(() => setPendingStatusId(null));
          }
          setPendingCancel(null);
        }}
      />
    </section>
  );
};
