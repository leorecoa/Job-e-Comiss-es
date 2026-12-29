import { describe, expect, it, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  getLoyaltyTokenFromPath,
  isLoyaltyToken,
  loyaltyProgress
} from '../../utils/loyaltyStamps';
import { POST } from '../../api/public-booking/_loyalty';

const validToken = 'a'.repeat(43);

describe('cartão de selos: regra de progresso', () => {
  it('calcula quanto falta para o grátis', () => {
    expect(loyaltyProgress(4, 10)).toMatchObject({
      balance: 4, missing: 6, canRedeem: false, filledInCycle: 4
    });
    expect(loyaltyProgress(9, 10).missing).toBe(1);
  });

  it('libera resgate ao atingir a regra e mantém saldo excedente', () => {
    expect(loyaltyProgress(10, 10)).toMatchObject({ missing: 0, canRedeem: true });
    expect(loyaltyProgress(13, 10).balance).toBe(13);
  });

  it('limita regra e saldo a valores seguros', () => {
    expect(loyaltyProgress(-3, 1)).toMatchObject({ balance: 0, stampsRequired: 2 });
    expect(loyaltyProgress(3, 999).stampsRequired).toBe(50);
  });
});

describe('cartão de selos: token do link público', () => {
  it('aceita só token aleatório longo no caminho /selos', () => {
    expect(isLoyaltyToken(validToken)).toBe(true);
    expect(isLoyaltyToken('curto')).toBe(false);
    expect(getLoyaltyTokenFromPath(`/selos/${validToken}`)).toBe(validToken);
    expect(getLoyaltyTokenFromPath('/selos/123')).toBeNull();
    expect(getLoyaltyTokenFromPath(`/book/${validToken}`)).toBeNull();
  });
});

describe('cartão de selos: leitura pública sem enumeração', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  const request = (token: string) => new Request('http://localhost/api/public-booking/loyalty', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token })
  });

  it('recusa token fora do formato sem consultar o banco', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const response = await POST(request('tentativa'));
    expect(response.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('consulta só pelo resumo do token e devolve o cartão mínimo', async () => {
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key-test';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      barbershopName: 'Barbearia Exemplo',
      clientFirstName: 'Cliente',
      balance: 4,
      stampsRequired: 10,
      history: []
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const response = await POST(request(validToken));
    expect(response.status).toBe(200);
    const body = await response.json() as { card: { balance: number } };
    expect(body.card.balance).toBe(4);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(String(init.body)) as { p_public_token_hash: string };
    expect(sent.p_public_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(sent.p_public_token_hash).not.toContain(validToken);
  });

  it('antes da migração responde indisponível, sem sucesso falso', async () => {
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key-test';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }),
      { status: 404, headers: { 'content-type': 'application/json' } }
    )));
    const response = await POST(request(validToken));
    expect(response.status).toBe(503);
  });
});

describe('cartão de selos: contrato da migração 069', () => {
  const sql = readFileSync(
    'supabase/migrations/20260809006900_fidelidade_selos.sql',
    'utf8'
  );

  it('programa nasce desligado e nenhum registro existente é apagado', () => {
    expect(sql).toContain('enabled boolean not null default false');
    expect(sql.toLowerCase()).not.toContain('delete from');
    expect(sql.toLowerCase()).not.toContain('drop table');
  });

  it('visitante não lê as tabelas e leitura pública é só do servidor', () => {
    expect(sql).toContain('revoke all on public.loyalty_cards from anon');
    expect(sql).toContain(
      'revoke all on function public.get_loyalty_card_by_token_hash(text) from public, anon, authenticated'
    );
    expect(sql).toContain(
      'grant execute on function public.get_loyalty_card_by_token_hash(text) to service_role'
    );
  });

  it('lançamento é idempotente e resgate exige saldo no servidor', () => {
    expect(sql).toContain('unique (barbershop_id, idempotency_key)');
    expect(sql).toContain('LOYALTY_INSUFFICIENT_BALANCE');
    expect(sql).toContain('barbershop_id = private.current_user_barbershop_id()');
  });
});
