import type { Dispatch, SetStateAction } from 'react';
import type { Appointment, AppSettings, Client } from '../types';
import {
  createAppointmentConflictError,
  getAppointmentDateInput,
  hasAppointmentConflict,
  isAppointmentConflictError,
  PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE
} from '../utils/scheduling';
import {
  createAppointment as createAppointmentRecord,
  createBarberAppointment,
  createPublicAppointment,
  listInternalAppointments,
  OWNER_CREATE_UNCONFIRMED_MESSAGE,
  updateAppointment as updateAppointmentRecord
} from '../services/appointmentRepository';
import { useAppointmentStatusChange } from './useAppointmentStatusChange';
import { shouldUseLocalFallback } from '../lib/supabase';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import { operationalDate } from '../utils/operationalTime';
import { SUBSCRIPTION_BLOCKED_MESSAGE } from '../utils/subscription';
import { scopeOwnerAppointmentToTenant } from '../utils/appBootstrap';

interface UseAppointmentHandlersParams {
  scheduleBarberOptions: { id: string; name: string }[];
  appointments: Appointment[];
  editingAppointment: Appointment | null;
  settings: AppSettings;
  ownerOperationalTimezone: string | null | undefined;
  getOwnerCatalogBarbershopId: () => string | undefined;
  setAppointments: Dispatch<SetStateAction<Appointment[]>>;
  setClients: Dispatch<SetStateAction<Client[]>>;
  setSelectedDate: (day: string) => void;
  setSelectedScheduleBarber: Dispatch<SetStateAction<string>>;
  setEditingAppointment: Dispatch<SetStateAction<Appointment | null>>;
  setAppointmentModalOpen: Dispatch<SetStateAction<boolean>>;
  setAppointmentReadOnly: Dispatch<SetStateAction<boolean>>;
  setSettingsModalOpen: Dispatch<SetStateAction<boolean>>;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * Ações da agenda: abrir, salvar (dono), criar (barbeiro e público),
 * editar, mudar status e cancelar. Extraído de useAppointments sem
 * mudança de comportamento: mesmas mensagens e mesma lógica.
 */
export const useAppointmentHandlers = ({
  scheduleBarberOptions, appointments, editingAppointment, settings,
  ownerOperationalTimezone, getOwnerCatalogBarbershopId, setAppointments,
  setClients, setSelectedDate, setSelectedScheduleBarber,
  setEditingAppointment, setAppointmentModalOpen, setAppointmentReadOnly,
  setSettingsModalOpen, addToast
}: UseAppointmentHandlersParams) => {
  const handleOpenAppointment = () => {
    if (scheduleBarberOptions.length === 0) {
      addToast('Cadastre um barbeiro antes de agendar.', 'error');
      setSettingsModalOpen(true);
      return;
    }
    setEditingAppointment(null);
    setAppointmentReadOnly(false);
    setAppointmentModalOpen(true);
  };

  const handleSaveAppointment = async (appointment: Appointment) => {
    const barbershopId = getOwnerCatalogBarbershopId();
    if (!barbershopId) {
      addToast('Sua conta não possui uma barbearia válida para agendar.', 'error');
      return;
    }

    const scopedAppointment = scopeOwnerAppointmentToTenant(appointment, barbershopId);
    const editingId = editingAppointment?.id;
    if (shouldUseLocalFallback && hasAppointmentConflict(appointments, scopedAppointment, editingId)) {
      addToast('Horário indisponível para este barbeiro.', 'error');
      return;
    }

    try {
      const creation = editingId ? null : await createAppointmentRecord(scopedAppointment, appointments);
      const savedAppointment = editingId
        ? await updateAppointmentRecord(editingId, scopedAppointment)
        : creation?.mode === 'local' ? creation.appointment : undefined;

      let agendaReloadFailed = false;
      if (creation?.mode === 'remote') {
        // The receipt is not an appointment snapshot; only the canonical read populates the agenda.
        try {
          setAppointments(await listInternalAppointments());
        } catch (error) {
          agendaReloadFailed = true;
          logOperationalError('dashboard:reload-created-appointment', error);
        }
      } else if (savedAppointment) {
        setAppointments(prev => editingId
          ? prev.map(item => item.id === editingId ? savedAppointment : item)
          : [savedAppointment, ...prev]);
      }

      const navigation = savedAppointment ?? scopedAppointment;
      if (shouldUseLocalFallback) setSelectedDate(getAppointmentDateInput(navigation));
      else if (ownerOperationalTimezone) setSelectedDate(operationalDate(navigation.startAt, ownerOperationalTimezone));
      setSelectedScheduleBarber(shouldUseLocalFallback ? navigation.barberName : navigation.barberId || '');
      setAppointmentModalOpen(false);
      setEditingAppointment(null);
      setAppointmentReadOnly(false);
      addToast(agendaReloadFailed ? 'Agendamento criado. Atualize a página para recarregar a agenda.' : editingId ? 'Agendamento atualizado!' : 'Agendamento criado!', 'success');
    } catch (error) {
      logOperationalError('dashboard:save-appointment', error);
      addToast(getOperationalErrorMessage(
        error,
        (error as { message?: string })?.message === OWNER_CREATE_UNCONFIRMED_MESSAGE
          ? OWNER_CREATE_UNCONFIRMED_MESSAGE
          : (error as { message?: string })?.message?.includes('BILLING_SUBSCRIPTION_BLOCKED')
          ? SUBSCRIPTION_BLOCKED_MESSAGE
          : (error as { message?: string })?.message?.includes('APPOINTMENT_HISTORY_PROTECTED')
          ? 'Este atendimento possui histórico financeiro e não pode ser alterado.'
          : (error as { message?: string })?.message?.includes('APPOINTMENT_ACTIVE_SLOT_CONFLICT')
          ? 'Esse horário já está ocupado para este barbeiro. Escolha outro horário.'
          : (error as { message?: string })?.message?.includes('OWNER_APPOINTMENT_INVALID_BARBER')
          ? 'Este barbeiro está inativo ou não pertence à barbearia. Para agendamento futuro, escolha um barbeiro ativo.'
          : (error as { message?: string })?.message?.includes('OWNER_APPOINTMENT_INVALID_SERVICE')
          ? 'Este serviço está inativo ou não pertence à barbearia. Para agendamento futuro, escolha um serviço ativo.'
          : (error as { message?: string })?.message?.includes('APPOINTMENT_OUTSIDE_WORKING_HOURS')
          ? 'Horário fora da jornada configurada. Encaixe fora do expediente não é permitido pela regra atual da agenda.'
          : (error as { message?: string })?.message?.includes('APPOINTMENT_INVALID_TIME')
          ? 'Horário inválido para este agendamento. Escolha um horário futuro dentro da jornada.'
          : 'Não foi possível salvar o agendamento. Tente novamente.',
        {
          authExpiredMessage: 'Sua sessão pode ter expirado. Entre novamente antes de salvar.',
          networkMessage: 'Não foi possível conectar ao Supabase para salvar o agendamento.'
        }
      ), 'error');
    }
  };

  // Function for barber to create appointments
  const handleCreateBarberAppointment = async (appointment: Appointment) => {
    if (shouldUseLocalFallback && hasAppointmentConflict(appointments, appointment)) {
      throw createAppointmentConflictError('Horário indisponível para este barbeiro.');
    }

    const savedAppointment = await createBarberAppointment(appointment, appointments);

    setAppointments(prev => [savedAppointment, ...prev]);
    setSelectedDate(getAppointmentDateInput(savedAppointment));
    setSelectedScheduleBarber(savedAppointment.barberName);
  };

  const handleCreatePublicAppointment = async (appointment: Appointment) => {
    if (shouldUseLocalFallback && hasAppointmentConflict(appointments, appointment)) {
      throw createAppointmentConflictError(PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE);
    }

    try {
      const savedAppointment = await createPublicAppointment(appointment, appointments); //
      setAppointments(prev => [savedAppointment, ...prev]);
      return savedAppointment.emailConfirmation;
    } catch (error) {
      logOperationalError('public-booking:create-appointment', error);
      if (isAppointmentConflictError(error)) {
        addToast(PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE, 'error');
      } else {
        addToast(getOperationalErrorMessage(
          error,
          'Não foi possível confirmar este horário. Tente novamente.',
          { networkMessage: 'Não foi possível conectar. Verifique sua internet e tente novamente.' }
        ), 'error');
      }
      throw error;
    }
  };

  const handleEditAppointment = (appointment: Appointment) => {
    setAppointmentReadOnly(!shouldUseLocalFallback && (appointment.status === 'completed' || Boolean(appointment.financialRecordId)));
    setEditingAppointment(appointment);
    setAppointmentModalOpen(true);
  };

  const { handleAppointmentStatusChange, handleCancelAppointment } = useAppointmentStatusChange({
    settings,
    setAppointments,
    setClients,
    addToast
  });
  return {
    handleOpenAppointment, handleSaveAppointment,
    handleCreateBarberAppointment, handleCreatePublicAppointment,
    handleEditAppointment, handleAppointmentStatusChange,
    handleCancelAppointment
  };
};
