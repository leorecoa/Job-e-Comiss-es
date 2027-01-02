import { useEffect, useState } from 'react';
import type { CommissionPayment } from '../types';
import { listAllCommissionPayments } from '../services/commissionPaymentRepository';

/**
 * Pagamentos de todos os períodos só para o estado do histórico de
 * fechamentos (pago × aguardando pelo pago atual). Trocar de barbearia
 * descarta a resposta anterior; falha mantém o retrato como referência.
 */
export function useHistoryPayments(barbershopId: string): CommissionPayment[] {
  const [historyPayments, setHistoryPayments] = useState<CommissionPayment[]>([]);
  useEffect(() => {
    let cancelled = false;
    setHistoryPayments([]);
    void listAllCommissionPayments(barbershopId)
      .then((result) => {
        if (!cancelled && result.available) setHistoryPayments(result.payments);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [barbershopId]);
  return historyPayments;
}
