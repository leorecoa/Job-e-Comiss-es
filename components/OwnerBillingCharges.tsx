import React from 'react';
import type { BillingCharge } from '../services/billingRepository';
import { Badge } from './ui';

/**
 * Histórico de cobranças da assinatura do dono, com estado em linguagem
 * simples e link da fatura hospedada. Extraído de OwnerBillingView sem
 * mudança de comportamento.
 */

const CHARGE_STATUS_LABEL: Record<string, string> = {
  PENDING: 'Aguardando pagamento',
  CONFIRMED: 'Pago',
  RECEIVED: 'Pago',
  RECEIVED_IN_CASH: 'Pago',
  OVERDUE: 'Vencida',
  REFUNDED: 'Estornada',
  REFUND_REQUESTED: 'Estorno solicitado',
  REFUND_IN_PROGRESS: 'Estorno em andamento',
  DELETED: 'Excluída'
};

export const chargeStatusLabel = (status: string): string =>
  CHARGE_STATUS_LABEL[status] || 'Em análise';

export const formatChargeDate = (isoDate: string): string => {
  const [year, month, day] = isoDate.split('-');
  return year && month && day ? `${day}/${month}/${year}` : isoDate;
};

export const formatChargeValue = (valueCents: number): string =>
  (valueCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export type OwnerBillingChargesProps = {
  charges: BillingCharge[] | null | undefined;
  isFoundingPartner: boolean;
  hidePurchaseFlow: boolean;
  effective: string;
};

export const OwnerBillingCharges: React.FC<OwnerBillingChargesProps> = ({
  charges, isFoundingPartner, hidePurchaseFlow, effective
}) => (
  <>
      {charges && charges.length === 0 && (
        <div className="mt-8" aria-label="Histórico de cobranças">
          <h3 className="text-base font-bold text-foreground">Histórico de cobranças</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Nenhuma cobrança ainda. {isFoundingPartner
              ? 'Barbearia parceira fundadora: nenhuma fatura é gerada.'
              : hidePurchaseFlow
              ? 'Quando houver registros, eles aparecem aqui para consulta.'
              : effective === 'trial'
              ? 'Durante o teste grátis de 14 dias nada é cobrado; a primeira fatura aparece aqui depois do teste.'
              : effective === 'unassigned'
                  ? 'Quando uma fatura for gerada, ela aparece aqui.'
                : 'Quando uma fatura for gerada, ela aparece aqui com valor, vencimento e link para pagar.'}
          </p>
        </div>
      )}

      {charges && charges.length > 0 && (
        <div className="mt-8" aria-label="Histórico de cobranças">
          <h3 className="text-base font-bold text-foreground">Histórico de cobranças</h3>
          <ul className="mt-3 divide-y divide-border border border-border">
            {charges.map((charge) => (
              <li
                key={charge.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <span className="text-sm text-foreground">
                  <strong>{formatChargeValue(charge.valueCents)}</strong>
                  {' · vencimento '}
                  {formatChargeDate(charge.dueDate)}
                  {charge.billingType
                    ? ` · ${charge.billingType === 'PIX' ? 'Pix' : 'Cartão de crédito'}`
                    : ''}
                  {charge.paymentDate
                    ? ` · pago em ${formatChargeDate(charge.paymentDate)}`
                    : ''}
                </span>
                <span className="flex items-center gap-3">
                  <Badge tone={chargeStatusLabel(charge.status) === 'Pago'
                    ? 'success'
                    : charge.status === 'OVERDUE' ? 'warning' : 'neutral'}>
                    {chargeStatusLabel(charge.status)}
                  </Badge>
                  {charge.invoiceUrl && !hidePurchaseFlow && (
                    <a
                      href={charge.invoiceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm font-semibold text-foreground underline"
                    >
                      Ver fatura
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
  </>
);
