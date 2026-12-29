export interface LoyaltyShareNavigator {
  share?: (data: { title: string; text: string; url: string }) => Promise<void>;
  clipboard?: { writeText: (text: string) => Promise<void> };
}

export type LoyaltyShareResult = 'shared' | 'copied' | 'cancelled';

/**
 * Compartilha o link de selos pela folha nativa do aparelho quando ela
 * existe; sem folha nativa, copia o link. Cancelar a folha não é erro:
 * o link novo já foi gerado e continua visível para copiar depois.
 * Sem folha e sem área de transferência, lança erro claro — nunca
 * sucesso falso.
 */
export const shareOrCopyLoyaltyLink = async (
  data: { title: string; text: string; url: string },
  nav: LoyaltyShareNavigator
): Promise<LoyaltyShareResult> => {
  if (typeof nav.share === 'function') {
    try {
      await nav.share(data);
      return 'shared';
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'AbortError') return 'cancelled';
      // Folha nativa falhou por outro motivo: tenta copiar antes de desistir.
    }
  }
  if (nav.clipboard) {
    await nav.clipboard.writeText(data.url);
    return 'copied';
  }
  throw new Error(
    'Não foi possível compartilhar nem copiar o link neste aparelho. '
    + 'Copie o link mostrado na tela e envie para o cliente.'
  );
};
