import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { Appointment, AppointmentStatus, AppSettings, Client } from '../types';
import { generateId } from '../utils';
import {
  APPOINTMENT_STORAGE_KEY,
  createAppointmentConflictError,
  getAppointmentDateInput,
  hasAppointmentConflict,
  isAppointmentConflictError,
  PUBLIC_BOOKING_APPOINTMENT_CONFLICT_MESSAGE
} from '../utils/scheduling';
import { getBarbershopBySlug } from '../services/barbershopRepository';
import { createAppointment as createAppointmentRecord, createBarberAppointment, createPublicAppointment, listInternalAppointments, OWNER_CREATE_UNCONFIRMED_MESSAGE, updateAppointment as updateAppointmentRecord } from '../services/appointmentRepository';
import { listFinancialRecords, mapFinancialRecordToClient } from '../services/financialRecordRepository';
import { useAppointmentStatusChange } from './useAppointmentStatusChange';
import { listBarbers } from '../services/barberRepository';
import { listPublicBarbers } from '../services/publicBarbers';
import { listPublicServices, listServices } from '../services/serviceRepository';
import { canAccessInternalPanel, type AuthSession } from '../services/authRepository';
import { isSupabaseConfigured, shouldUseLocalFallback } from '../lib/supabase';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import { operationalDate } from '../utils/operationalTime';
import { publishFinancialClientsStatus } from '../utils/financialDataStatus';
import { publishPublicCatalogStatus, registerPublicCatalogRetry } from '../utils/publicCatalogStatus';
import { SUBSCRIPTION_BLOCKED_MESSAGE } from '../utils/subscription';
import {
  getInitialAppointments,
  normalizeSettings,
  SAFE_PUBLIC_BOOKING_SHOP_NAME,
  scopeOwnerAppointmentToTenant
} from '../utils/appBootstrap';

