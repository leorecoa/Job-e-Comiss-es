import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getBarbershopOperationalTimezone } from '../services/barbershopRepository';
import { operationalDate, operationalTime } from '../utils/operationalTime';
import { Appointment, AppSettings } from '../types';
import { AuthSession } from '../services/authRepository';
import {
  formatTime,
  generateId
} from '../utils';
import { getAppointmentDateInput, isAppointmentConflictError } from '../utils/scheduling';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import {
  Calendar,
  Clock,
  Plus,
  Power,
  XCircle,
  CheckCircle,
  Scissors
} from 'lucide-react';
import { AppointmentModal } from './AppointmentModal';
import { SubscriptionNoticeBanner } from './SubscriptionNoticeBanner';
import { AccountDeletionPanel } from './AccountDeletionPanel';
import { SUBSCRIPTION_BLOCKED_MESSAGE, isSubscriptionBlocking } from '../utils/subscription';
import type { SubscriptionAccess } from '../hooks/useTenantSubscription';
import { Avatar, Button, ConfirmDialog, InlineNotice, Surface } from './ui';

type BarberDashboardProps = {
  remote?: boolean;
  authSession: AuthSession;
  appointments: Appointment[];
  settings: AppSettings;
  onCreateAppointment: (appointment: Appointment) => Promise<void> | void;
  /** Bloqueio suave (E3); ausente/nulo = sem aviso (grandfather ou leitura indisponível). */
  subscriptionAccess?: SubscriptionAccess | null;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  onSignOut: (confirmLogout?: boolean) => Promise<void>;
};

export const BARBER_PROFILE_INCOMPLETE_MESSAGE = 'Seu perfil de barbeiro ainda não está vinculado a um profissional. Peça ao dono para revisar o vínculo da sua conta.';

const getTodayString = (): string => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

const BARBER_AVAILABILITY_ERRORS = new Map([
  ['APPOINTMENT_TIME_OFF_CONFLICT', 'Esse horário foi bloqueado. Consulte os horários novamente.'],
  ['APPOINTMENT_OUTSIDE_WORKING_HOURS', 'Esse horário não pertence mais à jornada disponível. Consulte os horários novamente.'],
  ['APPOINTMENT_INVALID_TIME', 'Esse horário não é mais válido. Consulte os horários novamente.'],
  ['BARBER_APPOINTMENT_INVALID_TIME', 'Esse horário não é mais válido. Consulte os horários novamente.'],
  ['BARBER_APPOINTMENT_INVALID_SERVICE', 'Esse serviço não está mais disponível. Selecione outro serviço.'],
  ['BILLING_SUBSCRIPTION_BLOCKED', SUBSCRIPTION_BLOCKED_MESSAGE]
]);

export const buildBarberOwnedAppointment = ({
  appointment,
  authSession,
  currentBarberName
}: {
  appointment: Appointment;
  authSession: AuthSession;
  currentBarberName?: string | null;
}): Appointment => {
  if (authSession.role !== 'barber') {
    throw new Error(BARBER_PROFILE_INCOMPLETE_MESSAGE);
  }

  const barbershopId = authSession.barbershopId?.trim();
  const barberId = authSession.barberId?.trim();
  const barberName = currentBarberName?.trim();

  if (!barbershopId || !barberId || !barberName) {
    throw new Error(BARBER_PROFILE_INCOMPLETE_MESSAGE);
  }

  return {
    ...appointment,
    barbershopId,
    barberId,
    barberName
  };
};

