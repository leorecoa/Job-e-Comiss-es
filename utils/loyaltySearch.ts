interface LoyaltySearchCard {
  clientName: string;
  clientPhoneDigits: string;
}

const normalize = (value: string): string => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('pt-BR')
  .trim();

/**
 * Busca de clientes com selos por nome ou telefone.
 *
 * Nome e telefone são critérios separados: termo sem dígitos nunca
 * entra no filtro de telefone. Antes, buscar um nome gerava dígitos
 * vazios e `includes('')` aceitava todos os cartões, então a lista
 * parecia não procurar ninguém. Acentos também não atrapalham:
 * "jesse" encontra "Jessé".
 */
export const filterLoyaltyCards = <T extends LoyaltySearchCard>(
  cards: T[],
  search: string
): T[] => {
  const term = normalize(search);
  if (!term) return cards;
  const digits = search.replace(/\D/g, '');
  return cards.filter((card) =>
    normalize(card.clientName).includes(term)
    || (digits.length > 0 && card.clientPhoneDigits.includes(digits)));
};
