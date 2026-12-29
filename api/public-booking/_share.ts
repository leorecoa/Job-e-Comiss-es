import { createHash } from 'node:crypto';
import { callBookingRpc, getServerCredentials } from './_shared.js';

/**
 * Prévia de compartilhamento da página pública de cada barbearia.
 *
 * Quem recebe o link `/book/:slug` ou `/selos/<token>` no WhatsApp (ou
 * em qualquer rede) vê nome, descrição e imagem da barbearia, não da
 * plataforma; só a página institucional mantém a prévia da plataforma.
 * O token dos selos só vira resumo SHA-256 aqui, no próprio domínio, e
 * não entra em nenhuma meta tag. A rota é
 * reescrita para cá em `vercel.json`; a resposta é o mesmo `index.html`
 * da SPA com as meta tags de compartilhamento trocadas, então o
 * aplicativo abre normalmente para pessoas e robôs de prévia.
 *
 * Sem barbearia encontrada, sem credenciais ou com qualquer falha, a
 * resposta é o `index.html` original (prévia da plataforma) e a SPA
 * mostra o estado de link expirado como antes. Nenhum dado além da
 * identidade pública já exibida na página entra na prévia.
 */

export type ShareBarbershop = {
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  address: string | null;
  primaryColor: string | null;
};

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const LOYALTY_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DEFAULT_DESCRIPTION = 'Agende seu horário online: escolha o serviço, o profissional e o melhor horário.';

const escapeAttribute = (value: string): string => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const cleanText = (value: unknown, maxLength: number): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
};

const cleanImageUrl = (value: unknown): string | null => {
  const url = cleanText(value, 600);
  return url && /^https:\/\//i.test(url) ? url : null;
};

export type ShareMetaOptions = { title?: string; description?: string; url?: string };

export const buildShareMeta = (shop: ShareBarbershop, origin: string, options: ShareMetaOptions = {}) => {
  const title = options.title || `${shop.name} | Agendamento online`;
  const description = options.description || shop.description
    || (shop.address ? `${DEFAULT_DESCRIPTION} ${shop.address}.` : DEFAULT_DESCRIPTION);
  // Sem capa nem logo, nenhuma imagem entra na prévia: a imagem genérica
  // da plataforma não veste a página pública da barbearia.
  const image = shop.coverImageUrl || shop.logoUrl || null;
  return {
    title,
    description: description.slice(0, 200),
    image,
    imageAlt: `${shop.name} — agendamento online`,
    url: options.url || `${origin}/book/${shop.slug}`,
    siteName: shop.name,
    themeColor: shop.primaryColor && HEX_COLOR_PATTERN.test(shop.primaryColor)
      ? shop.primaryColor.toLowerCase()
      : null
  };
};

// Substituição por função: nome/descrição com "$&", "$'" ou "$$" entram
// literais na prévia, sem expandir padrões de substituição do replace.
const replaceMeta = (html: string, pattern: RegExp, replacement: string): string => (
  pattern.test(html) ? html.replace(pattern, () => replacement) : html
);

