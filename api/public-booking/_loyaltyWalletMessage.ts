import { getServerCredentials, jsonResponse } from './_shared.js';
import { walletClassIdForSlug, walletObjectIdForSlug } from './_loyaltyWallet.js';

// Recado manual do proprietário para os cartões de selos já salvos na
// Google Wallet e localização da barbearia no passe.
//
// O recado usa addMessage com TEXT_AND_NOTIFY: na classe do passe
// alcança todos os cartões salvos; no objeto, só o cliente escolhido. O
// Google adiciona a mensagem aos detalhes e tenta avisar no celular.
// Entrega não é garantida pelo sistema: depende de notificações da
// carteira ligadas no aparelho do cliente, e o Google limita avisos
// a 3 por passe em 24 horas. Por isso não há nova tentativa
// automática aqui: repetir poderia duplicar o recado e gastar a cota.
//
// A localização usa merchantLocations da classe, sem migração: só
// entram coordenadas exatas já presentes no link completo do Google
// Maps cadastrado nas avaliações (!3d latitude, !4d longitude) ou
// coordenadas explícitas no fim do endereço. Link curto e endereço em
// texto livre não viram localização inventada. O aviso de proximidade
// também depende de localização precisa sempre ligada e das
// notificações da carteira; raio, tempo e texto são do Google.

export interface WalletMessageInput {
  header: string;
  body: string;
  idempotencyKey: string;
  /** Cartão escolhido; ausente ou null envia para todos os salvos. */
  cardId: string | null;
}

export interface MerchantLocation {
  latitude: number;
  longitude: number;
}

const cleanText = (value: unknown, maxLength: number): string =>
  typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength)
    : '';

/** Recado curto, sem link: link externo no passe é vetor de abuso. */
export const parseWalletMessage = (
  value: unknown
): WalletMessageInput | null => {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const header = cleanText(raw.header, 60);
  const body = cleanText(raw.body, 240);
  const idempotencyKey = cleanText(raw.idempotencyKey, 80);
  const cardId = raw.cardId === null || raw.cardId === undefined
    ? null
    : cleanText(raw.cardId, 36);
  if (header.length < 3 || body.length < 3) return null;
  if (/https?:\/\/|www\./i.test(`${header} ${body}`)) return null;
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(idempotencyKey)) return null;
  if (cardId !== null
    && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cardId)) {
    return null;
  }
  return { header, body, idempotencyKey, cardId };
};

const validLocation = (
  latitude: number,
  longitude: number
): MerchantLocation | null =>
  Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= -90 && latitude <= 90
    && longitude >= -180 && longitude <= 180
    && !(latitude === 0 && longitude === 0)
    ? { latitude, longitude }
    : null;

/**
 * Coordenadas exatas já cadastradas, sem geocodificar endereço nem
 * seguir link curto: link completo do Maps com !3d/!4d, parâmetro de
 * consulta só com coordenadas, ou "(latitude, longitude)" no fim do
 * endereço. Qualquer outro formato devolve null e nada é inventado.
 */
