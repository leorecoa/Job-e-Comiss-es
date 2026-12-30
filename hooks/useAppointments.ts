import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { Appointment, AppSettings, Client } from '../types';
import { APPOINTMENT_STORAGE_KEY, getAppointmentDateInput } from '../utils/scheduling';
import { getBarbershopBySlug } from '../services/barbershopRepository';
import { listInternalAppointments } from '../services/appointmentRepository';
import { listFinancialRecords, mapFinancialRecordToClient } from '../services/financialRecordRepository';
import { listBarbers } from '../services/barberRepository';
import { listPublicBarbers } from '../services/publicBarbers';
import { listPublicServices, listServices } from '../services/serviceRepository';
import { canAccessInternalPanel, type AuthSession } from '../services/authRepository';
import { isSupabaseConfigured, shouldUseLocalFallback } from '../lib/supabase';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import { operationalDate } from '../utils/operationalTime';
import { publishFinancialClientsStatus } from '../utils/financialDataStatus';
import { publishPublicCatalogStatus, registerPublicCatalogRetry } from '../utils/publicCatalogStatus';
import {
  getInitialAppointments,
  normalizeSettings,
  SAFE_PUBLIC_BOOKING_SHOP_NAME
} from '../utils/appBootstrap';
import { useAppointmentHandlers } from './useAppointmentHandlers';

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
 * do catálogo é a mesma de antes. Os handlers de abrir/salvar/criar/
 * editar/status/cancelar ficam em hooks/useAppointmentHandlers.ts.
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
    // Atualização funcional: a inicialização roda depois da primeira
    // pintura e não pode sobrescrever a escolha que o dono já fez nesse
    // intervalo; só corrige seleção vazia ou fora da lista atual.
    setSelectedScheduleBarber((current) => (
      current && scheduleBarberOptions.some(barber => barber.id === current)
        ? current
        : scheduleBarberOptions[0].id
    ));
  }, [scheduleBarberOptions]);
  const {
    handleOpenAppointment, handleSaveAppointment,
    handleCreateBarberAppointment, handleCreatePublicAppointment,
    handleEditAppointment, handleAppointmentStatusChange,
    handleCancelAppointment
  } = useAppointmentHandlers({
    scheduleBarberOptions, appointments, editingAppointment, settings,
    ownerOperationalTimezone, getOwnerCatalogBarbershopId, setAppointments,
    setClients, setSelectedDate, setSelectedScheduleBarber,
    setEditingAppointment, setAppointmentModalOpen, setAppointmentReadOnly,
    setSettingsModalOpen, addToast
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
