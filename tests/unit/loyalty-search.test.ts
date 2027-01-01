import { describe, expect, it } from 'vitest';
import { filterLoyaltyCards } from '../../utils/loyaltySearch';

const cards = [
  { clientName: 'LEANDRO JESSE DA SILVA', clientPhoneDigits: '81999990001' },
  { clientName: 'Claudio Souza', clientPhoneDigits: '81988880002' },
  { clientName: 'Maria Jessé', clientPhoneDigits: '81977770003' },
];

describe('busca de clientes com selos', () => {
  it('nome filtra de verdade, sem aceitar todos por telefone vazio', () => {
    expect(filterLoyaltyCards(cards, 'LEANDRO JESSE DA SILVA'))
      .toEqual([cards[0]]);
    expect(filterLoyaltyCards(cards, 'claudio')).toEqual([cards[1]]);
  });

  it('acento não atrapalha e telefone continua encontrando', () => {
    expect(filterLoyaltyCards(cards, 'jesse')).toEqual([cards[0], cards[2]]);
    expect(filterLoyaltyCards(cards, '98888')).toEqual([cards[1]]);
    expect(filterLoyaltyCards(cards, '(81) 97777')).toEqual([cards[2]]);
  });

  it('sem termo mostra todos e termo sem dono mostra nenhum', () => {
    expect(filterLoyaltyCards(cards, '  ')).toEqual(cards);
    expect(filterLoyaltyCards(cards, 'ninguem')).toEqual([]);
  });
});