export const BarberDashboard: React.FC<BarberDashboardProps> = ({
  remote = false,
  authSession,
  appointments,
  settings,
  onCreateAppointment,
  subscriptionAccess = null,
  addToast,
  onSignOut
}) => {
  const [localDate, setLocalDate] = useState<string>(getTodayString());
  const context = `${authSession.userId}:${authSession.barbershopId}:${authSession.barberId}`;
  const [manualDate, setManualDate] = useState<{ context: string; date: string } | null>(null);
  const [zone, setZone] = useState<{ context: string; value: string | null; error: string } | null>(null);
  const operationalTimezone = zone?.context === context ? zone.value : null;
  const selectedDate = remote
    ? manualDate?.context === context ? manualDate.date : operationalTimezone ? operationalDate(new Date().toISOString(), operationalTimezone) : ''
    : localDate;
  const setSelectedDate = (date: string) => remote ? setManualDate({ context, date }) : setLocalDate(date);
  useEffect(() => {
    if (!remote || !authSession.barbershopId || !authSession.barberId) return;
    let current = true;
    void getBarbershopOperationalTimezone(authSession.barbershopId).then(
      value => { if (current) setZone({ context, value, error: '' }); },
      () => { if (current) setZone({ context, value: null, error: 'Não foi possível carregar o fuso operacional da agenda.' }); }
    );
    return () => { current = false; };
  }, [remote, context, authSession.barbershopId, authSession.barberId]);
  const [isAppointmentModalOpen, setAppointmentModalOpen] = useState(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [isSigningOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const signOutInFlightRef = useRef(false);

  const barberId = authSession.barberId;
  const hasBarbershopLink = Boolean(authSession.barbershopId?.trim());

  const currentBarber = useMemo(
    () => settings.barbers?.find((item) => item.id === barberId),
    [barberId, settings.barbers]
  );

  const barberName = useMemo(() => currentBarber?.name || 'Barbeiro', [currentBarber]);

  const barberAppointments = useMemo(() => {
    if (!barberId) return [];

    return appointments.filter((appointment) => appointment.barberId === barberId);
  }, [appointments, barberId]);

  const todayAppointments = useMemo(() => (
    barberAppointments
      .filter((appointment) => (remote ? operationalTimezone ? operationalDate(appointment.startAt, operationalTimezone) : null : getAppointmentDateInput(appointment)) === selectedDate)
      .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
  ), [barberAppointments, selectedDate, remote, operationalTimezone]);

  const upcomingAppointments = useMemo(() => {
    const now = new Date();

    return barberAppointments
      .filter((appointment) => (
        appointment.status !== 'cancelled'
        && new Date(appointment.startAt) > now
        && (remote ? operationalTimezone ? operationalDate(appointment.startAt, operationalTimezone) : null : getAppointmentDateInput(appointment)) !== selectedDate
      ))
      .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
  }, [barberAppointments, selectedDate, remote, operationalTimezone]);

  const barberScopedSettings = useMemo(() => ({
    ...settings,
    barbers: currentBarber ? [currentBarber] : []
  }), [currentBarber, settings]);

  const subscriptionBlocking = Boolean(
    subscriptionAccess && isSubscriptionBlocking(subscriptionAccess.effectiveStatus)
  );

  const handleOpenNewAppointment = () => {
    if (subscriptionBlocking) {
      addToast(SUBSCRIPTION_BLOCKED_MESSAGE, 'error');
      return;
    }
    setAppointmentModalOpen(true);
  };

  const handleSaveAppointment = async (appointment: Appointment) => {
    let appointmentForBarber: Appointment;

    try {
      appointmentForBarber = buildBarberOwnedAppointment({
        appointment,
        authSession,
        currentBarberName: barberName
      });
    } catch (error) {
      addToast(
        error instanceof Error ? error.message : BARBER_PROFILE_INCOMPLETE_MESSAGE,
        'error'
      );
      return;
    }

    try {
      await onCreateAppointment(appointmentForBarber);
      addToast('Agendamento criado!', 'success');

      setAppointmentModalOpen(false);
    } catch (error) {
      logOperationalError('barber-dashboard:save-appointment', error);
      const backendCode = typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string' ? error.message : '';
      const availabilityMessage = remote ? BARBER_AVAILABILITY_ERRORS.get(backendCode) : undefined;
      addToast(remote && isAppointmentConflictError(error) ? error.message : availabilityMessage ?? getOperationalErrorMessage(
        error,
        'Não foi possível salvar o agendamento. Tente novamente.',
        {
          authExpiredMessage: 'Sua sessão pode ter expirado. Entre novamente antes de salvar.',
          networkMessage: 'Não foi possível conectar ao Supabase para salvar o agendamento.'
        }
      ), 'error');
    }
  };

  const changeDate = (days: number) => {
    if (!selectedDate) return;
    if (remote) {
      const calendar = new Date(`${selectedDate}T00:00:00Z`);
      calendar.setUTCDate(calendar.getUTCDate() + days);
      setSelectedDate(calendar.toISOString().slice(0, 10));
      return;
    }
    const [year, month, day] = selectedDate.split('-').map(Number);
    const d = new Date(year, month - 1, day);

    d.setDate(d.getDate() + days);

    const newYear = d.getFullYear();
    const newMonth = String(d.getMonth() + 1).padStart(2, '0');
    const newDay = String(d.getDate()).padStart(2, '0');

    setSelectedDate(`${newYear}-${newMonth}-${newDay}`);
  };

  const handlePendingSignOut = async () => {
    if (signOutInFlightRef.current) return;

    signOutInFlightRef.current = true;
    setSigningOut(true);
    setSignOutError(null);
    try {
      await onSignOut(false);
    } catch {
      signOutInFlightRef.current = false;
      setSignOutError('Não foi possível sair agora. Tente novamente.');
      setSigningOut(false);
    }
  };

  if (!barberId || !hasBarbershopLink || !currentBarber) {
    return (
      <div className="ui-barber-shell min-h-screen flex items-center justify-center p-4 font-sans">
        <Surface className="w-full max-w-lg rounded-md p-7 text-center">
          <div className="ui-barber-mark mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-md">
            <Scissors size={28} />
          </div>
          <h1 className="font-display text-2xl font-bold mb-3">
            Vínculo pendente
          </h1>
          <p className="ui-owner-help text-sm leading-relaxed">
            Sua conta existe, mas ainda não está vinculada a um profissional ativo desta barbearia.
          </p>
          <p className="mt-3 text-sm leading-relaxed">
            Para concluir o vínculo, reabra o link original do convite enviado pelo responsável pela barbearia. Entre com o e-mail destinatário, se solicitado, e clique em Aceitar convite.
          </p>
          <p className="ui-owner-info mt-3 rounded-md p-3 text-xs leading-relaxed">
            Confirmar o e-mail ou fazer login não conclui o vínculo. Se não recebeu o link ou ele expirou, solicite um novo convite ao responsável. Se já aceitou e continua nesta tela, peça que ele verifique seu acesso.
          </p>
          {signOutError && <InlineNotice tone="error" className="mt-4 text-left">{signOutError}</InlineNotice>}
          <Button
            type="button"
            variant="secondary"
            loading={isSigningOut}
            onClick={handlePendingSignOut}
            className="ui-logout-button mt-5 min-h-11 w-full justify-center"
          >
            <Power size={18} strokeWidth={2} aria-hidden="true" />
            {isSigningOut ? 'Saindo...' : 'Sair da conta'}
          </Button>
          {remote && (
            <div className="mt-6 text-left">
              <AccountDeletionPanel role="barber" />
            </div>
          )}
        </Surface>
      </div>
    );
  }

  return (
    <div className="ui-barber-shell min-h-screen pb-24 font-sans">
      <header className="ui-barber-header sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 py-3 flex justify-between items-center gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <img src="/brand-mark.svg" alt="Marca da barbearia" className="w-12 h-12 shrink-0" />
            <Avatar name={barberName} />

            <div className="min-w-0">
              <h1 className="font-bold truncate">{barberName}</h1>
              <span className="ui-barber-role text-[10px] uppercase font-bold">
                Barbeiro
              </span>
              <p className="ui-owner-help mt-0.5 text-[11px]">
                Conta vinculada ao profissional {barberName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setConfirmingSignOut(true)}
            className="ui-button ui-button-secondary ui-logout-button ui-logout-button-icon-only shrink-0"
            title="Sair"
            aria-label="Sair"
          >
            <Power size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 pt-6 relative z-20">
        {subscriptionAccess && (
          <SubscriptionNoticeBanner
            effectiveStatus={subscriptionAccess.effectiveStatus}
            trialEndsAt={subscriptionAccess.trialEndsAt}
            graceUntil={subscriptionAccess.graceUntil}
          />
        )}
        {remote && !operationalTimezone && <InlineNotice>
          {zone?.context !== context ? 'Carregando configuração da agenda...' : zone.error || 'Fuso operacional não configurado. Peça ao dono para configurar a agenda.'}
        </InlineNotice>}
        <div className="flex flex-col md:flex-row justify-between items-center gap-4 mb-6">
          <div className="flex gap-2 w-full md:w-auto">
            <button
              type="button"
              onClick={handleOpenNewAppointment}
              disabled={subscriptionBlocking}
              title={subscriptionBlocking ? SUBSCRIPTION_BLOCKED_MESSAGE : undefined}
              className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-accent-500 hover:bg-accent-600 text-[#f7f5ee] px-4 py-2.5 rounded-md font-bold transition-colors active:scale-95 disabled:opacity-50"
            >
              <Plus size={18} />
              Agendar
            </button>
          </div>

          <div className="ui-owner-date-control flex items-center rounded-md p-0.5 flex-1 justify-between md:flex-none min-w-[140px]">
            <button
              type="button"
              onClick={() => changeDate(-1)}
              className="p-2"
            >
              <XCircle size={20} />
            </button>

            <input
              type="date"
              aria-label="Data da agenda"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="ui-owner-date-input text-sm text-center w-full md:w-32"
            />

            <button
              type="button"
              onClick={() => changeDate(1)}
              className="p-2"
            >
              <CheckCircle size={20} />
            </button>
          </div>
        </div>

        <section className="ui-surface p-6 rounded-md mb-6">
          <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
            <Calendar size={20} />
            Agendamentos de Hoje
          </h2>

          {todayAppointments.length === 0 ? (
            <div className="ui-owner-empty rounded-md p-5 text-sm">
              <p className="ui-owner-foreground font-bold">Nenhum agendamento para hoje.</p>
              <p className="mt-1">Quando clientes reservarem pelo agendamento público ou você criar um agendamento manual, eles aparecerão nesta lista.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {todayAppointments.map((appointment) => (
                  <div
                    key={appointment.id}
                    className="ui-owner-card-solid p-4 rounded-md flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3"
                  >
                    <div>
                      <p className="font-bold">{appointment.clientName}</p>
                      <p className="text-sm">{appointment.serviceType}</p>
                      <p className="text-xs text-accent-500 font-mono">
                        {remote ? operationalTimezone ? operationalTime(appointment.startAt, operationalTimezone) : 'Fuso operacional indisponível' : formatTime(new Date(appointment.startAt).getTime())}
                      </p>
                    </div>

                  </div>
              ))}
            </div>
          )}
        </section>

        <section className="ui-surface p-6 rounded-md">
          <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
            <Clock size={20} />
            Proximos Agendamentos
          </h2>

          {upcomingAppointments.length === 0 ? (
            <div className="ui-owner-empty rounded-md p-5 text-sm">
              <p className="ui-owner-foreground font-bold">Nenhum agendamento futuro.</p>
              <p className="mt-1">Próximas reservas feitas pelos clientes ou criadas manualmente aparecerão aqui.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {upcomingAppointments.map((appointment) => (
                  <div
                    key={appointment.id}
                    className="ui-owner-card-solid p-4 rounded-md flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3"
                  >
                    <div>
                      <p className="font-bold">{appointment.clientName}</p>
                      <p className="text-sm">{appointment.serviceType}</p>
                      <p className="text-xs text-accent-500 font-mono">
                        {remote ? operationalTimezone ? `${operationalDate(appointment.startAt, operationalTimezone)} às ${operationalTime(appointment.startAt, operationalTimezone)}` : 'Fuso operacional indisponível' : <>{new Date(appointment.startAt).toLocaleDateString('pt-BR')} as{' '}{formatTime(new Date(appointment.startAt).getTime())}</>}
                      </p>
                    </div>

                  </div>
              ))}
            </div>
          )}
        </section>
        {remote && (
          <div className="mt-8">
            <AccountDeletionPanel role="barber" />
          </div>
        )}
      </main>

      <ConfirmDialog
        open={confirmingSignOut}
        title="Quer sair por agora?"
        description="Seus dados ficam salvos e você volta quando quiser."
        confirmLabel="Sair"
        cancelLabel="Continuar aqui"
        onCancel={() => setConfirmingSignOut(false)}
        onConfirm={() => {
          setConfirmingSignOut(false);
          void onSignOut(false).catch(() => {
            addToast('Não foi possível sair agora. Tente novamente.', 'error');
          });
        }}
      />
      <AppointmentModal
        key={context}
        remoteBarber={remote}
        operationalTimezone={operationalTimezone}
        selectedBarberId={barberId ?? undefined}
        isOpen={isAppointmentModalOpen}
        onClose={() => {
          setAppointmentModalOpen(false);
        }}
        onSave={handleSaveAppointment}
        durationFromService
        settings={barberScopedSettings}
        selectedDate={selectedDate}
        selectedBarber={barberName}
        initialData={null}
        createId={generateId}
      />
    </div>
  );
};
