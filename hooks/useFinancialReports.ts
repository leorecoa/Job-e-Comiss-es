import type { AppSettings, Client, Vale } from '../types';
import { calculateClientCommission, generateAndDownloadCSV } from '../utils';
import {
  addCalendarDays,
  formatCalendarDate,
  inFinancialRange
} from '../utils/financialTimezone';
import { getFinancialDataStatus } from '../utils/financialDataStatus';
import { logOperationalError } from '../utils/errorHandling';

interface UseFinancialReportsParams {
  clients: Client[];
  operationalVales: Vale[];
  valesAvailable: boolean;
  settings: AppSettings;
  financialDate: string;
  financialTimezone: string | undefined;
  activeShopName: string;
  selectedBarberFilter: string;
  selectedBarberLabel: string | undefined;
  filteredClients: Client[];
  filteredVales: Vale[];
  stats: {
    totalClients: number;
    totalSales: number;
    grossCommission: number;
    totalVales: number;
    netCommission: number;
  };
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * Downloads de relatório do período e do dia (CSV/PDF). Carregando ou
 * erro de clientes/vales bloqueia a geração: arquivo com zero de carga
 * nunca é apresentado como relatório do período. O aviso de vales não
 * ativados vai dentro do CSV e do PDF, e o PDF do dia identifica o
 * escopo (todos os profissionais ou o profissional filtrado).
 */
export const useFinancialReports = ({
  clients,
  operationalVales,
  valesAvailable,
  settings,
  financialDate,
  financialTimezone,
  activeShopName,
  selectedBarberFilter,
  selectedBarberLabel,
  filteredClients,
  filteredVales,
  stats,
  addToast
}: UseFinancialReportsParams) => {
  const reportDataBlock = (): string | null => {
    const status = getFinancialDataStatus();
    if (status.clients === 'loading' || status.vales === 'loading') {
      return 'Aguarde a carga dos dados financeiros terminar antes de gerar o relatório.';
    }
    if (status.clients === 'error') {
      return 'Não foi possível carregar os atendimentos. Atualize a página antes de gerar o relatório.';
    }
    return null;
  };

  const handleDownloadRange = async (startDate: string, endDate: string, format: 'pdf' | 'csv') => {
    const block = reportDataBlock();
    if (block) {
      addToast(block, 'error');
      return;
    }
    try {
      if (!startDate || !endDate || startDate > endDate) {
        addToast('Informe um intervalo válido: a data inicial deve ser anterior ou igual à data final.', 'error');
        return;
      }
      addCalendarDays(startDate, 0);
      addCalendarDays(endDate, 0);
      const rangeClients = clients.filter(
        (client) => inFinancialRange(client.timestamp, startDate, endDate, financialTimezone)
      );
      const rangeVales = operationalVales.filter(
        (vale) => inFinancialRange(vale.timestamp, startDate, endDate, financialTimezone)
      );
      const dateLabel = startDate === endDate ? startDate : `De ${startDate} a ${endDate}`;
      const safeName = `Relatorio_${dateLabel.replace(/\//g, '-').replace(/ /g, '_')}`;

      if (format === 'csv') {
        generateAndDownloadCSV(safeName, rangeClients, rangeVales, financialTimezone, { valesAvailable });
        addToast('Planilha Excel (CSV) gerada!', 'success');
        return;
      }

      const totalSales = rangeClients.reduce((acc, curr) => acc + curr.totalValue, 0);
      const grossCommission = rangeClients.reduce(
        (acc, curr) => acc + calculateClientCommission(curr, settings.commissionRate), 0
      );
      const totalVales = rangeVales.reduce((acc, curr) => acc + curr.value, 0);
      const rangeStats = {
        totalClients: rangeClients.length,
        totalSales,
        grossCommission,
        totalVales,
        netCommission: grossCommission - totalVales
      };
      const displayLabel = startDate === endDate
        ? startDate
        : `De ${formatCalendarDate(startDate)} a ${formatCalendarDate(endDate)}`;
      const { generateReportPDF } = await import('../services/pdfService');
      generateReportPDF(
        activeShopName,
        displayLabel,
        rangeStats,
        rangeClients,
        rangeVales,
        financialTimezone,
        { valesAvailable, scopeLabel: 'Todos os profissionais' }
      );
      addToast('Relatório PDF gerado!', 'success');
    } catch (error) {
      logOperationalError('reports:download-range', error);
      addToast('Não foi possível gerar o relatório do período. Tente novamente.', 'error');
    }
  };

  const handleDownloadDaily = async () => {
    const block = reportDataBlock();
    if (block) {
      addToast(block, 'error');
      return;
    }
    try {
      const { generateReportPDF } = await import('../services/pdfService');
      generateReportPDF(
        activeShopName,
        financialDate,
        stats,
        filteredClients,
        filteredVales,
        financialTimezone,
        {
          valesAvailable,
          scopeLabel: selectedBarberFilter === 'TODOS'
            ? 'Todos os profissionais'
            : `Profissional: ${selectedBarberLabel ?? 'selecionado'}`
        }
      );
      addToast('Relatório do dia baixado!', 'success');
    } catch (error) {
      logOperationalError('reports:download-daily', error);
      addToast('Não foi possível gerar o relatório do dia. Tente novamente.', 'error');
    }
  };

  return { handleDownloadRange, handleDownloadDaily };
};
