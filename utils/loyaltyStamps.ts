/**
 * Regras puras do cartão de selos: saldo, quanto falta para o grátis e
 * formato do token do link público. O token é aleatório longo gerado no
 * painel; no banco fica só o resumo SHA-256 dele.
 */

export interface LoyaltyProgress {
  balance: number;
  stampsRequired: number;
  /** Selos que faltam para o próximo grátis (0 quando já pode resgatar). */
  missing: number;
  canRedeem: boolean;
  /** Posição dentro do ciclo atual, para desenhar os selos. */
  filledInCycle: number;
}

export const loyaltyProgress = (
  balance: number,
  stampsRequired: number
): LoyaltyProgress => {
  const required = Math.min(50, Math.max(2, Math.trunc(stampsRequired) || 10));
  const safeBalance = Math.max(0, Math.trunc(balance) || 0);
  const canRedeem = safeBalance >= required;
  return {
    balance: safeBalance,
    stampsRequired: required,
    missing: canRedeem ? 0 : required - safeBalance,
    canRedeem,
    filledInCycle: canRedeem ? required : safeBalance
  };
};

/** Token do link público: 43 caracteres base64url (32 bytes aleatórios). */
export const LOYALTY_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const isLoyaltyToken = (value: string): boolean =>
  LOYALTY_TOKEN_PATTERN.test(value || '');

/** Extrai o token de `/selos/<token>`; qualquer outro caminho devolve null. */
export const getLoyaltyTokenFromPath = (pathname: string): string | null => {
  const match = /^\/selos\/([A-Za-z0-9_-]{43})\/?$/.exec(pathname || '');
  return match ? match[1] : null;
};

export const isLoyaltyRoutePath = (pathname: string): boolean =>
  pathname === '/selos' || pathname.startsWith('/selos/');

export const loyaltyCardPath = (token: string): string => `/selos/${token}`;

/** Gera token novo e o resumo que vai para o banco. */
export const createLoyaltyToken = async (): Promise<{
  token: string;
  tokenHash: string;
}> => {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const token = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return { token, tokenHash: await hashLoyaltyToken(token) };
};

export const hashLoyaltyToken = async (token: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token)
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
};