/** Troca as meta tags de compartilhamento do index.html pelas da barbearia. */
export const injectShareMeta = (html: string, shop: ShareBarbershop, origin: string, options: ShareMetaOptions = {}): string => {
  const meta = buildShareMeta(shop, origin, options);
  const title = escapeAttribute(meta.title);
  const description = escapeAttribute(meta.description);
  const image = meta.image ? escapeAttribute(meta.image) : null;
  const imageAlt = escapeAttribute(meta.imageAlt);
  const url = escapeAttribute(meta.url);
  const siteName = escapeAttribute(meta.siteName);

  let result = html;
  result = replaceMeta(result, /<title>[^<]*<\/title>/, `<title>${title}</title>`);
  result = replaceMeta(result, /<meta name="description" content="[^"]*" \/>/,
    `<meta name="description" content="${description}" />`);
  result = replaceMeta(result, /<meta property="og:title" content="[^"]*" \/>/,
    `<meta property="og:title" content="${title}" />`);
  result = replaceMeta(result, /<meta property="og:description" content="[^"]*" \/>/,
    `<meta property="og:description" content="${description}" />`);
  result = replaceMeta(result, /<meta property="og:url" content="[^"]*" \/>/,
    `<meta property="og:url" content="${url}" />`);
  result = replaceMeta(result, /<meta property="og:site_name" content="[^"]*" \/>/,
    `<meta property="og:site_name" content="${siteName}" />`);
  if (image) {
    result = replaceMeta(result, /<meta property="og:image" content="[^"]*" \/>/,
      `<meta property="og:image" content="${image}" />`);
    result = replaceMeta(result, /<meta property="og:image:secure_url" content="[^"]*" \/>/,
      `<meta property="og:image:secure_url" content="${image}" />`);
    result = replaceMeta(result, /<meta property="og:image:alt" content="[^"]*" \/>/,
      `<meta property="og:image:alt" content="${imageAlt}" />`);
  }
  result = replaceMeta(result, /<meta name="twitter:title" content="[^"]*" \/>/,
    `<meta name="twitter:title" content="${title}" />`);
  result = replaceMeta(result, /<meta name="twitter:description" content="[^"]*" \/>/,
    `<meta name="twitter:description" content="${description}" />`);
  if (image) {
    result = replaceMeta(result, /<meta name="twitter:image" content="[^"]*" \/>/,
      `<meta name="twitter:image" content="${image}" />`);
    result = replaceMeta(result, /<meta name="twitter:image:alt" content="[^"]*" \/>/,
      `<meta name="twitter:image:alt" content="${imageAlt}" />`);
  }
  result = replaceMeta(result, /<link rel="canonical" href="[^"]*" \/>/,
    `<link rel="canonical" href="${url}" />`);
  if (meta.themeColor) {
    result = replaceMeta(result, /<meta name="theme-color" content="[^"]*" \/>/,
      `<meta name="theme-color" content="${meta.themeColor}" />`);
  }
  // Dimensões fixas só valiam para a imagem padrão da plataforma; a imagem
  // da barbearia pode ter qualquer proporção e, sem imagem dela, nenhuma
  // meta de imagem genérica permanece na prévia.
  result = result
    .replace(/\s*<meta property="og:image:width" content="[^"]*" \/>/, '')
    .replace(/\s*<meta property="og:image:height" content="[^"]*" \/>/, '')
    .replace(/\s*<meta property="og:image:type" content="[^"]*" \/>/, '');
  if (!meta.image) {
    result = result
      .replace(/\s*<meta property="og:image" content="[^"]*" \/>/, '')
      .replace(/\s*<meta property="og:image:secure_url" content="[^"]*" \/>/, '')
      .replace(/\s*<meta property="og:image:alt" content="[^"]*" \/>/, '')
      .replace(/\s*<meta name="twitter:image" content="[^"]*" \/>/, '')
      .replace(/\s*<meta name="twitter:image:alt" content="[^"]*" \/>/, '');
  }
  return result;
};

const fetchBarbershop = async (slug: string): Promise<ShareBarbershop | null> => {
  const credentials = getServerCredentials();
  if (!credentials) return null;
  const query = new URLSearchParams({
    select: 'name,slug,description,logo_url,cover_image_url,address,primary_color',
    slug: `eq.${slug}`,
    active: 'eq.true',
    limit: '1'
  });
  const response = await fetch(`${credentials.url}/rest/v1/barbershops?${query}`, {
    headers: { apikey: credentials.key, authorization: `Bearer ${credentials.key}` },
    signal: AbortSignal.timeout(8_000)
  });
  if (!response.ok) return null;
  const rows: unknown = await response.json();
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  const row = rows[0] as Record<string, unknown>;
  const name = cleanText(row.name, 80);
  if (!name || row.slug !== slug) return null;
  return {
    name,
    slug,
    description: cleanText(row.description, 200),
    logoUrl: cleanImageUrl(row.logo_url),
    coverImageUrl: cleanImageUrl(row.cover_image_url),
    address: cleanText(row.address, 160),
    primaryColor: cleanText(row.primary_color, 7)
  };
};

