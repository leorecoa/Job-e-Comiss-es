import React, { useMemo } from 'react';
import { CalendarPlus, Clock, MessageCircle } from 'lucide-react';
import type { Appointment, Client, Vale } from '../types';
import { formatCurrency } from '../utils';
import { operationalTime } from '../utils/operationalTime';
import { buildTodaySummary, formatChangeVsYesterday, greetingForHour } from '../utils/todaySummary';
import { appointmentStatusLabels } from './DailySchedule';
import { Badge, Button, EmptyState, InlineNotice, Skeleton, Surface } from './ui';

interface OwnerTodayPanelProps {
  ownerName: string;
  clients: Client[];
  vales: Vale[];
  valesAvailable?: boolean;
  appointments: Appointment[];
  commissionRate: number;
  financialDate: string;
  financialTimezone?: string;
  operationalDateKey: string;
  operationalTimezone?: string | null;
  remoteOwner: boolean;
  selectedBarberFilter: string;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onNewAppointment: () => void;
  newAppointmentDisabled?: boolean;
  newAppointmentDisabledReason?: string;
  onOpenAgenda: () => void;
  onOpenMessages?: () => void;
}

const formatTime = (iso: string, remoteOwner: boolean, timezone?: string | null) => {
  if (remoteOwner) return timezone ? operationalTime(iso, timezone) : '--:--';
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
};

/**
 * Tela Hoje (redesign, etapa 5b): saudação, 4 indicadores do dia e linha
 * do tempo da agenda, só com dados já carregados no cliente. A ação
 * primária abre o fluxo de agendamento existente em um toque.
 */
export const OwnerTodayPanel: React.FC<OwnerTodayPanelProps> = ({
  ownerName,
  clients,
  vales,
  valesAvailable = false,
  appointments,
  commissionRate,
  financialDate,
  financialTimezone,
  operationalDateKey,
  operationalTimezone,
  remoteOwner,
  selectedBarberFilter,
  loading,
  error,
  onRetry,
  onNewAppointment,
  newAppointmentDisabled = false,
  newAppointmentDisabledReason,
  onOpenAgenda,
  onOpenMessages
}) => {
  const { kpis, timeline } = useMemo(() => buildTodaySummary({
    clients, vales, appointments, commissionRate, financialDate, financialTimezone,
    operationalDateKey, operationalTimezone, remoteOwner, selectedBarberFilter
  }), [clients, vales, appointments, commissionRate, financialDate, financialTimezone,
    operationalDateKey, operationalTimezone, remoteOwner, selectedBarberFilter]);

  const firstName = ownerName.trim().split(/\s+/)[0] || ownerName;
  const revenueChange = formatChangeVsYesterday(kpis.revenueChangeVsYesterday);
  const appointmentsChange = formatChangeVsYesterday(kpis.appointmentsChangeVsYesterday);

  const cards = [
    {
      label: 'Atendimentos hoje',
      value: String(kpis.appointmentsToday),
      detail: appointmentsChange || `${kpis.completedToday} concluído${kpis.completedToday === 1 ? '' : 's'}`
    },
    {
      label: 'Faturamento do dia',
      value: formatCurrency(kpis.revenueToday),
      detail: revenueChange || 'sem base de ontem para comparar'
    },
    {
      label: 'Comissão estimada do dia',
      value: formatCurrency(kpis.commissionBalanceToday),
      detail: valesAvailable
        ? 'com vales registrados descontados; não confirma repasse'
        : 'sem desconto de vales neste ambiente; não confirma repasse'
    },
    {
      label: 'Ticket médio',
      value: formatCurrency(kpis.averageTicketToday),
      detail: kpis.completedToday > 0 ? 'por atendimento concluído' : 'sem atendimento concluído hoje'
    }
  ];

  return (
    <section className="ui-today" aria-labelledby="owner-today-title">
      <div className="ui-today-heading">
        <div>
          <h2 id="owner-today-title">{greetingForHour(new Date().getHours())}, {firstName}</h2>
          <p>Este é o resumo de hoje na barbearia.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onOpenMessages && (
            <Button variant="secondary" type="button" onClick={onOpenMessages}>
              <MessageCircle size={18} aria-hidden="true" /> Mensagens
            </Button>
          )}
        <Button
          type="button"
          onClick={onNewAppointment}
          disabled={newAppointmentDisabled}
          title={newAppointmentDisabled ? newAppointmentDisabledReason : undefined}
          className="ui-today-primary"
        >
          <CalendarPlus size={18} aria-hidden="true" /> Agendar cliente
        </Button>
        </div>
      </div>

      {error && (
        <InlineNotice tone="error" className="ui-today-error">
          <span>{error}</span>
          <Button variant="secondary" size="sm" type="button" onClick={onRetry}>Tentar novamente</Button>
        </InlineNotice>
      )}

      {loading ? (
        <div className="ui-today-loading" role="status" aria-live="polite" aria-busy="true">
          <span className="ui-today-loading-label">Carregando o resumo de hoje…</span>
          <div className="ui-today-kpis" aria-hidden="true">
            {[0, 1, 2, 3].map((index) => <Skeleton key={index} height="7rem" />)}
          </div>
          <Skeleton height="10rem" />
        </div>
      ) : (
        <>
          <div className="ui-today-kpis">
            {cards.map((card) => (
              <Surface key={card.label} className="ui-today-kpi">
                <span className="ui-today-kpi-label">{card.label}</span>
                <strong className="ui-today-kpi-value">{card.value}</strong>
                <span className="ui-today-kpi-detail">{card.detail}</span>
              </Surface>
            ))}
          </div>

          <Surface className="ui-today-timeline-card">
            <div className="ui-today-timeline-heading">
              <h3>Agenda de hoje</h3>
              <Button variant="ghost" size="sm" type="button" onClick={onOpenAgenda}>Abrir agenda</Button>
            </div>
            {timeline.length === 0 ? (
              <EmptyState
                title="Nenhum horário para hoje."
                description="Quando um cliente agendar pelo link público ou você criar um agendamento, ele aparece aqui."
                action={(
                  <Button
                    type="button"
                    className="mt-5"
                    onClick={onNewAppointment}
                    disabled={newAppointmentDisabled}
                    title={newAppointmentDisabled ? newAppointmentDisabledReason : undefined}
                  >
                    Agendar cliente
                  </Button>
                )}
              />
            ) : (
              <ol className="ui-today-timeline">
                {timeline.map((appointment) => (
                  <li key={appointment.id} className="ui-today-timeline-item">
                    <span className="ui-today-timeline-time">
                      <Clock size={15} aria-hidden="true" />
                      {formatTime(appointment.startAt, remoteOwner, operationalTimezone)}
                    </span>
                    <span className="ui-today-timeline-copy">
                      <strong>{appointment.clientName}</strong>
                      <span>{appointment.serviceType} · {appointment.barberName}</span>
                    </span>
                    <Badge className={`ui-appointment-status ui-appointment-status-${appointment.status}`}>
                      {appointmentStatusLabels[appointment.status]}
                    </Badge>
                  </li>
                ))}
              </ol>
            )}
          </Surface>
        </>
      )}
    </section>
  );
};
