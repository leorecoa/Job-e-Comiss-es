import { useState } from 'react';
import {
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

  return {
    selectedDate,
    setSelectedDate,
    financialTimezone,
    financialContext,
    currentFinancialSelection,
    financialDate,
    selectedMonth,
    setFinancialDate,
    setSelectedMonth
  };
};