interface UseAppointmentsParams {
  authSession: AuthSession | null;
  isAuthLoading: boolean;
  isPublicBookingRoute: boolean;
  publicBookingSlug: string | undefined;
  settings: AppSettings;
  clients: Client[];
  setClients: Dispatch<SetStateAction<Client[]>>;
  setSettings: Dispatch<SetStateAction<AppSettings>>;
  ownerOperationalTimezone: string | null | undefined;
  getOwnerCatalogBarbershopId: () => string | undefined;
  selectedDate: string;
  setSelectedDate: (day: string) => void;
  selectedScheduleBarber: string;
  setSelectedScheduleBarber: Dispatch<SetStateAction<string>>;
  editingAppointment: Appointment | null;
  setEditingAppointment: Dispatch<SetStateAction<Appointment | null>>;
  setAppointmentModalOpen: Dispatch<SetStateAction<boolean>>;
  setAppointmentReadOnly: Dispatch<SetStateAction<boolean>>;
  setSettingsModalOpen: Dispatch<SetStateAction<boolean>>;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * Agenda/agendamentos: estado da lista, carregamento remoto e público
 * (com barbeiros, serviços e financeiro que acompanham a carga),
 * persistência local, opções de barbeiro da agenda, agendamentos
 * filtrados do dia e handlers de abrir/salvar/criar (dono, barbeiro e
 * público)/editar/status/cancelar.
 * Extraído do App.tsx sem mudança de comportamento (etapa 11 da quebra
 * gradual): mesmas mensagens, mesma lógica e mesmos efeitos; o App
 * apenas injeta sessão, rota pública, configurações/clientes, timezone
 * operacional, seleção de data/barbeiro da agenda, estado do modal de
 * agendamento e addToast. scheduleBarberOptions e filteredAppointments
 * vieram junto porque dependem de appointments e o handler de abrir a
 * agenda depende das opções (evita dependência circular com o App).
 * Os efeitos passam a ser registrados no ponto da chamada do hook
 * (após autenticação, catálogo, setup e seleção de data, antes dos
 * efeitos de navegação, persistência local dos demais dados, redirect
 * de onboarding e tour do App, com os quais não interagem); a ordem
 * relativa entre eles (persistência local, carregamento remoto e
 * seleção automática do barbeiro da agenda) e em relação aos efeitos
 * do catálogo é a mesma de antes.
 */
export const useAppointments = ({
  authSession,
  isAuthLoading,
  isPublicBookingRoute,
  publicBookingSlug,
  settings,
  clients,
  setClients,
  setSettings,
  ownerOperationalTimezone,
  getOwnerCatalogBarbershopId,
  selectedDate,
  setSelectedDate,
  selectedScheduleBarber,
  setSelectedScheduleBarber,
  editingAppointment,
  setEditingAppointment,
  setAppointmentModalOpen,
  setAppointmentReadOnly,
  setSettingsModalOpen,
  addToast
}: UseAppointmentsParams) => {
  const [appointments, setAppointments] = useState<Appointment[]>(() => (
    getInitialAppointments(localStorage, shouldUseLocalFallback)
  ));
  const loadedBarbershopRef = useRef<string | undefined>(undefined);
  const [isAppointmentsLoading, setAppointmentsLoading] = useState(false);
  const [appointmentsError, setAppointmentsError] = useState<string | null>(null);
  const [publicCatalogRevision, setPublicCatalogRevision] = useState(0);

  useEffect(() => {
    registerPublicCatalogRetry(() => setPublicCatalogRevision((revision) => revision + 1));
    return () => registerPublicCatalogRetry(null);
  }, []);

  const scheduleBarberOptions = useMemo(() => {
    if (!shouldUseLocalFallback) {
      const options = new Map<string, string>();
      (settings.barbers || []).forEach(barber => options.set(barber.id, barber.name));
      appointments.forEach(appointment => {
        if (appointment.barberId && !options.has(appointment.barberId)) options.set(appointment.barberId, appointment.barberName);
      });
      return Array.from(options, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    }
    const names = new Set<string>();
    // Extract names from BarberOption[]
    (settings.barbers || []).forEach(barber => {
      if (barber.name?.trim()) names.add(barber.name.trim());
    });
    appointments.forEach(appointment => {
      if (appointment.barberName?.trim()) names.add(appointment.barberName.trim());
    });
    clients.forEach(client => {
      if (client.barberName?.trim()) names.add(client.barberName.trim());
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(name => ({ id: name, name }));
  }, [settings.barbers, appointments, clients]);

  const filteredAppointments = useMemo(() => {
    return appointments.filter(appointment => {
      if (!selectedScheduleBarber || (shouldUseLocalFallback ? appointment.barberName : appointment.barberId) !== selectedScheduleBarber) return false;
      if (!shouldUseLocalFallback) {
        // Without a configured calendar, show history without inventing a browser-local day.
        return !ownerOperationalTimezone || operationalDate(appointment.startAt, ownerOperationalTimezone) === selectedDate;
      }
      return getAppointmentDateInput(appointment) === selectedDate;
    });
  }, [appointments, selectedDate, selectedScheduleBarber, ownerOperationalTimezone]);

  useEffect(() => {
    if (shouldUseLocalFallback) {
      localStorage.setItem(APPOINTMENT_STORAGE_KEY, JSON.stringify(appointments));
    }
  }, [appointments]);

  useEffect(() => {
    let active = true;

    const loadRemoteData = async () => {
      if (!isSupabaseConfigured) return;
      if (!isPublicBookingRoute && (isAuthLoading || !canAccessInternalPanel(authSession, true))) return;

      setAppointmentsLoading(true);
      setAppointmentsError(null);
      if (isPublicBookingRoute) publishPublicCatalogStatus('loading', publicBookingSlug ?? null);
      if (!isPublicBookingRoute) publishFinancialClientsStatus('loading');
      try {
        // Determine barbershopId for filtering remote data
        let currentBarbershopId: string | undefined;
        let currentShopName: string | undefined;
        if (isPublicBookingRoute) {
          if (!publicBookingSlug) {
            if (!active) return;
            setAppointments([]);
            setSettings(prev => normalizeSettings({
              ...prev,
              shopName: SAFE_PUBLIC_BOOKING_SHOP_NAME,
              barbers: [],
              services: []
            }));
            return;
          }

          const publicBarbershop = await getBarbershopBySlug(publicBookingSlug);
          if (!publicBarbershop) {
            publishPublicCatalogStatus('idle', publicBookingSlug);
            if (!active) return;
            setAppointments([]);
            setSettings(prev => normalizeSettings({
              ...prev,
              shopName: SAFE_PUBLIC_BOOKING_SHOP_NAME,
              barbers: [],
              services: []
            }));
            return;
          }
          currentBarbershopId = publicBarbershop?.id;
          currentShopName = publicBarbershop.name;
        } else if (authSession?.barbershopId) { // For internal dashboards
          currentBarbershopId = authSession.barbershopId;
          // Trocar de barbearia limpa o financeiro da anterior antes da
          // carga: relatório nunca mistura nem exporta dado de outra loja.
          if (loadedBarbershopRef.current && loadedBarbershopRef.current !== currentBarbershopId) {
            setClients([]);
            setAppointments([]);
          }
          loadedBarbershopRef.current = currentBarbershopId;
        }

        if (isPublicBookingRoute && !currentBarbershopId) {
          throw new Error('Barbearia não encontrada ou indisponível.');
        }

        const [remoteAppointments, remoteBarbers, remoteServices] = await Promise.all([ //
          isPublicBookingRoute ? Promise.resolve([]) : listInternalAppointments(currentBarbershopId, authSession?.barberId),
          isPublicBookingRoute
            ? listPublicBarbers(publicBookingSlug!, currentBarbershopId)
            : listBarbers(currentBarbershopId),
          isPublicBookingRoute
            ? listPublicServices(publicBookingSlug!, currentBarbershopId)
            : listServices(currentBarbershopId)
        ]);

        const remoteFinancialRecords = isPublicBookingRoute
          ? []
          : await listFinancialRecords(currentBarbershopId || '');

        if (!active) return;
        setAppointments(remoteAppointments);
        if (!isPublicBookingRoute) publishFinancialClientsStatus('ready');
        if (!isPublicBookingRoute) {
          setClients(remoteFinancialRecords.flatMap((record) => {
            const appointment = remoteAppointments.find((item) => item.id === record.appointment_id);
            return appointment ? [mapFinancialRecordToClient(record, appointment)] : [];
          }));
        }
        setSettings(prev => normalizeSettings({
          ...prev,
          ...(isPublicBookingRoute ? { shopName: currentShopName || SAFE_PUBLIC_BOOKING_SHOP_NAME } : {}),
          barbers: remoteBarbers,
          services: remoteServices
        }));
        if (isPublicBookingRoute) publishPublicCatalogStatus('ready', publicBookingSlug ?? null);
      } catch (error) {
        if (!active) return;
        if (!isPublicBookingRoute) publishFinancialClientsStatus('error');
        if (isPublicBookingRoute) publishPublicCatalogStatus('error', publicBookingSlug ?? null);
        logOperationalError(isPublicBookingRoute ? 'public-booking:load-data' : 'dashboard:load-appointments', error);
        setAppointmentsError(getOperationalErrorMessage(
          error,
          isPublicBookingRoute
            ? 'Não foi possível carregar a disponibilidade da barbearia. Tente novamente.'
            : 'Não foi possível carregar os agendamentos. Tente novamente.',
          { authExpiredMessage: isPublicBookingRoute ? undefined : 'Sua sessão pode ter expirado. Entre novamente.', networkMessage: 'Não foi possível conectar. Verifique sua internet e tente novamente.' }
        ));
      } finally {
        if (active) setAppointmentsLoading(false);
      }
    };

    loadRemoteData();
    return () => {
      active = false;
    };
  }, [authSession, isAuthLoading, isPublicBookingRoute, publicBookingSlug, publicCatalogRevision]);

  useEffect(() => {
    if (scheduleBarberOptions.length === 0) return;
    if (!selectedScheduleBarber || !scheduleBarberOptions.some(barber => barber.id === selectedScheduleBarber)) {
      setSelectedScheduleBarber(scheduleBarberOptions[0].id);
    }
  }, [selectedScheduleBarber, scheduleBarberOptions]);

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
    appointments,
    isAppointmentsLoading,
    appointmentsError,
    scheduleBarberOptions,
    filteredAppointments,
    handleOpenAppointment,
    handleSaveAppointment,
    handleCreateBarberAppointment,
    handleCreatePublicAppointment,
    handleEditAppointment,
    handleAppointmentStatusChange,
    handleCancelAppointment
  };
};
