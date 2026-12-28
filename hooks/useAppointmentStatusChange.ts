import { useRef, type Dispatch, type SetStateAction } from 'react';
import type { Appointment, AppointmentStatus, AppSettings, Client } from '../types';
import { generateId } from '../utils';
import { completeAppointmentFinancialRecord } from '../utils/scheduling';
import { updateAppointment as updateAppointmentRecord } from '../services/appointmentRepository';
import {
  completeAppointmentWithFinancialRecord,
  listFinancialRecords,
  mapFinancialRecordToClient
} from '../services/financialRecordRepository';
import { shouldUseLocalFallback } from '../lib/supabase';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import { FUTURE_APPOINTMENT_STATUS_MESSAGE, isFutureAppointment } from '../utils/appointmentStatus';

interface UseAppointmentStatusChangeParams {
  settings: AppSettings;
  setAppointments: Dispatch<SetStateAction<Appointment[]>>;
  setClients: Dispatch<SetStateAction<Client[]>>;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * Mudança de status do agendamento, incluindo a conclusão com registro
 * financeiro no banco. Mês fechado recusa a conclusão no servidor e a
 * mensagem orienta reabrir o mês antes; nada é lançado em duplicidade.
 */
export const useAppointmentStatusChange = ({
  settings,
  setAppointments,
  setClients,
  addToast
}: UseAppointmentStatusChangeParams) => {
const statusChangeInFlight = useRef<Set<string>>(new Set());
const handleAppointmentStatusChange = async (appointment: Appointment, status: AppointmentStatus) => {
  if (statusChangeInFlight.current.has(appointment.id)) return;
  if ((status === 'completed' || status === 'no_show') && isFutureAppointment(appointment)) {
    addToast(FUTURE_APPOINTMENT_STATUS_MESSAGE, 'error');
    return;
  }
  statusChangeInFlight.current.add(appointment.id);
  try {
    await runAppointmentStatusChange(appointment, status);
  } finally {
    statusChangeInFlight.current.delete(appointment.id);
  }
};

const runAppointmentStatusChange = async (appointment: Appointment, status: AppointmentStatus) => {
  const updatedAppointment: Appointment = {
    ...appointment,
    status,
    updatedAt: new Date().toISOString()
  };

  if (status === 'completed' && !shouldUseLocalFallback) {
    try {
      const completion = await completeAppointmentWithFinancialRecord(appointment.id);
      const completedAppointment = {
        ...updatedAppointment,
        status: 'completed' as const,
        financialRecordId: completion.financialRecordId
      };
      setAppointments(prev => prev.map(item => item.id === appointment.id ? completedAppointment : item));
      try {
        if (!appointment.barbershopId) throw new Error('Barbearia do registro financeiro indisponível.');
        const records = await listFinancialRecords(appointment.barbershopId);
        const record = records.find(item => item.id === completion.financialRecordId && item.appointment_id === appointment.id);
        if (!record || !Number.isFinite(Date.parse(record.completed_at))) {
          throw new Error('Persisted financial completion time unavailable.');
        }
        const client = mapFinancialRecordToClient(record, completedAppointment);
        setClients(prev => prev.some(item => item.appointmentId === appointment.id)
          ? prev.map(item => item.appointmentId === appointment.id ? client : item)
          : [client, ...prev]);
      } catch (error) {
        logOperationalError('dashboard:load-completed-financial-record', error);
        addToast('Atendimento concluído, mas não foi possível atualizar o financeiro. Atualize a página.', 'error');
        return;
      }
      addToast(appointment.financialRecordId
        ? 'Agendamento concluído sem duplicar financeiro.'
        : 'Agendamento concluído e financeiro lançado!', 'success');
    } catch (error) {
      logOperationalError('dashboard:complete-appointment', error);
      addToast(getOperationalErrorMessage(
        error,
        (error as { message?: string })?.message?.includes('FINANCIAL_COMPLETION_FUTURE_APPOINTMENT')
          ? FUTURE_APPOINTMENT_STATUS_MESSAGE
          : 'Não foi possível concluir o agendamento e salvar o financeiro.',
        {
          authExpiredMessage: 'Sua sessão pode ter expirado. Entre novamente antes de concluir.',
          networkMessage: 'Não foi possível conectar ao Supabase para concluir o agendamento.'
        }
      ), 'error');
    }
    return;
  }

  let patch: Partial<Appointment> = updatedAppointment;
  let createdFinancialRecord = false;
  if (status === 'completed' && !appointment.financialRecordId) {
    setClients(prev => {
      const result = completeAppointmentFinancialRecord(updatedAppointment, prev, settings, generateId);
      createdFinancialRecord = result.created;
      if (createdFinancialRecord) {
        patch = {
          ...patch,
          financialRecordId: result.clients[0]?.id
        };
      }
      return result.clients;
    });
  }

  try {
    const savedAppointment = await updateAppointmentRecord(appointment.id, patch); //
    setAppointments(prev => prev.map(item => item.id === appointment.id ? savedAppointment : item));

    if (status === 'completed') {
      addToast(createdFinancialRecord ? 'Agendamento concluído e financeiro lançado!' : 'Agendamento concluído sem duplicar financeiro.', 'success');
      return;
    }

    addToast(status === 'scheduled' && appointment.status === 'cancelled'
      ? 'Agendamento reativado.'
      : 'Status do agendamento atualizado.', 'success');
  } catch (error) {
    logOperationalError('dashboard:update-appointment-status', error);
    addToast(getOperationalErrorMessage(
      error,
      (error as { message?: string })?.message?.includes('APPOINTMENT_FUTURE_NO_SHOW')
        ? FUTURE_APPOINTMENT_STATUS_MESSAGE
        : (error as { message?: string })?.message?.includes('APPOINTMENT_ACTIVE_SLOT_CONFLICT')
        ? 'Não foi possível reativar: esse horário já está ocupado para este barbeiro.'
        : (error as { message?: string })?.message?.includes('OWNER_APPOINTMENT_INVALID_BARBER')
        ? 'Este barbeiro está inativo. Para reativar em horário futuro, escolha um barbeiro ativo.'
        : (error as { message?: string })?.message?.includes('OWNER_APPOINTMENT_INVALID_SERVICE')
        ? 'Este serviço está inativo. Para reativar em horário futuro, escolha um serviço ativo.'
        : (error as { message?: string })?.message?.includes('APPOINTMENT_OUTSIDE_WORKING_HOURS')
        ? 'Não foi possível reativar: horário fora da jornada configurada.'
        : 'Não foi possível atualizar o status do agendamento.',
      {
        authExpiredMessage: 'Sua sessão pode ter expirado. Entre novamente antes de atualizar.',
        networkMessage: 'Não foi possível conectar ao Supabase para atualizar o agendamento.'
      }
    ), 'error');
  }
};

// A confirmação de cancelamento é da tela (ConfirmDialog, etapa 6).
const handleCancelAppointment = (appointment: Appointment) => handleAppointmentStatusChange(appointment, 'cancelled');

  return { handleAppointmentStatusChange, handleCancelAppointment };
};