export const parseMerchantLocation = (
  address: string | null,
  googleReviewsUrl: string | null
): MerchantLocation | null => {
  const url = googleReviewsUrl?.trim() ?? '';
  const place = url.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (place) return validLocation(Number(place[1]), Number(place[2]));
  try {
    const parsed = new URL(url);
    const query = parsed.searchParams.get('q')
      ?? parsed.searchParams.get('query')
      ?? parsed.searchParams.get('ll')
      ?? '';
    const coords = query.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (coords) return validLocation(Number(coords[1]), Number(coords[2]));
  } catch {
    // Link ausente ou inválido: tenta o endereço explícito abaixo.
  }
  const explicit = (address ?? '').trim()
    .match(/\((-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\)\s*$/);
  return explicit
    ? validLocation(Number(explicit[1]), Number(explicit[2]))
    : null;
};

/** Mensagem visível por sete dias; o aviso é tentativa, não garantia. */
export const buildWalletAddMessageRequest = (
  message: WalletMessageInput,
  now: Date = new Date()
): Record<string, unknown> => ({
  message: {
    id: `recado-${message.idempotencyKey}`,
    header: message.header,
    body: message.body,
    messageType: 'TEXT_AND_NOTIFY',
    displayInterval: {
      start: { date: now.toISOString() },
      end: { date: new Date(now.getTime() + 7 * 86_400_000).toISOString() },
    },
  },
});

const subjectFromAccessToken = (accessToken: string): string => {
  try {
    const payload = accessToken.split('.')[1] ?? '';
    const decoded = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as { sub?: unknown };
    return typeof decoded.sub === 'string' ? decoded.sub : '';
  } catch {
    return '';
  }
};

/**
 * Só o proprietário ativo da própria barbearia envia recado, para
 * todos os cartões ou para um cliente escolhido. A leitura usa a sessão dele (isolamento no
 * banco); o identificador da sessão só escolhe a linha do perfil.
 */
export const isActiveShopOwner = async (
  accessToken: string,
  barbershopId: string
): Promise<boolean> => {
  const credentials = getServerCredentials();
  const userId = subjectFromAccessToken(accessToken);
  if (!credentials || !userId || !barbershopId) return false;
  try {
    const response = await fetch(
      `${credentials.url}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`
        + '&select=id,role,barbershop_id,active',
      {
        headers: {
          apikey: credentials.key,
          authorization: `Bearer ${accessToken}`,
        },
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (!response.ok) return false;
    const rows: unknown = await response.json().catch(() => null);
    if (!Array.isArray(rows) || rows.length !== 1) return false;
    const profile = rows[0] as Record<string, unknown>;
    return profile.id === userId
      && profile.role === 'owner'
      && profile.barbershop_id === barbershopId
      && profile.active === true;
  } catch {
    return false;
  }
};

interface WalletMessageShop {
  id: string;
  slug: string;
  walletSlug?: string;
  address: string | null;
  googleReviewsUrl: string | null;
  programEnabled: boolean;
}

/**
 * Publica localização exata (quando cadastrada) e o recado na classe
 * do passe da barbearia. Classe ainda inexistente significa nenhum
 * cartão salvo: código claro, sem sucesso falso. Cota do Google
 * estourada também volta nomeada, sem nova tentativa automática.
 */
export const respondWalletMessageRequest = async (options: {
  message: WalletMessageInput;
  accessToken: string;
  issuerId: string;
  walletAccessToken: string;
  shop: WalletMessageShop | null;
  /** Resumo do token do cliente escolhido, lido com a sessão. */
  targetTokenHash?: string | null;
}): Promise<Response> => {
  const {
    message, accessToken, issuerId, walletAccessToken, shop,
    targetTokenHash = null,
  } = options;
  if (!shop) {
    return jsonResponse(
      { sent: false, code: 'LOYALTY_CARD_NOT_FOUND' }, 404, 'no-store'
    );
  }
  if (!shop.programEnabled) {
    return jsonResponse(
      { sent: false, code: 'LOYALTY_PROGRAM_DISABLED' }, 200, 'no-store'
    );
  }
  if (!await isActiveShopOwner(accessToken, shop.id)) {
    return jsonResponse(
      { sent: false, code: 'WALLET_MESSAGE_FORBIDDEN' }, 403, 'no-store'
    );
  }
  if (message.cardId !== null && !targetTokenHash) {
    return jsonResponse(
      { sent: false, code: 'LOYALTY_CARD_NOT_FOUND' }, 404, 'no-store'
    );
  }
  const classId = walletClassIdForSlug(shop.walletSlug || shop.slug, issuerId);
  // Mensagem na classe alcança todos os cartões salvos; mensagem no
  // objeto alcança só o cartão do cliente escolhido.
  const messageTarget = message.cardId !== null && targetTokenHash
    ? `genericObject/${encodeURIComponent(
      walletObjectIdForSlug(shop.walletSlug || shop.slug, targetTokenHash, issuerId)
    )}`
    : `genericClass/${encodeURIComponent(classId)}`;
  const location = parseMerchantLocation(shop.address, shop.googleReviewsUrl);
  const headers = {
    authorization: `Bearer ${walletAccessToken}`,
    'content-type': 'application/json',
  };
  try {
    // Localização é melhor esforço antes do recado: falha aqui não
    // impede a mensagem, e ausência de coordenada limpa a anterior.
    const locationResponse = await fetch(
      `https://walletobjects.googleapis.com/walletobjects/v1/genericClass/${encodeURIComponent(classId)}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          merchantLocations: location ? [location] : [],
        }),
        signal: AbortSignal.timeout(8_000),
      }
    ).catch(() => null);
    const locationPublished = location !== null
      && locationResponse !== null && locationResponse.ok;
    const response = await fetch(
      `https://walletobjects.googleapis.com/walletobjects/v1/${messageTarget}/addMessage`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(buildWalletAddMessageRequest(message)),
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (response.status === 404) {
      return jsonResponse(
        { sent: false, code: 'WALLET_PASS_NOT_SAVED' }, 200, 'no-store'
      );
    }
    if (response.status === 429) {
      return jsonResponse(
        { sent: false, code: 'WALLET_MESSAGE_QUOTA_EXCEEDED' }, 200, 'no-store'
      );
    }
    if (!response.ok) {
      return jsonResponse(
        { sent: false, code: 'WALLET_MESSAGE_FAILED' }, 200, 'no-store'
      );
    }
    return jsonResponse(
      { sent: true, locationPublished }, 200, 'no-store'
    );
  } catch {
    return jsonResponse(
      { sent: false, code: 'WALLET_MESSAGE_FAILED' }, 200, 'no-store'
    );
  }
};
