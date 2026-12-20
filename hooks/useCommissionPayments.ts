import { useCallback, useEffect, useState } from 'react';
import type { CommissionPayment } from '../types';
import {
  createCommissionPayment,
  listCommissionPayments,
  reverseCommissionPayment,
  type CreateCommissionPaymentInput
} from '../services/commissionPaymentRepository';

/**
 * Estado dos pagamentos efetivos de comissão do período selecionado.
 * Sem a migração aplicada no ambiente, `available` é falso e a tela
 * sinaliza o recurso como não ativado; registrar/estornar falham de
 * forma visível, sem sucesso falso e sem gravação apenas no aparelho.
 */

export type CommissionPaymentsStatus = 'loading' | 'remote' | 'unavailable';

const newIdempotencyKey = (): string => {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID();
  }
  return `payment-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

export const useCommissionPayments = (
  barbershopId: string | undefined,
  periodMonth: string
) => {
  const [payments, setPayments] = useState<CommissionPayment[]>([]);
  const [status, setStatus] = useState<CommissionPaymentsStatus>('loading');

  useEffect(() => {
    let cancelled = false;
    if (!barbershopId) {
      setPayments([]);
      setStatus('unavailable');
      return;
    }
    setStatus('loading');
    void listCommissionPayments(barbershopId, periodMonth).then((result) => {
      if (cancelled) return;
      setPayments(result.payments);
      setStatus(result.available ? 'remote' : 'unavailable');
    });
    return () => { cancelled = true; };
  }, [barbershopId, periodMonth]);

  const register = useCallback(async (
    input: Omit<CreateCommissionPaymentInput, 'idempotencyKey'>
  ): Promise<CommissionPayment> => {
    const payment = await createCommissionPayment({
      ...input,
      idempotencyKey: newIdempotencyKey()
    });
    setPayments((current) => [
      payment,
      ...current.filter((entry) => entry.id !== payment.id)
    ]);
    setStatus('remote');
    return payment;
  }, []);

  const reverse = useCallback(async (
    paymentId: string,
    reason?: string
  ): Promise<CommissionPayment> => {
    const payment = await reverseCommissionPayment(paymentId, reason);
    setPayments((current) => current.map((entry) => (
      entry.id === payment.id ? payment : entry
    )));
    return payment;
  }, []);

  return { payments, status, register, reverse };
};
