import { Barbershop } from '../types';
import { getPublicBookingWorkdayForDate } from './scheduling';

/**
 * Datas do fluxo público de agendamento: rótulos, atalhos e faixa de dias.
 * Extraído de publicBookingFlow sem mudança de comportamento; o módulo
 * original reexporta tudo para compatibilidade dos importadores.
 */

export const formatPublicBookingDateLabel = (dateInput: string): string => {
  const [year, month, day] = dateInput.split('-').map(Number);

  if (!year || !month || !day) {
    return 'Selecione uma data';
  }

  return new Date(year, month - 1, day).toLocaleDateString('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit'
  });
};

const WEEKDAY_LONG_LABELS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MONTH_LONG_LABELS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Data por extenso para a confirmação/sucesso: "sexta, 18 de dezembro". */
export const formatPublicBookingLongDateLabel = (dateInput: string): string => {
  const [year, month, day] = dateInput.split('-').map(Number);
  if (!year || !month || !day) return 'Selecione uma data';
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAY_LONG_LABELS[weekday]}, ${day} de ${MONTH_LONG_LABELS[month - 1]}`;
};

/** Data e hora por extenso da reserva criada, no fuso operacional da barbearia. */
export const formatPublicBookingLongDateTimeLabel = (isoDate: string, timeZone?: string | null): string => {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return 'Horário agendado';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  const dateLabel = formatPublicBookingLongDateLabel(`${part('year')}-${part('month')}-${part('day')}`);
  const timeLabel = date.toLocaleTimeString('pt-BR', {
    timeZone: timeZone || undefined, hour: '2-digit', minute: '2-digit'
  });
  return `${dateLabel} às ${timeLabel}`;
};

export const formatPublicBookingDateTimeLabel = (isoDate: string, timeZone?: string | null): string => {
  const date = new Date(isoDate);

  if (Number.isNaN(date.getTime())) {
    return 'Horário agendado';
  }

  return `${date.toLocaleDateString('pt-BR', { timeZone: timeZone || undefined })} às ${date.toLocaleTimeString('pt-BR', {
    timeZone: timeZone || undefined,
    hour: '2-digit',
    minute: '2-digit'
  })}`;
};


export type PublicBookingDateShortcut = {
  key: 'today' | 'tomorrow' | 'saturday';
  label: string;
  date: string;
  dateLabel: string;
  /** Só é true quando os horários da barbearia são conhecidos nesta tela. */
  closed: boolean;
  hoursLabel: string | null;
};

export const addDaysToDateString = (dateInput: string, days: number): string => {
  const [year, month, day] = dateInput.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};

/**
 * Atalhos Hoje / Amanhã / Sábado (o sábado desta semana; se hoje é sábado, hoje).
 * `businessHours` só deve vir preenchido quando os horários exibidos nesta tela
 * são os reais da barbearia: aí dia fechado aparece como fechado e o botão
 * desabilita. Sem horários conhecidos, o atalho só escolhe a data e quem diz
 * se há atendimento é a consulta de disponibilidade, como já acontecia.
 */
export const getPublicBookingDateShortcuts = (
  today: string,
  businessHours?: Barbershop['businessHours'] | null
): PublicBookingDateShortcut[] => {
  const [year, month, day] = today.split('-').map(Number);
  if (!year || !month || !day) return [];

  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const daysUntilSaturday = (6 - weekday + 7) % 7;
  const shortcuts: Array<Omit<PublicBookingDateShortcut, 'dateLabel' | 'closed' | 'hoursLabel'>> = [
    { key: 'today', label: 'Hoje', date: today },
    { key: 'tomorrow', label: 'Amanhã', date: addDaysToDateString(today, 1) },
    { key: 'saturday', label: 'Sábado', date: addDaysToDateString(today, daysUntilSaturday) }
  ];

  return shortcuts.map((shortcut) => {
    const [, shortcutMonth, shortcutDay] = shortcut.date.split('-');
    const workday = businessHours ? getPublicBookingWorkdayForDate(shortcut.date, businessHours) : null;
    return {
      ...shortcut,
      dateLabel: `${shortcutDay}/${shortcutMonth}`,
      closed: Boolean(businessHours) && !workday,
      hoursLabel: workday ? `${workday.start}–${workday.end}` : null
    };
  });
};

export type PublicBookingDateOption = {
  date: string;
  weekdayLabel: string;
  dayLabel: string;
  monthLabel: string;
  relativeLabel: 'Hoje' | 'Amanhã' | null;
  /** Só é true quando os horários da barbearia são conhecidos nesta tela. */
  closed: boolean;
  hoursLabel: string | null;
};

const WEEKDAY_LABELS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export const MONTH_LABELS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/**
 * Faixa horizontal dos próximos 14 dias a partir de hoje. Dia fechado só é
 * marcado quando os horários reais são conhecidos nesta tela (modo local);
 * no modo remoto quem responde pela disponibilidade é a API, como antes.
 */
export const getPublicBookingDateStrip = (
  today: string,
  businessHours?: Barbershop['businessHours'] | null,
  days = 14
): PublicBookingDateOption[] => {
  const [year, month, day] = today.split('-').map(Number);
  if (!year || !month || !day) return [];

  return Array.from({ length: days }, (_, offset) => {
    const date = addDaysToDateString(today, offset);
    const [optionYear, optionMonth, optionDay] = date.split('-').map(Number);
    const weekday = new Date(Date.UTC(optionYear, optionMonth - 1, optionDay)).getUTCDay();
    const workday = businessHours ? getPublicBookingWorkdayForDate(date, businessHours) : null;
    return {
      date,
      weekdayLabel: WEEKDAY_LABELS[weekday],
      dayLabel: String(optionDay).padStart(2, '0'),
      monthLabel: MONTH_LABELS[optionMonth - 1],
      relativeLabel: offset === 0 ? 'Hoje' : offset === 1 ? 'Amanhã' : null,
      closed: Boolean(businessHours) && !workday,
      hoursLabel: workday ? `${workday.start}–${workday.end}` : null
    };
  });
};

