import { createHash } from 'node:crypto';
import { callBookingRpc, getServerCredentials } from './_shared.js';
import { resolveSlugAliasBarbershopId } from './_slugAlias.js';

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
 * Rota de barbearia nunca devolve o `index.html` original: sem
 * barbearia encontrada, com token inválido/expirado, sem credenciais ou
 * com qualquer falha, a prévia é neutra e honesta (sem nome, imagem ou
 * ícone da plataforma e sem dado de cliente ou de outra barbearia) e a
 * SPA mostra o estado de link expirado como antes. Sem capa nem logo
 * cadastrada, a prévia leva nome e cor da barbearia, sem imagem.
 * Nenhum dado além da identidade pública já exibida na página entra na
 * prévia.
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

// Endereço manual de logo/capa pode vir relativo ao próprio domínio ou
// sem esquema; a prévia precisa de endereço absoluto para o robô do
// aplicativo de mensagens buscar a imagem da barbearia.
const cleanImageUrl = (value: unknown, origin: string): string | null => {
  const url = cleanText(value, 600);
  if (!url) return null;
  if (/^https:\/\//i.test(url)) return url;
  if (url.startsWith('//')) return `https:${url}`;
  if (url.startsWith('/') && !url.startsWith('/api/')) return `${origin}${url}`;
  return null;
};

export type ShareMetaOptions = {
  title?: string;
  description?: string;
  url?: string;
  imageAlt?: string;
};

type ShareMeta = {
  title: string;
  description: string;
  image: string | null;
  imageAlt: string;
  url: string | null;
  siteName: string;
  themeColor: string | null;
  iconUrl: string | null;
};

export const buildShareMeta = (shop: ShareBarbershop, origin: string, options: ShareMetaOptions = {}): ShareMeta => {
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
    imageAlt: options.imageAlt || `${shop.name} — agendamento online`,
    url: options.url || `${origin}/book/${shop.slug}`,
    siteName: shop.name,
    themeColor: shop.primaryColor && HEX_COLOR_PATTERN.test(shop.primaryColor)
      ? shop.primaryColor.toLowerCase()
      : null,
    iconUrl: shop.logoUrl
  };
};

// Prévia honesta de link de barbearia sem barbearia resolvida: nomeia só
// a superfície (selos ou agendamento), sem marca, imagem ou ícone da
// plataforma e sem vazar cliente ou outra barbearia.
export const buildNeutralShareMeta = (kind: 'selos' | 'agendamento'): ShareMeta => (kind === 'selos'
  ? {
    title: 'Cartão de selos',
    description: 'Acompanhe seus selos de fidelidade e veja quantos faltam para o corte grátis.',
    image: null,
    imageAlt: 'Cartão de selos',
    url: null,
    siteName: 'Cartão de selos',
    themeColor: null,
    iconUrl: null
  }
  : {
    title: 'Agendamento online',
    description: DEFAULT_DESCRIPTION,
    image: null,
    imageAlt: 'Agendamento online',
    url: null,
    siteName: 'Agendamento online',
    themeColor: null,
    iconUrl: null
  });

// Substituição por função: nome/descrição com "$&", "$'" ou "$$" entram
// literais na prévia, sem expandir padrões de substituição do replace.
const replaceMeta = (html: string, pattern: RegExp, replacement: string): string => (
  pattern.test(html) ? html.replace(pattern, () => replacement) : html
);

const removeMeta = (html: string, pattern: RegExp): string => html.replace(pattern, '');

