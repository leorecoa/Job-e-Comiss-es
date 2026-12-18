import type { Appointment, Client, Vale } from '../types';
import { calculateClientCommission, getFinancialBarberKey } from '../utils';
import { addCalendarDays, financialDateKey } from './financialTimezone';
import { operationalDate } from './operationalTime';
import { getAppointmentDateInput } from '../scheduling';

/**
 * Resumo da tela Hoje (redesign, etapa 5b) calculado só com dados que já
 * estão no cliente: registros financeiros (`clients`), vales operacionais
 * e agendamentos carregados. Nenhuma consulta nova é feita aqui.
 */

export interface TodaySummaryInput {
  clients: Client[];
  vales: Vale[];
  appointments: Appointment[];
  commissionRate: number;
  /** Dia financeiro exibido (YYYY-MM-DD); normalmente hoje. */
  financialDate: string;
  financialTimezone?: string;
  /** Dia operacional exibido (YYYY-MM-DD), para a linha do tempo. */
  operationalDateKey: string;
  operationalTimezone?: string | null;
  /** No modo remoto o dia do agendamento usa o fuso operacional. */
  remoteOwner: boolean;
  /** Filtro de barbeiro financeiro ('TODOS' ou chave de getFinancialBarberKey). */
  selectedBarberFilter: string;
}

export interface TodayKpis {
  /** Agendamentos do dia operacional, sem cancelados. */
  appointmentsToday: number;
  /** Registros financeiros concluídos no dia financeiro. */
  completedToday: number;
  revenueToday: number;
  /** Comissão calculada do dia menos vales do dia (não confirma repasse). */
  commissionBalanceToday: number;
  averageTicketToday: number;
  /** Variação do faturamento vs. ontem; null sem base de comparação. */
  revenueChangeVsYesterday: number | null;
  appointmentsChangeVsYesterday: number | null;
}

export interface TodaySummary {
  kpis: TodayKpis;
  /** Linha do tempo do dia operacional, em ordem cronológica. */
  timeline: Appointment[];
}

const changeRatio = (today: number, yesterday: number): number | null => (
  yesterday > 0 ? (today - yesterday) / yesterday : null
);

export const buildTodaySummary = (input: TodaySummaryInput): TodaySummary => {
  const {
    clients, vales, appointments, commissionRate, financialDate, financialTimezone,
    operationalDateKey, operationalTimezone, remoteOwner, selectedBarberFilter
  } = input;
  const yesterdayKey = addCalendarDays(financialDate, -1);

  const matchesBarber = (record: Pick<Client, 'barberId' | 'barberName'>) => (
    selectedBarberFilter === 'TODOS' || getFinancialBarberKey(record) === selectedBarberFilter
  );

  const dayClients = (dayKey: string) => clients.filter((client) => (
    client.timestamp
    && financialDateKey(client.timestamp, financialTimezone) === dayKey
    && matchesBarber(client)
  ));
  const todayClients = dayClients(financialDate);
  const yesterdayClients = dayClients(yesterdayKey);

  const revenueToday = todayClients.reduce((acc, client) => acc + client.totalValue, 0);
  const revenueYesterday = yesterdayClients.reduce((acc, client) => acc + client.totalValue, 0);
  const grossCommission = todayClients.reduce(
    (acc, client) => acc + calculateClientCommission(client, commissionRate), 0
  );
  const valesToday = vales
    .filter((vale) => vale.timestamp
      && financialDateKey(vale.timestamp, financialTimezone) === financialDate
      && matchesBarber(vale))
    .reduce((acc, vale) => acc + vale.value, 0);

  const appointmentDayKey = (appointment: Appointment): string | null => {
    if (!remoteOwner) return getAppointmentDateInput(appointment);
    return operationalTimezone ? operationalDate(appointment.startAt, operationalTimezone) : null;
  };
  const dayAppointments = (dayKey: string) => appointments
    .filter((appointment) => appointmentDayKey(appointment) === dayKey
      && appointment.status !== 'cancelled')
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());

  const timeline = operationalDateKey ? dayAppointments(operationalDateKey) : [];
  const yesterdayAppointments = operationalDateKey
    ? dayAppointments(addCalendarDays(operationalDateKey, -1)).length
    : 0;

  return {
    timeline,
    kpis: {
      appointmentsToday: timeline.length,
      completedToday: todayClients.length,
      revenueToday,
      commissionBalanceToday: grossCommission - valesToday,
      averageTicketToday: todayClients.length > 0 ? revenueToday / todayClients.length : 0,
      revenueChangeVsYesterday: changeRatio(revenueToday, revenueYesterday),
      appointmentsChangeVsYesterday: changeRatio(timeline.length, yesterdayAppointments)
    }
  };
};

export const formatChangeVsYesterday = (ratio: number | null): string | null => {
  if (ratio === null || !Number.isFinite(ratio)) return null;
  const percent = Math.round(ratio * 100);
  if (percent === 0) return 'igual a ontem';
  return `${percent > 0 ? '+' : ''}${percent}% vs. ontem`;
};

export const greetingForHour = (hour: number): string => {
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
};
