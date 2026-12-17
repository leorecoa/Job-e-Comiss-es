import { useState } from 'react';
import {
  addCalendarDays,
  financialMonthKey,
  financialToday,
  resolveFinancialTimezone
} from '../utils/financialTimezone';
import { operationalDate } from '../utils/operationalTime';
import {
  getCurrentMonthString,
  getTodayString
} from '../utils/appBootstrap';

interface UseOwnerDateSelectionParams {
  activeTab: string;
  shouldUseLocalFallback: boolean;
  authRole: string | undefined;
  authBarbershopId: string | undefined;
  ownerOperationalTimezone: string | null | undefined;
  ownerFinancialTimezone: string | null | undefined;
}

/**
 * Seleção de data/mês operacional e financeiro do painel do dono.
 * Extraído do App.tsx sem mudança de comportamento (etapa 7 da quebra
 * gradual): no modo local usa os estados locais; no modo remoto a data
 * operacional é escopada por tenant/timezone operacional e a seleção
 * financeira por contexto (tenant + timezone financeiro).
 */
export const useOwnerDateSelection = ({
  activeTab,
  shouldUseLocalFallback,
  authRole,
  authBarbershopId,
  ownerOperationalTimezone,
  ownerFinancialTimezone
}: UseOwnerDateSelectionParams) => {
  const [localSelectedDate, setLocalSelectedDate] = useState<string>(getTodayString());
  const [operationalSelection, setOperationalSelection] = useState<{ tenantId: string | undefined; day: string } | null>(null);
  const [localSelectedMonth, setLocalSelectedMonth] = useState<string>(getCurrentMonthString());
  const [financialSelection, setFinancialSelection] = useState<{ context: string; day?: string; month?: string }>({ context: '' });

  const remoteOwnerCalendar = !shouldUseLocalFallback && authRole === 'owner';
  const selectedDate = remoteOwnerCalendar
    ? operationalSelection?.tenantId === authBarbershopId && operationalSelection
      ? operationalSelection.day
      : ownerOperationalTimezone ? operationalDate(new Date().toISOString(), ownerOperationalTimezone) : ''
    : localSelectedDate;
  const setSelectedDate = (day: string) => {
    if (remoteOwnerCalendar) setOperationalSelection({ tenantId: authBarbershopId, day });
    else setLocalSelectedDate(day);
  };
  const financialTimezone = resolveFinancialTimezone(shouldUseLocalFallback ? null : ownerFinancialTimezone);
  const financialContext = `${authBarbershopId || ''}:${financialTimezone || 'browser-fallback'}`;
  const currentFinancialSelection = financialSelection.context === financialContext ? financialSelection : undefined;
  const financialDate = shouldUseLocalFallback ? selectedDate : currentFinancialSelection?.day ?? financialToday(financialTimezone);
  const selectedMonth = shouldUseLocalFallback ? localSelectedMonth : currentFinancialSelection?.month ?? financialMonthKey(Date.now(), financialTimezone);
  const setFinancialDate = (day: string) => {
    if (shouldUseLocalFallback) setSelectedDate(day);
    else setFinancialSelection({ ...currentFinancialSelection, context: financialContext, day });
  };
  const setSelectedMonth = (month: string) => {
    if (shouldUseLocalFallback) setLocalSelectedMonth(month);
    else setFinancialSelection({ ...currentFinancialSelection, context: financialContext, month });
  };
  // Avança/volta um dia: na aba de clientes (online) mexe na data financeira
  // de conclusão; nas demais, na data operacional selecionada.
  // Movido do App.tsx sem mudança de comportamento (etapa 13).
  const changeDate = (days: number) => {
    if (activeTab === 'clients' && !shouldUseLocalFallback) {
      setFinancialDate(addCalendarDays(financialDate, days));
      return;
    }
    if (!selectedDate) return;
    const [year, month, day] = selectedDate.split('-').map(Number);
    const d = new Date(year, month - 1, day);
    d.setDate(d.getDate() + days);

    const newYear = d.getFullYear();
    const newMonth = String(d.getMonth() + 1).padStart(2, '0');
    const newDay = String(d.getDate()).padStart(2, '0');
    setSelectedDate(`${newYear}-${newMonth}-${newDay}`);
  };

  return {
    selectedDate,
    setSelectedDate,
    financialTimezone,
    financialContext,
    currentFinancialSelection,
    financialDate,
    selectedMonth,
    setFinancialDate,
    setSelectedMonth,
    changeDate
  };
};
