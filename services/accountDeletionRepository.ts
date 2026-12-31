import { isSupabaseConfigured, shouldUseLocalFallback, supabase } from '../lib/supabase';

/**
 * Exclusão da própria conta: cliente do endpoint POST /api/account/delete.
 * A sessão vai no header e a senha só nesta chamada, nunca gravada no
 * cliente. Sem a migração da exclusão aplicada no servidor, o endpoint
 * responde 503 e a tela orienta o canal alternativo, sem fingir sucesso.
 */

export const ACCOUNT_DELETION_CONFIRMATION = 'EXCLUIR';

export const canSubmitAccountDeletion = (
  confirmation: string,
  password: string
): boolean => confirmation === ACCOUNT_DELETION_CONFIRMATION
  && password.length > 0;

export class AccountDeletionError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, httpStatus: number, message: string) {
    super(message);
    this.name = 'AccountDeletionError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

const ERROR_MESSAGES: Record<string, string> = {
  ACCOUNT_DELETION_UNAVAILABLE:
    'A exclusão pelo sistema está temporariamente indisponível. Nada foi apagado. Você pode pedir a exclusão pelo canal indicado na página Excluir conta.',
  ACCOUNT_DELETION_PASSWORD_INVALID:
    'Senha incorreta. Confira a senha atual da sua conta e tente de novo. Nada foi apagado.',
  ACCOUNT_DELETION_SUBSCRIPTION_ACTIVE:
    'Sua barbearia tem uma assinatura ativa. Cancele a assinatura em Gestão → Plano antes de excluir a conta. Nada foi apagado.',
  ACCOUNT_DELETION_PASSWORD_RATE_LIMITED:
    'Muitas tentativas de senha incorreta. Aguarde alguns minutos e tente de novo. Nada foi apagado.',
  ACCOUNT_DELETION_PROVIDER_CANCEL_FAILED:
    'Não foi possível cancelar sua assinatura no provedor de cobrança agora, então nada foi apagado. Tente novamente em alguns minutos.',
  ACCOUNT_DELETION_WALLET_INACTIVATION_FAILED:
    'Não foi possível inativar os cartões de selos na Google Wallet agora, então nada foi apagado. Tente novamente em alguns minutos.',
  ACCOUNT_DELETION_OTHER_OWNER:
    'Há outro proprietário vinculado a esta barbearia. Resolva esse vínculo antes de excluir a conta. Nada foi apagado.',
  ACCOUNT_DELETION_UNAUTHORIZED:
    'Sua sessão expirou. Entre novamente para excluir a conta.',
  ACCOUNT_DELETION_INVALID_INPUT:
    'Digite EXCLUIR e a senha atual da sua conta para confirmar.',
  ACCOUNT_DELETION_INCOMPLETE:
    'A exclusão começou, mas não foi concluída. Tente novamente para concluir; se persistir, peça ajuda pelo canal indicado na página Excluir conta.'
};

export const accountDeletionErrorMessage = (code: string): string =>
  ERROR_MESSAGES[code]
  || 'Não foi possível concluir a exclusão agora. Tente novamente.';

export const postAccountDeletion = async (
  password: string,
  fetchFn: typeof fetch = fetch
): Promise<void> => {
  if (!isSupabaseConfigured || shouldUseLocalFallback || !supabase) {
    throw new AccountDeletionError(
      'ACCOUNT_DELETION_UNAVAILABLE',
      503,
      accountDeletionErrorMessage('ACCOUNT_DELETION_UNAVAILABLE')
    );
  }
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) {
    throw new AccountDeletionError(
      'ACCOUNT_DELETION_UNAUTHORIZED',
      401,
      accountDeletionErrorMessage('ACCOUNT_DELETION_UNAUTHORIZED')
    );
  }

  let response: Response;
  try {
    response = await fetchFn('/api/account/delete', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        confirmation: ACCOUNT_DELETION_CONFIRMATION,
        password
      })
    });
  } catch {
    throw new AccountDeletionError(
      'ACCOUNT_DELETION_UNAVAILABLE',
      503,
      accountDeletionErrorMessage('ACCOUNT_DELETION_UNAVAILABLE')
    );
  }

  if (!response.ok) {
    const body = await response.json().catch(() => null) as {
      code?: unknown;
    } | null;
    const code = typeof body?.code === 'string'
      ? body.code
      : 'ACCOUNT_DELETION_UNAVAILABLE';
    throw new AccountDeletionError(
      code,
      response.status,
      accountDeletionErrorMessage(code)
    );
  }
};
