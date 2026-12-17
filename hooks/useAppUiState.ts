import { useState } from 'react';
import type { Appointment, Client } from '../types';
import type { ToastMessage, ToastType } from '../components/Toast';

/**
 * Estado de interface do App: modais, tour guiado e notificações (toasts).
 * Extraído do App.tsx sem mudança de comportamento (etapa 2 da quebra gradual).
 */
export const useAppUiState = () => {
  // Modals State
  const [isClientModalOpen, setClientModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [isValeModalOpen, setValeModalOpen] = useState(false);
  const [isAppointmentModalOpen, setAppointmentModalOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<Appointment | null>(null);
  const [isAppointmentReadOnly, setAppointmentReadOnly] = useState(false);
  const [isSettingsModalOpen, setSettingsModalOpen] = useState(false);
  const [isReportModalOpen, setReportModalOpen] = useState(false);

  // Tour State
  const [isTourOpen, setTourOpen] = useState(false);
  const [isTourReopenRequested, setTourReopenRequested] = useState(false);

  // -- Notification State --
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = (message: string, type: ToastType = 'success') => {
    const id = Math.random().toString(36).substr(2, 9);
    setToasts(prev => [...prev, { id, message, type }]);
  };

  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  return {
    isClientModalOpen,
    setClientModalOpen,
    editingClient,
    setEditingClient,
    isValeModalOpen,
    setValeModalOpen,
    isAppointmentModalOpen,
    setAppointmentModalOpen,
    editingAppointment,
    setEditingAppointment,
    isAppointmentReadOnly,
    setAppointmentReadOnly,
    isSettingsModalOpen,
    setSettingsModalOpen,
    isReportModalOpen,
    setReportModalOpen,
    isTourOpen,
    setTourOpen,
    isTourReopenRequested,
    setTourReopenRequested,
    toasts,
    addToast,
    removeToast
  };
};
