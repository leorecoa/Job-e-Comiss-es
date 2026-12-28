import React from 'react';
import { Power, Scissors } from 'lucide-react';
import { Appointment } from '../types';
import { AuthSession } from '../services/authRepository';
import { AccountDeletionPanel } from './AccountDeletionPanel';
import { SUBSCRIPTION_BLOCKED_MESSAGE } from '../utils/subscription';
import { Button, InlineNotice, Surface } from './ui';

export const BARBER_PROFILE_INCOMPLETE_MESSAGE = 'Seu perfil de barbeiro ainda não está vinculado a um profissional. Peça ao dono para revisar o vínculo da sua conta.';

export const getTodayString = (): string => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

export const BARBER_AVAILABILITY_ERRORS = new Map([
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

type BarberPendingLinkScreenProps = {
  remote: boolean;
  signOutError: string | null;
  isSigningOut: boolean;
  onSignOut: () => Promise<void>;
};

export const BarberPendingLinkScreen: React.FC<BarberPendingLinkScreenProps> = ({
  remote, signOutError, isSigningOut, onSignOut: handlePendingSignOut
}) => (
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

type BarberAppointmentSectionProps = {
  className: string;
  icon: React.ReactNode;
  title: string;
  appointments: Appointment[];
  emptyTitle: string;
  emptyDescription: string;
  renderTime: (appointment: Appointment) => React.ReactNode;
};

export const BarberAppointmentSection: React.FC<BarberAppointmentSectionProps> = ({
  className, icon, title, appointments, emptyTitle, emptyDescription, renderTime
}) => (
  <section className={className}>
    <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
      {icon}
      {title}
    </h2>

    {appointments.length === 0 ? (
      <div className="ui-owner-empty rounded-md p-5 text-sm">
        <p className="ui-owner-foreground font-bold">{emptyTitle}</p>
        <p className="mt-1">{emptyDescription}</p>
      </div>
    ) : (
      <div className="space-y-4">
        {appointments.map((appointment) => (
            <div
              key={appointment.id}
              className="ui-owner-card-solid p-4 rounded-md flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3"
            >
              <div>
                <p className="font-bold">{appointment.clientName}</p>
                <p className="text-sm">{appointment.serviceType}</p>
                <p className="text-xs text-accent-500 font-mono">
                  {renderTime(appointment)}
                </p>
              </div>

            </div>
        ))}
      </div>
    )}
  </section>
);
