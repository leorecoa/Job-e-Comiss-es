/**
 * Instagram da barbearia com formato guiado: aceita "@usuario", "usuario",
 * "instagram.com/usuario" e a URL completa, e normaliza para a URL pública.
 * Vazio é válido (campo opcional); qualquer outra forma é inválida.
 */

const USERNAME_PATTERN = /^[A-Za-z0-9._]{1,30}$/;

const isValidUsername = (username: string): boolean => (
  USERNAME_PATTERN.test(username)
  && !username.startsWith('.')
  && !username.endsWith('.')
  && !username.includes('..')
);

/** Retorna a URL normalizada, '' para vazio ou null para formato inválido. */
export const normalizeInstagramUrl = (value: string): string | null => {
  const trimmed = value.trim();
  if (!trimmed) return '';

  let username = trimmed;
  const urlMatch = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#]+)\/?(?:[?#].*)?$/i.exec(trimmed);
  if (urlMatch) {
    username = urlMatch[1];
  } else if (trimmed.includes('/') || trimmed.includes(':')) {
    return null;
  } else if (username.startsWith('@')) {
    username = username.slice(1);
  }

  try {
    username = decodeURIComponent(username);
  } catch {
    return null;
  }
  return isValidUsername(username) ? `https://www.instagram.com/${username}` : null;
};

export const getInstagramError = (value: string): string | null => (
  normalizeInstagramUrl(value) === null
    ? 'Instagram inválido. Use @usuario, usuario ou o link instagram.com/usuario.'
    : null
);
