/**
 * Validação do catálogo (serviços): preço em formato brasileiro,
 * duração inteira e comissão opcional. Valor inválido vira erro claro
 * no campo, nunca zero silencioso.
 */

export const SERVICE_DURATION_MIN_MINUTES = 5;
export const SERVICE_DURATION_MAX_MINUTES = 480;

export type CatalogFieldResult =
  | { ok: true; value: number }
  | { ok: false; error: string };

/**
 * Aceita "35", "35,00", "35.00", "1.234,56" e "R$ 35,00".
 * Vazio, negativo ou texto inválido retornam erro.
 */
export const parseCatalogPrice = (raw: string): CatalogFieldResult => {
  const text = (raw || '').trim().replace(/^R\$\s*/i, '');
  if (!text) return { ok: false, error: 'Informe o valor do serviço.' };
  if (text.startsWith('-')) return { ok: false, error: 'O valor não pode ser negativo.' };
  const normalized = text.includes(',')
    ? text.replace(/\./g, '').replace(',', '.')
    : text;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return { ok: false, error: 'Confira o valor: use números, como 35,00.' };
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) {
    return { ok: false, error: 'Confira o valor: use números, como 35,00.' };
  }
  return { ok: true, value: Math.round(value * 100) / 100 };
};

export const parseCatalogDuration = (raw: string): CatalogFieldResult => {
  const text = (raw || '').trim();
  if (!text) return { ok: false, error: 'Informe a duração em minutos.' };
  if (!/^\d+$/.test(text)) {
    return { ok: false, error: `A duração deve ser um número inteiro entre ${SERVICE_DURATION_MIN_MINUTES} e ${SERVICE_DURATION_MAX_MINUTES} minutos.` };
  }
  const value = Number(text);
  if (value < SERVICE_DURATION_MIN_MINUTES || value > SERVICE_DURATION_MAX_MINUTES) {
    return { ok: false, error: `A duração deve ficar entre ${SERVICE_DURATION_MIN_MINUTES} e ${SERVICE_DURATION_MAX_MINUTES} minutos.` };
  }
  return { ok: true, value };
};

/**
 * Comissão vazia é ausência de taxa (null preservado), não zero.
 * Retorna value null quando o campo está vazio.
 */
export const parseCatalogCommission = (
  raw: string
): { ok: true; value: number | null } | { ok: false; error: string } => {
  const text = (raw || '').trim().replace('%', '').trim();
  if (!text) return { ok: true, value: null };
  const normalized = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return { ok: false, error: 'Confira a comissão: use um percentual entre 0 e 100, ou deixe vazio.' };
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    return { ok: false, error: 'A comissão deve ficar entre 0 e 100%.' };
  }
  return { ok: true, value };
};

const normalizeCatalogName = (name: string): string => name
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toLocaleLowerCase('pt-BR')
  .replace(/\s+/g, ' ');

/** Nome duplicado na mesma barbearia (sem acento/caixa), ignorando o próprio item. */
export const findDuplicateCatalogName = <T extends { id: string; name: string }>(
  items: T[],
  name: string,
  ignoreId?: string
): T | undefined => {
  const target = normalizeCatalogName(name);
  if (!target) return undefined;
  return items.find((item) => item.id !== ignoreId && normalizeCatalogName(item.name) === target);
};

export const duplicateServiceNameMessage = (name: string): string =>
  `Já existe um serviço chamado "${name.trim()}" nesta barbearia. Use outro nome ou edite o serviço existente.`;

export const duplicateBarberNameMessage = (name: string): string =>
  `Já existe um barbeiro chamado "${name.trim()}" nesta barbearia. Use outro nome ou edite o cadastro existente.`;
