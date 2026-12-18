import { useEffect, useMemo, type Dispatch, type SetStateAction } from 'react';
import {
  ServiceType,
  type Appointment,
  type AppSettings,
  type Client,
  type ClientFormData,
  type Vale,
  type ValeFormData
} from '../types';
import {
  calculateClientCommission,
  generateAndDownloadCSV,
  generateId,
  getFinancialBarberKey,
  getOperationalVales
} from '../utils';
import {
  addCalendarDays,
  financialDateKey,
  formatCalendarDate,
  inFinancialRange
} from '../utils/financialTimezone';
import { shouldUseLocalFallback } from '../lib/supabase';
import { resolveClientEditTarget } from '../clientEditing';
import { logOperationalError } from '../utils/errorHandling';
import { getTodayString } from '../utils/appBootstrap';

interface UseClientsValesFinancialParams {
  clients: Client[];
  setClients: Dispatch<SetStateAction<Client[]>>;
  vales: Vale[];
  setVales: Dispatch<SetStateAction<Vale[]>>;
  settings: AppSettings;
  selectedDate: string;
  financialDate: string;
  financialTimezone: string | undefined;
  selectedBarberFilter: string;
  setSelectedBarberFilter: Dispatch<SetStateAction<string>>;
  editingClient: Client | null;
  setEditingClient: Dispatch<SetStateAction<Client | null>>;
  setClientModalOpen: Dispatch<SetStateAction<boolean>>;
  appointments: Appointment[];
  setEditingAppointment: Dispatch<SetStateAction<Appointment | null>>;
  setAppointmentModalOpen: Dispatch<SetStateAction<boolean>>;
  setAppointmentReadOnly: Dispatch<SetStateAction<boolean>>;
  activeShopName: string;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * Clientes, vales e financeiro do painel do dono: vales operacionais,
 * opções/rótulo do filtro de barbeiro, clientes do gráfico, clientes e
 * vales filtrados do dia, estatísticas (vendas, comissão bruta/líquida
 * e vales) e handlers de salvar/editar/excluir cliente, registrar/
 * excluir vale e baixar relatório do período e do dia (CSV/PDF).
 * Extraído do App.tsx sem mudança de comportamento (etapa 12 da quebra
 * gradual): mesma lógica, mesmas mensagens e mesmos efeitos; o App
 * apenas injeta clientes/vales/configurações (hooks/useAppDataState.ts),
 * seleção de data/filtro de barbeiro, estado dos modais de cliente e
 * agendamento, agendamentos (hooks/useAppointments.ts, usados para
 * resolver a edição de um atendimento), nome da loja e addToast.
 * O hook é chamado no mesmo ponto em que os derivados/handlers ficavam
 * no App (após nome da loja), então a ordem de registro do efeito que
 * reseta o filtro de barbeiro é a mesma de antes.
 */
export const useClientsValesFinancial = ({
  clients,
  setClients,
  vales,
  setVales,
  settings,
  selectedDate,
  financialDate,
  financialTimezone,
  selectedBarberFilter,
  setSelectedBarberFilter,
  editingClient,
  setEditingClient,
  setClientModalOpen,
  appointments,
  setEditingAppointment,
  setAppointmentModalOpen,
  setAppointmentReadOnly,
  activeShopName,
  addToast
}: UseClientsValesFinancialParams) => {
  const operationalVales = useMemo(
    () => getOperationalVales(vales, shouldUseLocalFallback),
    [vales]
  );

  const barberFilterOptions = useMemo(() => {
    const options = new Map<string, string>();
    (settings.barbers || []).forEach(barber => {
      if (barber.name?.trim()) options.set(getFinancialBarberKey({
        barberId: shouldUseLocalFallback ? undefined : barber.id,
        barberName: barber.name
      }), barber.name);
    });

    clients.forEach(client => {
      if (client.barberName?.trim()) options.set(getFinancialBarberKey(client), client.barberName);
    });
    operationalVales.forEach(vale => {
      if (vale.barberName?.trim()) options.set(getFinancialBarberKey(vale), vale.barberName);
    });
    return [{ id: 'TODOS', name: 'Todos os barbeiros' }, ...Array.from(options, ([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))];
  }, [settings.barbers, clients, operationalVales]);

  const selectedBarberLabel = barberFilterOptions.find(barber => barber.id === selectedBarberFilter)?.name;

  const chartClients = useMemo(() => {
    if (selectedBarberFilter === 'TODOS') return clients;
    return clients.filter(client => getFinancialBarberKey(client) === selectedBarberFilter);
  }, [clients, selectedBarberFilter]);

  useEffect(() => {
    if (selectedBarberFilter !== 'TODOS' && !barberFilterOptions.some(barber => barber.id === selectedBarberFilter)) {
      setSelectedBarberFilter('TODOS');
    }
  }, [selectedBarberFilter, barberFilterOptions]);

  // -- Filtering (Only for Daily View) --
  const filteredClients = useMemo(() => {
    const filtered = clients.filter(client => {
      if (!client.timestamp) return false;
      if (financialDateKey(client.timestamp, financialTimezone) !== financialDate) return false;
      if (selectedBarberFilter !== 'TODOS' && getFinancialBarberKey(client) !== selectedBarberFilter) return false;
      return true;
    });
    return filtered.sort((a, b) => b.timestamp - a.timestamp);
  }, [clients, financialDate, financialTimezone, selectedBarberFilter]);

  const filteredVales = useMemo(() => {
    const filtered = operationalVales.filter(vale => {
      if (!vale.timestamp) return false;
      const d = new Date(vale.timestamp);
      if (isNaN(d.getTime())) return false;
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const dateString = `${year}-${month}-${day}`;
      if (dateString !== selectedDate) return false;
      if (selectedBarberFilter !== 'TODOS' && getFinancialBarberKey(vale) !== selectedBarberFilter) return false;
      return true;
    });
    return filtered.sort((a, b) => b.timestamp - a.timestamp);
  }, [operationalVales, selectedDate, selectedBarberFilter]);

  // -- Calculations --
  const stats = useMemo(() => {
    const totalSales = filteredClients.reduce((acc, curr) => acc + curr.totalValue, 0);
    
    // Calculate Commission strictly using centralized logic
    const grossCommission = filteredClients.reduce((acc, curr) => {
        return acc + calculateClientCommission(curr, settings.commissionRate);
    }, 0);

    const totalVales = filteredVales.reduce((acc, curr) => acc + curr.value, 0);
    const netCommission = grossCommission - totalVales;

    return {
      totalClients: filteredClients.length,
      totalSales,
      grossCommission,
      totalVales,
      netCommission
    };
  }, [filteredClients, filteredVales, settings.commissionRate]);

  // -- Handlers --
  const handleSaveClient = (data: ClientFormData) => {
    const { timeStr, ...clientInfo } = data;
    const [year, month, day] = selectedDate.split('-').map(Number);
    const [hours, minutes] = timeStr ? timeStr.split(':').map(Number) : [new Date().getHours(), new Date().getMinutes()];
    const timestamp = new Date(year, month - 1, day, hours, minutes).getTime();

    // Force commission to 0 if it is a PRODUCT type, regardless of what the form sent
    const sanitizedCommission = clientInfo.serviceType === ServiceType.PRODUCT ? 0 : clientInfo.commissionValue;

    const sanitizedClient = { 
        ...clientInfo, 
        commissionValue: sanitizedCommission 
    };

    if (editingClient) {
      setClients(prev => prev.map(c => c.id === editingClient.id ? { ...sanitizedClient, id: c.id, timestamp } : c));
      setEditingClient(null);
      addToast('Atendimento atualizado!', 'success');
    } else {
      const newClient: Client = { ...sanitizedClient, id: generateId(), timestamp };
      setClients(prev => [newClient, ...prev]);
      addToast('Novo atendimento salvo!', 'success');
    }
  };

  const handleEditClient = (client: Client) => {
    const target = resolveClientEditTarget(client, appointments);
    if (target.type === 'missing-appointment') {
      addToast('Não foi possível localizar o agendamento deste atendimento.', 'error');
      return;
    }

    if (target.type === 'appointment') {
      setEditingClient(null);
      setAppointmentReadOnly(target.readOnly);
      setEditingAppointment(target.appointment);
      setAppointmentModalOpen(true);
      return;
    }

    setEditingClient(client);
    setClientModalOpen(true);
  };

  const handleAddVale = (data: ValeFormData) => {
    if (!shouldUseLocalFallback) {
      addToast('Vales ainda não estão disponíveis no ambiente online.', 'info');
      return;
    }

    let timestamp = Date.now();
    const todayStr = getTodayString();
    if (selectedDate !== todayStr) {
        const [year, month, day] = selectedDate.split('-').map(Number);
        const now = new Date();
        const d = new Date(year, month - 1, day, now.getHours(), now.getMinutes(), now.getSeconds());
        timestamp = d.getTime();
    }
    const newVale: Vale = { ...data, id: generateId(), timestamp: timestamp };
    setVales(prev => [newVale, ...prev]);
    addToast('Vale registrado!', 'success');
  };

  const handleDeleteClient = (id: string) => {
    if(window.confirm('Tem certeza que deseja excluir este cliente?')) {
      setClients(prev => prev.filter(c => c.id !== id));
      addToast('Cliente removido.', 'info');
    }
  };

  const handleDeleteVale = (id: string) => {
    if (!shouldUseLocalFallback) {
      addToast('Vales ainda não estão disponíveis no ambiente online.', 'info');
      return;
    }

    if(window.confirm('Tem certeza que deseja excluir este vale?')) {
      setVales(prev => prev.filter(v => v.id !== id));
      addToast('Vale removido.', 'info');
    }
  };

  const handleDownloadRange = async (startDate: string, endDate: string, format: 'pdf' | 'csv') => {
    try {
        if (startDate > endDate) {
            addToast('A data inicial deve ser anterior ou igual à data final.', 'error');
            return;
        }

        // Validate calendar inputs even when the tenant has no financial records.
        addCalendarDays(startDate, 0); addCalendarDays(endDate, 0);
        const rangeClients = clients.filter(c => inFinancialRange(c.timestamp, startDate, endDate, financialTimezone));
        const rangeVales = operationalVales.filter(v => inFinancialRange(v.timestamp, startDate, endDate, financialTimezone));
        
        // Safe filename
        const dateLabel = startDate === endDate 
            ? startDate 
            : `De ${startDate} a ${endDate}`; // This is fine, just a string for filename
        const safeName = `Relatorio_${dateLabel.replace(/\//g, '-').replace(/ /g, '_')}`;

        if (format === 'csv') {
            generateAndDownloadCSV(safeName, rangeClients, rangeVales, financialTimezone);
            addToast('Planilha Excel (CSV) gerada!', 'success');
            return;
        }

        // PDF Logic (Strict Service Commission Only)
        const totalSales = rangeClients.reduce((acc, curr) => acc + curr.totalValue, 0);
        
        // Use centralized commission logic
        const grossCommission = rangeClients.reduce((acc, curr) => {
             return acc + calculateClientCommission(curr, settings.commissionRate);
        }, 0);

        const totalVales = rangeVales.reduce((acc, curr) => acc + curr.value, 0);
        const netCommission = grossCommission - totalVales;

        const rangeStats = {
            totalClients: rangeClients.length,
            totalSales,
            grossCommission,
            totalVales,
            netCommission
        };

        const displayLabel = startDate === endDate 
            ? startDate // This is fine, just a string for display
            : `De ${formatCalendarDate(startDate)} a ${formatCalendarDate(endDate)}`;

        const { generateReportPDF } = await import('../services/pdfService');
        generateReportPDF(
            activeShopName,
            displayLabel,
            rangeStats,
            rangeClients,
            rangeVales,
            financialTimezone
        );
        addToast('Relatório PDF gerado!', 'success');
    } catch (e) {
        logOperationalError('reports:download-range', e);
        addToast('Não foi possível gerar o relatório do período. Tente novamente.', 'error');
    }
  };

  const handleDownloadDaily = async () => {
    try {
      const { generateReportPDF } = await import('../services/pdfService');
      generateReportPDF(
        activeShopName,
        financialDate,
        stats,
        filteredClients,
        filteredVales,
        financialTimezone
      );
      addToast('Relatório do dia baixado!', 'success');
    } catch (e) {
      logOperationalError('reports:download-daily', e);
      addToast('Não foi possível gerar o relatório do dia. Tente novamente.', 'error');
    }
  };

  return {
    operationalVales,
    barberFilterOptions,
    selectedBarberLabel,
    chartClients,
    filteredClients,
    filteredVales,
    stats,
    handleSaveClient,
    handleEditClient,
    handleAddVale,
    handleDeleteClient,
    handleDeleteVale,
    handleDownloadRange,
    handleDownloadDaily
  };
};