// Prévia do cartão de selos: o token do cliente vira resumo SHA-256 e só
// o resumo consulta o banco, igual à leitura pública do cartão. A prévia
// carrega só a identidade pública da barbearia (nome, capa/logo, cor);
// nenhum dado do cliente e nenhum token entra nas meta tags.
const fetchLoyaltyBarbershop = async (token: string): Promise<ShareBarbershop | null> => {
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const result = await callBookingRpc<unknown>(
    'get_loyalty_card_by_token_hash',
    { p_public_token_hash: tokenHash }
  );
  if (result.errorCode || !result.data || typeof result.data !== 'object') return null;
  const card = result.data as Record<string, unknown>;
  const name = cleanText(card.barbershopName, 80);
  const slug = cleanText(card.barbershopSlug, 80);
  if (!name || !slug || !SLUG_PATTERN.test(slug)) return null;
  return {
    name,
    slug,
    description: null,
    logoUrl: cleanImageUrl(card.logoUrl),
    coverImageUrl: cleanImageUrl(card.coverImageUrl),
    address: null,
    primaryColor: cleanText(card.primaryColor, 7)
  };
};

export async function GET(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return new Response('Method not allowed', { status: 405, headers: { 'cache-control': 'no-store' } });
  }
  const url = new URL(request.url);
  const origin = url.origin;
  const slug = url.searchParams.get('slug')?.trim().toLowerCase() || '';

  const indexResponse = await fetch(`${origin}/index.html`, {
    signal: AbortSignal.timeout(8_000)
  }).catch(() => null);
  if (!indexResponse?.ok) {
    return new Response('Service unavailable', { status: 503, headers: { 'cache-control': 'no-store' } });
  }
  const html = await indexResponse.text();

  // A reescrita /selos/:token mantém o caminho original; o token também
  // pode vir no parâmetro da reescrita. Ele nunca sai deste domínio.
  const pathSegments = url.pathname.split('/').filter(Boolean);
  const loyaltyToken = url.searchParams.get('token')?.trim()
    || (pathSegments[0] === 'selos' ? pathSegments[1] || '' : '');
  const isLoyaltyShare = loyaltyToken.length > 0;

  let body = html;
  if (isLoyaltyShare && LOYALTY_TOKEN_PATTERN.test(loyaltyToken)) {
    const shop = await fetchLoyaltyBarbershop(loyaltyToken).catch(() => null);
    if (shop) {
      body = injectShareMeta(html, shop, origin, {
        title: `Seus selos na ${shop.name}`,
        description: `Acompanhe seus selos de fidelidade na ${shop.name}: veja quantos faltam para o corte grátis.`,
        // Canonical sem o token do cliente: aponta para a página pública
        // da barbearia, nunca para o link pessoal do cartão.
        url: `${origin}/book/${shop.slug}`
      });
    }
  } else if (slug.length >= 3 && slug.length <= 80 && SLUG_PATTERN.test(slug)) {
    const shop = await fetchBarbershop(slug).catch(() => null);
    if (shop) body = injectShareMeta(html, shop, origin);
  }

  return new Response(body, {
    status: 200,
    headers: {
      // Curto de propósito: o HTML referencia os arquivos do deploy atual.
      // A página de selos é pessoal: sem cache compartilhado.
      'cache-control': isLoyaltyShare
        ? 'private, no-store'
        : 'public, max-age=0, s-maxage=60, stale-while-revalidate=300',
      'content-type': 'text/html; charset=utf-8',
      'x-content-type-options': 'nosniff'
    }
  });
}
