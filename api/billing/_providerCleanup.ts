import type { AsaasClient } from './_asaas.js';
import {
  recordProviderOrphan,
  resolveProviderOrphan
} from './_reconciliation.js';
import { callBillingRpc } from './_shared.js';

/**
 * Encerramento e limpeza no provedor sem órfão silencioso
 * (migração 074).
 *
 * A recorrência antiga só é considerada encerrada quando o provedor
 * confirma a exclusão (404 conta como já encerrada, tratado no
 * cliente) e a confirmação é gravada em provider_canceled_at pela
 * RPC do servidor. Cancelar de novo, reassinar e desfazer o
 * cancelamento conferem essa marca: sem ela, encerram a antiga
 * antes de criar outra, e falha nesse encerramento aborta a
 * operação sem criar segunda recorrência cobrando junto.
 *
 * Limpeza que falha depois de a operação principal concluir com
 * segurança não vira erro para o dono, mas também não some: gera
 * pendência de reconciliação provider_orphan, idempotente pelo id
 * do provedor e visível na contagem do Super Admin. Antes da
 * migração, o contexto não traz provider_canceled_at (tratado como
 * não confirmado, o caminho seguro de encerrar antes), a RPC de
 * marcação não existe e a pendência do novo tipo é recusada: os
 * dois casos ficam em log, sem sucesso falso, e repetir a operação
 * tenta encerrar e marcar de novo.
 */

/**
 * Grava a confirmação de encerramento da recorrência da barbearia.
 * Falha (inclusive antes da migração 074) não desfaz o encerramento
 * já confirmado pelo provedor: fica em log e como pendência, e a
 * próxima operação repete o encerramento (404) e a marcação.
 */
export const markProviderCanceled = async (
  barbershopId: string,
  subscriptionId: string
): Promise<boolean> => {
  const marked = await callBillingRpc<{ result: string }>(
    'billing_mark_provider_canceled_for_barbershop',
    { p_barbershop_id: barbershopId }
  );
  if (marked.errorCode || !marked.data) {
    console.warn(JSON.stringify({
      code: 'BILLING_PROVIDER_CANCELED_MARK_FAILED',
      subscriptionId
    }));
    await recordProviderOrphan({ subscriptionId });
    return false;
  }
  await resolveProviderOrphan(subscriptionId);
  return true;
};

/**
 * Encerra a recorrência gravada da barbearia e marca a confirmação.
 * Falha do provedor registra a pendência de órfão e relança o erro:
 * quem chama aborta sem criar outra recorrência e sem responder
 * sucesso de um encerramento que não aconteceu.
 */
export const closeProviderSubscription = async (
  client: AsaasClient,
  barbershopId: string,
  subscriptionId: string
): Promise<void> => {
  try {
    await client.cancelSubscription(subscriptionId);
  } catch (error) {
    await recordProviderOrphan({ subscriptionId });
    throw error;
  }
  await markProviderCanceled(barbershopId, subscriptionId);
};

/**
 * Limpeza de recorrência recém-criada que não foi gravada (órfã de
 * verdade, sem linha local): falha ao encerrar gera pendência pelo
 * id dela, sem marcar a assinatura gravada da barbearia.
 */
export const cancelOrphanSubscription = async (
  client: AsaasClient,
  subscriptionId: string
): Promise<boolean> => {
  try {
    await client.cancelSubscription(subscriptionId);
  } catch {
    await recordProviderOrphan({ subscriptionId });
    return false;
  }
  await resolveProviderOrphan(subscriptionId);
  return true;
};

/**
 * Exclui cobrança avulsa pendente (diferença proporcional). Falha
 * gera pendência pelo id da cobrança, ligada à recorrência quando
 * conhecida, sem abortar a operação principal já concluída.
 */
export const deleteOrphanPayment = async (
  client: AsaasClient,
  subscriptionId: string | null,
  paymentId: string
): Promise<boolean> => {
  try {
    await client.deletePayment(paymentId);
  } catch {
    await recordProviderOrphan({ subscriptionId, paymentId });
    return false;
  }
  await resolveProviderOrphan(paymentId);
  return true;
};

/**
 * Divergência que a limpeza no banco não desfez (ex.: desfazer o
 * agendamento após falha no provedor): registra a pendência pela
 * recorrência envolvida em vez de descartar o erro da RPC.
 */
export const recordCleanupDivergence = async (
  subscriptionId: string | null
): Promise<void> => {
  await recordProviderOrphan({ subscriptionId });
};
