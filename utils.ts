
import { Appointment, Client, ServiceType, AppSettings, Vale } from './types';
import { BarberOption } from './types';
import { formatFinancialDate, formatFinancialTime } from './utils/financialTimezone';

/**
 * Vales que entram nos saldos: apenas os ativos. Estornados preservam a
 * trilha no banco, mas não descontam comissão.
 */
export const getOperationalVales = (vales: Vale[]): Vale[] => (
  vales.filter((vale) => vale.status !== 'reversed')
);

export const getFinancialBarberKey = ({ barberId, barberName }: Pick<Client, 'barberId' | 'barberName'>): string => (
  barberId ? `id:${barberId}` : `name:${barberName || 'Desconhecido'}`
);

export const formatCurrency = (value: number): string => {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
};

export const formatDate = (timestamp: number): string => {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(timestamp));
};

export const formatTime = (timestamp: number): string => {
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));
};

export const generateId = (): string => {
  return Math.random().toString(36).substr(2, 9);
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isUuid = (value?: string | null): value is string => {
  const trimmed = value?.trim();
  return Boolean(trimmed && UUID_REGEX.test(trimmed));
};

export const resolveOwnerScopedBarbershopId = ({
  authBarbershopId,
  fallbackBarbershopId,
  supabaseConfigured,
  allowLocalFallback
}: {
  authBarbershopId?: string;
  fallbackBarbershopId?: string;
  supabaseConfigured: boolean;
  allowLocalFallback?: boolean;
}): string | undefined => {
  const canUseLocalFallback = allowLocalFallback ?? !supabaseConfigured;

  if (canUseLocalFallback) {
    const localId = authBarbershopId?.trim() || fallbackBarbershopId?.trim();
    return localId || 'local-barbershop';
  }

  return isUuid(authBarbershopId) ? authBarbershopId.trim() : undefined;
};

export const parseLocalDateInput = (dateInput: string): Date => {
  const [year, month, day] = dateInput.split('-').map(Number);
  if (!year || !month || !day) {
    throw new Error(`Invalid date input: ${dateInput}`);
  }

  return new Date(year, month - 1, day);
};

export const getLocalDayBounds = (dateInput: string): { start: number; end: number } => {
  const start = parseLocalDateInput(dateInput);
  start.setHours(0, 0, 0, 0);

  const end = parseLocalDateInput(dateInput);
  end.setHours(23, 59, 59, 999);

  return {
    start: start.getTime(),
    end: end.getTime()
  };
};

// Lógica Centralizada de Comissão
export const calculateClientCommission = (client: Client, currentRate: number): number => {
  // 1. Produtos nunca geram comissão
  if (client.serviceType === ServiceType.PRODUCT) {
    return 0;
  }

  // 2. Prioridade: Valor salvo explicitamente (se > 0)
  // Isso garante que comissões antigas (com taxas antigas) sejam preservadas
  if (client.commissionValue !== undefined) {
    return client.commissionValue;
  }

  // 3. Fallback: Recálculo usando a taxa atual
  let baseValue = 0;
  if (client.serviceValue !== undefined) {
    // Registro Moderno: Serviço + Extra (exclui produtos da base de cálculo)
    baseValue = client.serviceValue + (client.extraValue || 0);
  } else {
    // Registro Legado: Total (assume que era apenas serviço)
    baseValue = client.totalValue;
  }

  return baseValue * (currentRate / 100);
};

export const neutralizeCsvFormula = (value: string): string => {
  if (/^[\s\x00-\x1F\x7F]*[=+@-]/.test(value)) {
    return `'${value}`;
  }

  return value;
};

const escapeCsvCell = (value: unknown, neutralizeFormula = true): string => {
  const text = String(value ?? '');
  const safeText = neutralizeFormula && typeof value === 'string'
    ? neutralizeCsvFormula(text)
    : text;
  if (/[;"\r\n]/.test(safeText)) {
    return `"${safeText.replace(/"/g, '""')}"`;
  }

  return safeText;
};

export const buildCsvContent = (
  clients: any[],
  vales: any[],
  financialTimezone?: string,
  options: { valesAvailable?: boolean } = {}
): string => {
  const headers = ["Data", "Hora", "Tipo Movimento", "Cliente", "Detalhe/Produto", "Profissional", "Serviço", "Valor (R$)"];
  const rows: string[] = [];
  if (options.valesAvailable === false) {
    rows.push([
      escapeCsvCell("Observação"),
      escapeCsvCell("Vales ainda não ativados neste ambiente: adiantamentos não entram neste relatório nem são descontados dos saldos.")
    ].join(";"));
  }
  rows.push(headers.map((value) => escapeCsvCell(value)).join(";"));

  // Receitas e vales intercalados por data/hora do lançamento.
  const movements = [
    ...clients.map((client) => ({ kind: 'client' as const, timestamp: client.timestamp, client })),
    ...vales.map((vale) => ({ kind: 'vale' as const, timestamp: vale.timestamp, vale }))
  ].sort((a, b) => a.timestamp - b.timestamp);

  movements.forEach((movement) => {
    if (movement.kind === 'client') {
      const c = movement.client;
      const dateStr = formatFinancialDate(c.timestamp, financialTimezone);
      const timeStr = formatFinancialTime(c.timestamp, financialTimezone);
      const valueStr = c.totalValue.toFixed(2).replace('.', ',');
      let detail = '';
      if (c.products && c.products.length > 0) {
        detail = c.products.map((product: any) => product.name).join(' + ');
        if (c.description && c.description !== detail) detail += ` (${c.description})`;
      } else if (c.description) {
        detail = c.description;
      } else if (c.extraValue > 0) {
        detail = `+ Adicional R$${c.extraValue}`;
      }
      const textCells = [
        dateStr, timeStr, "RECEITA", c.name, detail, c.barberName, c.serviceType
      ].map((value) => escapeCsvCell(value));
      rows.push([...textCells, escapeCsvCell(valueStr, false)].join(";"));
      return;
    }
    const v = movement.vale;
    const dateStr = formatFinancialDate(v.timestamp, financialTimezone);
    const timeStr = formatFinancialTime(v.timestamp, financialTimezone);
    const valueStr = `-${v.value.toFixed(2).replace('.', ',')}`;
    const textCells = [
      dateStr, timeStr, "DESPESA", "Vale/Retirada", v.description, v.barberName, "Vale"
    ].map((value) => escapeCsvCell(value));
    rows.push([...textCells, escapeCsvCell(valueStr, false)].join(";"));
  });

  const totalReceitas = clients.reduce((sum, client) => sum + client.totalValue, 0);
  const totalVales = vales.reduce((sum, vale) => sum + vale.value, 0);
  const money = (value: number) => value.toFixed(2).replace('.', ',');
  rows.push([
    escapeCsvCell("Total de receitas"), '', '', '', '', '', '',
    escapeCsvCell(money(totalReceitas), false)
  ].join(";"));
  rows.push([
    escapeCsvCell("Total de vales"), '', '', '', '', '', '',
    escapeCsvCell(money(-totalVales), false)
  ].join(";"));
  rows.push([
    escapeCsvCell("Saldo (receitas menos vales)"), '', '', '', '', '', '',
    escapeCsvCell(money(totalReceitas - totalVales), false)
  ].join(";"));

  return "\uFEFF" + rows.join("\n") + "\n";
};

export const generateAndDownloadCSV = (
  filename: string,
  clients: any[],
  vales: any[],
  financialTimezone?: string,
  options: { valesAvailable?: boolean } = {}
) => {
  const csvContent = buildCsvContent(clients, vales, financialTimezone, options);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.setAttribute("href", url);
  link.setAttribute("download", `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const getBarberNameById = (
  barbers: BarberOption[],
  barberId?: string
): string => {
  if (!barberId) return '';

  return barbers.find((barber) => barber.id === barberId)?.name || '';
};

export const calculateEstimatedCommission = (
  appointment: Appointment,
  settings: AppSettings
): number => {
  // Prefer snapshot from appointment
  const rate =
    appointment.commissionRate ??
    settings.services.find(s => s.id === appointment.serviceId || s.name === appointment.serviceType)?.commissionRate ??
    settings.commissionRate;

  return appointment.serviceValue * (rate / 100);
};