/** Troca as meta tags de compartilhamento do index.html pelas da barbearia. */
const applyShareMeta = (html: string, meta: ShareMeta): string => {
  const title = escapeAttribute(meta.title);
  const description = escapeAttribute(meta.description);
  const image = meta.image ? escapeAttribute(meta.image) : null;
  const imageAlt = escapeAttribute(meta.imageAlt);
  const siteName = escapeAttribute(meta.siteName);

  let result = html;
  result = replaceMeta(result, /<title>[^<]*<\/title>/, `<title>${title}</title>`);
  result = replaceMeta(result, /<meta name="description" content="[^"]*" \/>/,
    `<meta name="description" content="${description}" />`);
  result = replaceMeta(result, /<meta name="apple-mobile-web-app-title" content="[^"]*" \/>/,
    `<meta name="apple-mobile-web-app-title" content="${siteName}" />`);
  result = replaceMeta(result, /<meta property="og:title" content="[^"]*" \/>/,
    `<meta property="og:title" content="${title}" />`);
  result = replaceMeta(result, /<meta property="og:description" content="[^"]*" \/>/,
    `<meta property="og:description" content="${description}" />`);
  result = meta.url
    ? replaceMeta(result, /<meta property="og:url" content="[^"]*" \/>/,
      `<meta property="og:url" content="${escapeAttribute(meta.url)}" />`)
    : removeMeta(result, /\s*<meta property="og:url" content="[^"]*" \/>/);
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
  result = replaceMeta(result, /<meta name="twitter:card" content="[^"]*" \/>/,
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}" />`);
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
  result = meta.url
    ? replaceMeta(result, /<link rel="canonical" href="[^"]*" \/>/,
      `<link rel="canonical" href="${escapeAttribute(meta.url)}" />`)
    : removeMeta(result, /\s*<link rel="canonical" href="[^"]*" \/>/);
  if (meta.themeColor) {
    result = replaceMeta(result, /<meta name="theme-color" content="[^"]*" \/>/,
      `<meta name="theme-color" content="${meta.themeColor}" />`);
  }
  // Ícone e manifesto da plataforma não vestem página de barbearia: com
  // logo cadastrada, o ícone da aba é a logo dela; sem logo, nenhum
  // ícone genérico sobra para o aplicativo de mensagens usar de prévia.
  result = removeMeta(result, /\s*<link rel="manifest" href="[^"]*" \/>/);
  if (meta.iconUrl) {
    const icon = escapeAttribute(meta.iconUrl);
    result = result
      .replace(/<link rel="icon"[^>]*\/>/g, () => `<link rel="icon" href="${icon}" />`)
      .replace(/<link rel="apple-touch-icon"[^>]*\/>/g, () => `<link rel="apple-touch-icon" href="${icon}" />`);
  } else {
    result = result
      .replace(/\s*<link rel="icon"[^>]*\/>/g, '')
      .replace(/\s*<link rel="apple-touch-icon"[^>]*\/>/g, '');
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

export const injectShareMeta = (
  html: string,
  shop: ShareBarbershop,
  origin: string,
  options: ShareMetaOptions = {}
): string => applyShareMeta(html, buildShareMeta(shop, origin, options));

export const injectNeutralShareMeta = (html: string, kind: 'selos' | 'agendamento'): string => (
  applyShareMeta(html, buildNeutralShareMeta(kind))
);

const fetchBarbershop = async (slug: string, origin: string): Promise<ShareBarbershop | null> => {
  const credentials = getServerCredentials();
  if (!credentials) return null;
  const fetchBy = (filter: Record<string, string>) => {
    const query = new URLSearchParams({
      select: 'id,name,slug,description,logo_url,cover_image_url,address,primary_color',
      ...filter,
      active: 'eq.true',
      limit: '1'
    });
    return fetch(`${credentials.url}/rest/v1/barbershops?${query}`, {
      headers: { apikey: credentials.key, authorization: `Bearer ${credentials.key}` },
      signal: AbortSignal.timeout(8_000)
    });
  };
  let response = await fetchBy({ slug: `eq.${slug}` });
  if (!response.ok) return null;
  let rows: unknown = await response.json();
  let aliasShopId: string | null = null;
  if (Array.isArray(rows) && rows.length === 0) {
    aliasShopId = await resolveSlugAliasBarbershopId(slug);
    if (!aliasShopId) return null;
    response = await fetchBy({ id: `eq.${aliasShopId}` });
    if (!response.ok) return null;
    rows = await response.json();
  }
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  const row = rows[0] as Record<string, unknown>;
  const name = cleanText(row.name, 80);
  const canonicalSlug = cleanText(row.slug, 80);
  if (!name || !canonicalSlug || !SLUG_PATTERN.test(canonicalSlug)
    || (aliasShopId ? row.id !== aliasShopId : canonicalSlug !== slug)) return null;
  return {
    name,
    slug: canonicalSlug,
    description: cleanText(row.description, 200),
    logoUrl: cleanImageUrl(row.logo_url, origin),
    coverImageUrl: cleanImageUrl(row.cover_image_url, origin),
    address: cleanText(row.address, 160),
    primaryColor: cleanText(row.primary_color, 7)
  };
};

// Prévia do cartão de selos: o token do cliente vira resumo SHA-256 e só
// o resumo consulta o banco, igual à leitura pública do cartão. A prévia
// carrega só a identidade pública da barbearia (nome, capa/logo, cor);
// nenhum dado do cliente e nenhum token entra nas meta tags.
const fetchLoyaltyBarbershop = async (token: string, origin: string): Promise<ShareBarbershop | null> => {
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
    logoUrl: cleanImageUrl(card.logoUrl, origin),
    coverImageUrl: cleanImageUrl(card.coverImageUrl, origin),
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

  const indexResponse = await fetch(`${origin}/index.html`, {
    signal: AbortSignal.timeout(8_000)
  }).catch(() => null);
  if (!indexResponse?.ok) {
    return new Response('Service unavailable', { status: 503, headers: { 'cache-control': 'no-store' } });
  }
  const html = await indexResponse.text();

  // As reescritas /book/:slug e /selos/:token mantêm o caminho original;
  // slug e token também podem vir nos parâmetros da reescrita. O token
  // nunca sai deste domínio.
  const pathSegments = url.pathname.split('/').filter(Boolean);
  const loyaltyToken = url.searchParams.get('token')?.trim()
    || (pathSegments[0] === 'selos' ? pathSegments[1] || '' : '');
  const slug = (url.searchParams.get('slug')?.trim().toLowerCase() || '')
    || (pathSegments[0] === 'book' ? (pathSegments[1] || '').toLowerCase() : '');
  const isLoyaltyShare = loyaltyToken.length > 0 || pathSegments[0] === 'selos';
  const isBookingShare = !isLoyaltyShare && (slug.length > 0 || pathSegments[0] === 'book');

  // Endereço anterior redireciona de forma permanente para o atual:
  // link compartilhado antigo continua abrindo, já no nome novo.
  if (isBookingShare && slug.length >= 3 && slug.length <= 80 && SLUG_PATTERN.test(slug)) {
    const canonicalShop = await fetchBarbershop(slug, origin).catch(() => null);
    if (canonicalShop && canonicalShop.slug !== slug) {
      return new Response(null, {
        status: 308,
        headers: {
          location: `${origin}/book/${canonicalShop.slug}`,
          'cache-control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300',
          'x-content-type-options': 'nosniff'
        }
      });
    }
  }

  let body = html;
  if (isLoyaltyShare) {
    const shop = LOYALTY_TOKEN_PATTERN.test(loyaltyToken)
      ? await fetchLoyaltyBarbershop(loyaltyToken, origin).catch(() => null)
      : null;
    body = shop
      ? injectShareMeta(html, shop, origin, {
        title: `Seus selos na ${shop.name}`,
        description: `Acompanhe seus selos de fidelidade na ${shop.name}: veja quantos faltam para o corte grátis.`,
        imageAlt: `${shop.name} — cartão de selos`,
        // Canonical sem o token do cliente: aponta para a página pública
        // da barbearia, nunca para o link pessoal do cartão.
        url: `${origin}/book/${shop.slug}`
      })
      : injectNeutralShareMeta(html, 'selos');
  } else if (isBookingShare) {
    const shop = slug.length >= 3 && slug.length <= 80 && SLUG_PATTERN.test(slug)
      ? await fetchBarbershop(slug, origin).catch(() => null)
      : null;
    body = shop ? injectShareMeta(html, shop, origin) : injectNeutralShareMeta(html, 'agendamento');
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
