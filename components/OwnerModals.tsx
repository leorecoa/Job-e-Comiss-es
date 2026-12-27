import React from 'react';
import {
  AddClientModal,
  AddValeModal,
  AppointmentModal,
  ReportModal,
  SettingsModal,
  TourOverlay
} from './lazyViews';
import { generateId } from '../utils';
import { isSupabaseConfigured, shouldUseLocalFallback } from '../lib/supabase';
import { normalizeSettings } from '../utils/appBootstrap';
import { useFinancialDataStatus } from '../utils/financialDataStatus';
import type { AppSettings, Barbershop, Client, UserProfile } from '../types';
import type { useAppointments } from '../hooks/useAppointments';
import type { useAppDataState } from '../hooks/useAppDataState';
import type { useAppUiState } from '../hooks/useAppUiState';
import type { useClientsValesFinancial } from '../hooks/useClientsValesFinancial';
import type { useOwnerDateSelection } from '../hooks/useOwnerDateSelection';
import type { useAppTour } from '../hooks/useAppTour';

export type OwnerModalsProps = Pick<
  ReturnType<typeof useAppUiState>,
  | 'isClientModalOpen' | 'setClientModalOpen' | 'editingClient'
  | 'isValeModalOpen' | 'setValeModalOpen' | 'isSettingsModalOpen'
  | 'setSettingsModalOpen' | 'isAppointmentModalOpen' | 'setAppointmentModalOpen'
  | 'editingAppointment' | 'setEditingAppointment' | 'isAppointmentReadOnly'
  | 'setAppointmentReadOnly'
> & Pick<
  ReturnType<typeof useClientsValesFinancial>,
  'operationalVales' | 'valesAvailable' | 'handleSaveClient' | 'handleAddVale' | 'handleDownloadRange'
> & Pick<
  ReturnType<typeof useAppointments>,
  'appointments' | 'handleSaveAppointment'
> & Pick<
  ReturnType<typeof useAppDataState>,
  'setSettings'
> & Pick<
  ReturnType<typeof useOwnerDateSelection>,
  'selectedDate' | 'financialDate' | 'financialTimezone'
> & Pick<
  ReturnType<typeof useAppTour>,
  'tourSteps' | 'handleTourComplete'
> & {
  isTourOpen: boolean;
  isReportModalOpen: boolean;
  setReportModalOpen: (open: boolean) => void;
  settings: AppSettings;
  userProfile: UserProfile;
  clients: Client[];
  ownerBarbershop: Barbershop | null;
  selectedScheduleBarber: string;
};

// Modais do painel do dono: cliente, vale, configurações e agendamento.
// Composição idêntica à anterior, apenas fora do arquivo principal.
export const OwnerModals: React.FC<OwnerModalsProps> = ({
  isClientModalOpen, setClientModalOpen, editingClient,
  isValeModalOpen, setValeModalOpen, isSettingsModalOpen, setSettingsModalOpen,
  isAppointmentModalOpen, setAppointmentModalOpen, editingAppointment,
  setEditingAppointment, isAppointmentReadOnly, setAppointmentReadOnly,
  operationalVales, valesAvailable, handleSaveClient, handleAddVale,
  appointments, handleSaveAppointment, setSettings, selectedDate,
  settings, userProfile, clients, ownerBarbershop, selectedScheduleBarber,
  handleDownloadRange, financialDate, financialTimezone,
  tourSteps, handleTourComplete, isTourOpen, isReportModalOpen, setReportModalOpen
}) => {
  const { vales: valesStatus } = useFinancialDataStatus();
  return (
  <>
    {isTourOpen && (
      <React.Suspense fallback={null}>
        <TourOverlay steps={tourSteps} isOpen={isTourOpen} onComplete={handleTourComplete} />
      </React.Suspense>
    )}
    {isReportModalOpen && (
      <React.Suspense fallback={null}>
        <ReportModal isOpen={isReportModalOpen} onClose={() => setReportModalOpen(false)} onDownload={handleDownloadRange} initialDate={financialDate} financialTimezone={financialTimezone} valesAvailable={valesAvailable} valesLoading={valesStatus === 'loading'} />
      </React.Suspense>
    )}
<React.Suspense fallback={null}>
  {isClientModalOpen && (
    <AddClientModal isOpen={isClientModalOpen} onClose={() => setClientModalOpen(false)} settings={settings} onSave={handleSaveClient} initialData={editingClient} />
  )}
  {isValeModalOpen && valesAvailable && (
    <AddValeModal isOpen={isValeModalOpen} onClose={() => setValeModalOpen(false)} onAdd={handleAddVale} settings={settings} remoteMode={!shouldUseLocalFallback} />
  )}
  {isSettingsModalOpen && (
    <SettingsModal
      isOpen={isSettingsModalOpen}
      onClose={() => setSettingsModalOpen(false)}
      settings={settings}
      onSave={(nextSettings) => setSettings(normalizeSettings(
        isSupabaseConfigured
          ? { ...nextSettings, barbers: settings.barbers, services: settings.services }
          : nextSettings
      ))}
      userProfile={userProfile}
      clients={clients}
      vales={operationalVales}
      appointments={appointments}
      manageCatalogRemotely={isSupabaseConfigured}
      allowLocalBackupRestore={shouldUseLocalFallback}
    />
  )}
  {isAppointmentModalOpen && (
    <AppointmentModal
      isOpen={isAppointmentModalOpen}
      onClose={() => { setAppointmentModalOpen(false); setEditingAppointment(null); setAppointmentReadOnly(false); }}
      onSave={handleSaveAppointment}
      settings={settings}
      selectedDate={selectedDate}
      selectedBarber={shouldUseLocalFallback ? selectedScheduleBarber : ''}
      selectedBarberId={shouldUseLocalFallback ? undefined : selectedScheduleBarber}
      initialData={editingAppointment}
      createId={generateId}
      readOnly={isAppointmentReadOnly}
      remoteOwner={!shouldUseLocalFallback}
      operationalTimezone={ownerBarbershop?.operationalTimezone}
    />
  )}
</React.Suspense>
</>
);
};
