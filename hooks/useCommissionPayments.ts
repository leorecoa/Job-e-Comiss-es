import { useCallback, useEffect, useRef, useState } from 'react';
import type { CommissionPayment } from '../types';
import {
  CommissionPaymentUnknownOutcomeError,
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
 *
 * Idempotência por intenção: a chave nasce na primeira tentativa de um
 * lançamento e é preservada enquanto a intenção for a mesma (mesmos
 * valores), inclusive após clique duplo, timeout ou resposta perdida.
 * Só uma intenção diferente — ou o sucesso confirmado — gera chave
 * nova. Em resultado desconhecido, o histórico é recarregado para
 * consultar a operação original antes de qualquer novo lançamento.
 */

export type CommissionPaymentsStatus = 'loading' | 'remote' | 'unavailable';

const newIdempotencyKey = (): string => {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID();
  }
  return `payment-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

type RegisterInput = Omit<CreateCommissionPaymentInput, 'idempotencyKey'>;

export const commissionPaymentIntentFingerprint = (input: RegisterInput): string => JSON.stringify([
  input.barberId,
  input.periodMonth,
  input.amountPaid,
  input.paymentMethod,
  input.paidAt,
  input.note?.trim() || null
]);

export const useCommissionPayments = (
  barbershopId: string | undefined,
  periodMonth: string
) => {
  const [payments, setPayments] = useState<CommissionPayment[]>([]);
  const [status, setStatus] = useState<CommissionPaymentsStatus>('loading');
  const intentRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const reload = useCallback(async (): Promise<CommissionPayment[]> => {
    if (!barbershopId) return [];
    const result = await listCommissionPayments(barbershopId, periodMonth);
    setPayments(result.payments);
    setStatus(result.available ? 'remote' : 'unavailable');
    return result.payments;
  }, [barbershopId, periodMonth]);

  useEffect(() => {
    let cancelled = false;
    if (!barbershopId) {
      setPayments([]);
      setStatus('unavailable');
      return;
    }
    // Trocar de mês/barbearia limpa a lista anterior: pago/pendente do
    // período anterior nunca aparece nem exporta no período novo.
    setPayments([]);
    setStatus('loading');
    void listCommissionPayments(barbershopId, periodMonth).then((result) => {
      if (cancelled) return;
      setPayments(result.payments);
      setStatus(result.available ? 'remote' : 'unavailable');
    });
    return () => { cancelled = true; };
  }, [barbershopId, periodMonth]);

  const register = useCallback(async (
    input: RegisterInput
  ): Promise<CommissionPayment> => {
    const fingerprint = commissionPaymentIntentFingerprint(input);
    if (!intentRef.current || intentRef.current.fingerprint !== fingerprint) {
      intentRef.current = { fingerprint, key: newIdempotencyKey() };
    }
    const { key } = intentRef.current;
    try {
      const payment = await createCommissionPayment({ ...input, idempotencyKey: key });
      intentRef.current = null;
      setPayments((current) => [
        payment,
        ...current.filter((entry) => entry.id !== payment.id)
      ]);
      setStatus('remote');
      return payment;
    } catch (error) {
      if (error instanceof CommissionPaymentUnknownOutcomeError) {
        const current = await reload().catch(() => [] as CommissionPayment[]);
        const original = current.find((entry) => entry.idempotencyKey === key);
        if (original) {
          intentRef.current = null;
          return original;
        }
      }
      throw error;
    }
  }, [reload]);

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
