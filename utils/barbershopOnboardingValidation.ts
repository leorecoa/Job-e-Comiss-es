/**
 * Regras do endereço público da barbearia e limites dos textos do
 * cadastro. O mesmo contrato vale na tela, no repositório e na função
 * do banco que cria a barbearia: endereço do link entre 3 e 80
 * caracteres (o agendamento público recusa fora dessa faixa), nome até
 * 120, endereço até 300 e descrição até 1000 caracteres.
 */

export const BARBERSHOP_SLUG_MIN_LENGTH = 3;
export const BARBERSHOP_SLUG_MAX_LENGTH = 80;
export const BARBERSHOP_NAME_MAX_LENGTH = 120;
export const BARBERSHOP_ADDRESS_MAX_LENGTH = 300;
export const BARBERSHOP_DESCRIPTION_MAX_LENGTH = 1000;

export const BARBERSHOP_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Palavras que são rotas do sistema e nunca endereço de barbearia. */
export const RESERVED_BARBERSHOP_SLUGS = new Set([
  'admin', 'agendar', 'api', 'auth', 'book', 'cadastro',
  'convite-parceiro', 'entrar', 'excluir-conta', 'onboarding',
  'privacidade', 'selos', 'suporte', 'termos'
]);

export const isReservedBarbershopSlug = (value: string): boolean => (
  RESERVED_BARBERSHOP_SLUGS.has(value.trim().toLowerCase())
);

export const BARBERSHOP_SLUG_ERROR =
  `O endereço do link precisa ter entre ${BARBERSHOP_SLUG_MIN_LENGTH} e ${BARBERSHOP_SLUG_MAX_LENGTH} caracteres, só com letras minúsculas, números e hífens. Exemplo: barbearia-do-ze.`;

export const normalizeBarbershopSlug = (value: string): string => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .trim()
  .replace(/[^a-z0-9\s-]/g, '')
  .replace(/\s+/g, '-')
  .replace(/-+/g, '-')
  .replace(/^-|-$/g, '');

export const isValidBarbershopSlug = (value: string): boolean => (
  value.length >= BARBERSHOP_SLUG_MIN_LENGTH
  && value.length <= BARBERSHOP_SLUG_MAX_LENGTH
  && BARBERSHOP_SLUG_PATTERN.test(value)
  && !isReservedBarbershopSlug(value)
);

/** Endereço antigo fora da faixa atual: o link público não abre até corrigir. */
export const needsBarbershopSlugCorrection = (slug: string | null | undefined): boolean => (
  Boolean(slug?.trim()) && !isValidBarbershopSlug(slug!.trim().toLowerCase())
);

export type BarbershopTextInput = {
  name: string;
  address?: string | null;
  description?: string | null;
};

/** Primeira mensagem de limite excedido, ou null quando está tudo dentro. */
export const getBarbershopTextLimitError = (input: BarbershopTextInput): string | null => {
  if (input.name.trim().length > BARBERSHOP_NAME_MAX_LENGTH) {
    return `O nome da barbearia pode ter no máximo ${BARBERSHOP_NAME_MAX_LENGTH} caracteres.`;
  }
  if ((input.address?.trim().length ?? 0) > BARBERSHOP_ADDRESS_MAX_LENGTH) {
    return `O endereço pode ter no máximo ${BARBERSHOP_ADDRESS_MAX_LENGTH} caracteres.`;
  }
  if ((input.description?.trim().length ?? 0) > BARBERSHOP_DESCRIPTION_MAX_LENGTH) {
    return `A descrição pode ter no máximo ${BARBERSHOP_DESCRIPTION_MAX_LENGTH} caracteres.`;
  }
  return null;
};
