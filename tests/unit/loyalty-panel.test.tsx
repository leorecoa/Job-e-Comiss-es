import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  loadLoyaltyOverview,
  recordLoyaltyStamps,
  saveLoyaltyProgram,
  undoLastLoyaltyStamp,
  type LoyaltyClient
} from '../../services/loyaltyRepository';
import { LoyaltyPanel } from '../../components/LoyaltyPanel';

const fakeClient = (overrides: Partial<LoyaltyClient> = {}): LoyaltyClient => ({
  from: (table: string) => ({
    select: () => ({
      eq: () => {
        const rows = table === 'loyalty_programs'
          ? [{ enabled: true, stamps_required: 10, referral_stamps: 1 }]
          : table === 'loyalty_cards'
            ? [{ id: 'card-1', client_name: 'Cliente Exemplo', client_phone_digits: '81999999999' }]
            : [
                { card_id: 'card-1', stamps: 1, created_at: '2026-12-20T12:00:00Z' },
                { card_id: 'card-1', stamps: 1, created_at: '2026-12-13T12:00:00Z' }
              ];
        const query = Object.assign(
          Promise.resolve({ data: rows, error: null }),
          {
            order: () => query,
            range: (from: number, to: number) => Promise.resolve({
              data: rows.slice(from, to + 1), error: null
            })
          }
        );
        return query;
      }
    })
  }),
  rpc: vi.fn(async () => ({
    data: { balance: 3, stampsRequired: 10, enabled: true, referralStamps: 1 },
    error: null
  })),
  ...overrides
});

describe('fidelidade por selos: repositório do painel', () => {
  it('monta saldo pelo livro de eventos da própria barbearia', async () => {
    const overview = await loadLoyaltyOverview('shop-1', fakeClient());
    expect(overview.available).toBe(true);
    expect(overview.program).toEqual({ enabled: true, stampsRequired: 10, referralStamps: 1 });
    expect(overview.cards[0]).toMatchObject({ clientName: 'Cliente Exemplo', balance: 2 });
  });

  it('antes da migração fica indisponível, sem sucesso falso', async () => {
    const client = fakeClient({
      from: () => ({
        select: () => ({
          eq: () => {
            const query = Object.assign(
              Promise.resolve({ data: null, error: { message: 'relation does not exist' } }),
              {
                order: () => query,
                range: () => Promise.resolve({
                  data: null, error: { message: 'relation does not exist' }
                })
              }
            );
            return query;
          }
        })
      })
    });
    const overview = await loadLoyaltyOverview('shop-1', client);
    expect(overview.available).toBe(false);
    expect(overview.cards).toEqual([]);
  });

  it('lança selo por função do servidor com idempotência, sem enviar barbearia', async () => {
    const rpc = vi.fn(async () => ({
      data: { balance: 3, stampsRequired: 10 },
      error: null
    }));
    const result = await recordLoyaltyStamps('card-1', 'earn', 'selos-teste-123', fakeClient({ rpc }));
    expect(result.balance).toBe(3);
    expect(rpc).toHaveBeenCalledWith('record_loyalty_stamps', {
      p_card_id: 'card-1',
      p_kind: 'earn',
      p_idempotency_key: 'selos-teste-123'
    });
  });

  it('traduz saldo insuficiente no resgate', async () => {
    const client = fakeClient({
      rpc: vi.fn(async () => ({
        data: null,
        error: { message: 'LOYALTY_INSUFFICIENT_BALANCE' }
      }))
    });
    await expect(
      recordLoyaltyStamps('card-1', 'redeem', 'selos-teste-456', client)
    ).rejects.toThrow('ainda não tem selos suficientes');
  });

  it('lê todas as páginas de eventos sem truncar o saldo', async () => {
    const manyEvents = Array.from({ length: 1200 }, (_, index) => ({
      card_id: 'card-1', stamps: 1,
      created_at: `2026-12-${String(1 + (index % 28)).padStart(2, '0')}T12:00:00Z`
    }));
    const client = fakeClient({
      from: (table: string) => ({
        select: () => ({
          eq: () => {
            const rows = table === 'loyalty_programs'
              ? [{ enabled: true, stamps_required: 10, referral_stamps: 1 }]
              : table === 'loyalty_cards'
                ? [{ id: 'card-1', client_name: 'Cliente Exemplo', client_phone_digits: '81999999999' }]
                : manyEvents;
            const query = Object.assign(
              Promise.resolve({ data: rows, error: null }),
              {
                order: () => query,
                range: (from: number, to: number) => Promise.resolve({
                  data: rows.slice(from, to + 1), error: null
                })
              }
            );
            return query;
          }
        })
      })
    });
    const overview = await loadLoyaltyOverview('shop-1', client);
    expect(overview.cards[0].balance).toBe(1200);
  });

  it('erro ambíguo não afirma que nada gravou', async () => {
    const client = fakeClient({
      rpc: vi.fn(async () => ({ data: null, error: { message: 'network lost' } }))
    });
    await expect(
      recordLoyaltyStamps('card-1', 'earn', 'selos-teste-789', client)
    ).rejects.toThrow('Confira o saldo do cliente antes de tentar de novo');
  });

  it('desfazer antes da migração responde indisponível claro', async () => {
    const client = fakeClient({
      rpc: vi.fn(async () => ({
        data: null,
        error: { message: 'function undo_last_loyalty_stamp does not exist' }
      }))
    });
    await expect(
      undoLastLoyaltyStamp('card-1', 'selos-teste-undo', client)
    ).rejects.toThrow('ainda não foi ativado');
  });

  it('salva a regra pela função do dono', async () => {
    const rpc = vi.fn(async () => ({
      data: { enabled: true, stampsRequired: 8, referralStamps: 2 },
      error: null
    }));
    const saved = await saveLoyaltyProgram(
      { enabled: true, stampsRequired: 8, referralStamps: 2 },
      fakeClient({ rpc })
    );
    expect(saved).toEqual({ enabled: true, stampsRequired: 8, referralStamps: 2 });
    expect(rpc).toHaveBeenCalledWith('update_loyalty_program', {
      p_enabled: true,
      p_stamps_required: 8,
      p_referral_stamps: 2
    });
  });
});

describe('fidelidade por selos: painel', () => {
  it('mostra carregamento sem prometer selo lançado', () => {
    const html = renderToStaticMarkup(
      React.createElement(LoyaltyPanel, {
        barbershopId: 'shop-1',
        barbershopName: 'Barbearia Exemplo',
        active: false,
        canConfigure: true
      })
    );
    expect(html).toContain('Fidelidade por selos');
    expect(html).toContain('Carregando selos');
  });

  it('fora do plano pausa sem apagar selos e aponta a troca', () => {
    const html = renderToStaticMarkup(
      React.createElement(LoyaltyPanel, {
        barbershopId: 'shop-1',
        barbershopName: 'Barbearia Exemplo',
        active: false,
        canConfigure: true,
        featureAllowed: false
      })
    );
    expect(html).toContain('planos Equipe e Rede');
    expect(html).toContain('sem apagar nenhum');
    expect(html).toContain('Troque de plano');
    expect(html).not.toContain('Criar cartão e gerar link');
  });
});
