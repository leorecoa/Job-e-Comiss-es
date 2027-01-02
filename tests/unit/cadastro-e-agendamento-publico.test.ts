import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as barbersGET } from '../../api/public-booking/_barbers';
import { getProfileAccessError, mapAuthSession } from '../../services/authRepository';
import { getPublicBookingSlugFromPath } from '../../utils/appBootstrap';
import {
  EMAIL_NOT_CONFIRMED_MESSAGE, getAuthErrorMessage, isEmailNotConfirmedError
} from '../../utils/authErrorMessages';
import { stripAuthParamsFromUrl } from '../../utils/authUrlCleanup';
import {
  getBarbershopTextLimitError, isValidBarbershopSlug, needsBarbershopSlugCorrection,
  normalizeBarbershopSlug
} from '../../utils/barbershopOnboardingValidation';
import {
  getPublicCatalogState, publishPublicCatalogStatus, registerPublicCatalogRetry,
  retryPublicCatalog
} from '../../utils/publicCatalogStatus';
import { getPublicBookingSubmissionErrorMessage } from '../../utils/publicBookingFlow';
import { PUBLIC_BOOKING_COMMERCIAL_MESSAGE } from '../../utils/scheduling';

describe('endereço do link da barbearia', () => {
  it('aceita só 3 a 80 caracteres no formato do link público', () => {
    expect(isValidBarbershopSlug('ab')).toBe(false);
    expect(isValidBarbershopSlug('abc')).toBe(true);
    expect(isValidBarbershopSlug('a'.repeat(80))).toBe(true);
    expect(isValidBarbershopSlug('a'.repeat(81))).toBe(false);
    expect(isValidBarbershopSlug('Barbearia do Zé')).toBe(false);
    expect(normalizeBarbershopSlug('Barbearia do Zé')).toBe('barbearia-do-ze');
    expect(isValidBarbershopSlug('admin')).toBe(false);
    expect(isValidBarbershopSlug('book')).toBe(false);
  });

  it('marca endereço antigo fora da faixa para correção', () => {
    expect(needsBarbershopSlugCorrection('ab')).toBe(true);
    expect(needsBarbershopSlugCorrection('a'.repeat(81))).toBe(true);
    expect(needsBarbershopSlugCorrection('barbearia-do-ze')).toBe(false);
    expect(needsBarbershopSlugCorrection(null)).toBe(false);
  });

  it('limita nome, endereço e descrição com mensagem própria', () => {
    expect(getBarbershopTextLimitError({ name: 'a'.repeat(121) })).toContain('120');
    expect(getBarbershopTextLimitError({ name: 'Ok', address: 'a'.repeat(301) })).toContain('300');
    expect(getBarbershopTextLimitError({ name: 'Ok', description: 'a'.repeat(1001) })).toContain('1000');
    expect(getBarbershopTextLimitError({ name: 'Ok', address: 'Rua A', description: 'Cortes' })).toBeNull();
  });

  it('decodifica o endereço do link e mantém escape quebrado para o estado inválido', () => {
    expect(getPublicBookingSlugFromPath('/book/barbearia%2Ddo%2Dze')).toBe('barbearia-do-ze');
    expect(getPublicBookingSlugFromPath('/book/Barbearia-Do-Ze')).toBe('barbearia-do-ze');
    expect(getPublicBookingSlugFromPath('/book/%E0%A4%A')).toBe('%e0%a4%a');
    expect(getPublicBookingSlugFromPath('/book')).toBeUndefined();
  });
});

describe('erros de acesso em português', () => {
  it('traduz e-mail não confirmado, limite, senha e rede', () => {
    const unconfirmed = { code: 'email_not_confirmed', message: 'Email not confirmed' };
    expect(isEmailNotConfirmedError(unconfirmed)).toBe(true);
    expect(getAuthErrorMessage(unconfirmed, 'x')).toBe(EMAIL_NOT_CONFIRMED_MESSAGE);
    expect(getAuthErrorMessage({ status: 429, message: 'rate limit' }, 'x')).toContain('Muitas tentativas');
    expect(getAuthErrorMessage({ message: 'Invalid login credentials' }, 'x')).toContain('incorretos');
    expect(getAuthErrorMessage({ code: 'weak_password' }, 'x')).toContain('fraca');
    expect(getAuthErrorMessage({ message: 'User already registered' }, 'x')).toContain('Já existe uma conta');
    expect(getAuthErrorMessage(new Error('Failed to fetch'), 'x')).toContain('Verifique sua internet');
    expect(getAuthErrorMessage(new Error('outro'), 'mensagem reserva')).toBe('mensagem reserva');
  });

  it('conta desativada e papel desconhecido não entram nem viram dono', () => {
    const base = { id: 'u1', display_name: 'Leo', barbershop_id: 'shop-1', barber_id: null };
    expect(getProfileAccessError({ ...base, role: 'owner', active: false })).toContain('desativada');
    expect(getProfileAccessError({ ...base, role: 'client', active: true })).toContain('tipo da sua conta');
    expect(getProfileAccessError(null)).toContain('Entre novamente');
    expect(getProfileAccessError({ ...base, role: 'owner', active: true })).toBeNull();
    const session = { user: { id: 'u1', email: 'leo@example.com', user_metadata: { role: 'owner' } } } as never;
    expect(mapAuthSession(session, { ...base, role: 'client', active: true })).toBeNull();
    expect(mapAuthSession(session, { ...base, role: 'owner', active: false })).toBeNull();
    expect(mapAuthSession(session, null)).toBeNull();
  });

  it('limpa tokens e erros da URL preservando o resto', () => {
    expect(stripAuthParamsFromUrl('https://www.jobecomissoes.com.br/#access_token=abc&refresh_token=def&type=signup'))
      .toBe('https://www.jobecomissoes.com.br/');
    expect(stripAuthParamsFromUrl('https://www.jobecomissoes.com.br/entrar?error=access_denied&error_code=otp_expired&origem=landing'))
      .toBe('https://www.jobecomissoes.com.br/entrar?origem=landing');
    expect(stripAuthParamsFromUrl('https://www.jobecomissoes.com.br/#planos'))
      .toBe('https://www.jobecomissoes.com.br/#planos');
  });
});

describe('catálogo público e bloqueio comercial', () => {
  it('estado de erro do catálogo é próprio e tentar de novo chama o recarregamento', () => {
    const retry = vi.fn();
    registerPublicCatalogRetry(retry);
    publishPublicCatalogStatus('error', 'barbearia-do-ze');
    expect(getPublicCatalogState()).toEqual({ status: 'error', slug: 'barbearia-do-ze' });
    retryPublicCatalog();
    expect(retry).toHaveBeenCalledTimes(1);
    publishPublicCatalogStatus('ready', 'barbearia-do-ze');
    registerPublicCatalogRetry(null);
  });

  it('loja pausada direciona ao WhatsApp sem revelar o motivo', () => {
    expect(getPublicBookingSubmissionErrorMessage(new Error(PUBLIC_BOOKING_COMMERCIAL_MESSAGE)))
      .toBe(PUBLIC_BOOKING_COMMERCIAL_MESSAGE);
    expect(PUBLIC_BOOKING_COMMERCIAL_MESSAGE).toContain('WhatsApp');
    expect(PUBLIC_BOOKING_COMMERCIAL_MESSAGE.toLowerCase()).not.toContain('assinatura');
    expect(PUBLIC_BOOKING_COMMERCIAL_MESSAGE.toLowerCase()).not.toContain('plano');
  });
});

describe('barbeiros públicos pela rota do servidor', () => {
  const fetchMock = vi.fn();
  const request = (slug = 'shop-test') => ({
    method: 'GET', url: `/api/public-booking/barbers?slug=${encodeURIComponent(slug)}`
  } as Request);

  beforeEach(() => {
    vi.stubEnv('SUPABASE_URL', 'https://supabase.example.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-server-only');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('resolve a barbearia pelo endereço e lista só os barbeiros ativos dela', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 'tenant-a', slug: 'shop-test', active: true }])))
      .mockResolvedValueOnce(new Response(JSON.stringify([
        { id: 'b1', name: 'Leo', barbershop_id: 'tenant-a', active: true, photo_path: null }
      ])));
    const response = await barbersGET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      barbers: [{ id: 'b1', name: 'Leo', barbershop_id: 'tenant-a', active: true, photo_path: null }]
    });
    const barbersUrl = new URL(fetchMock.mock.calls[1][0]);
    expect(barbersUrl.pathname).toBe('/rest/v1/barbers');
    expect(barbersUrl.searchParams.get('barbershop_id')).toBe('eq.tenant-a');
    expect(barbersUrl.searchParams.get('active')).toBe('eq.true');
  });

  it('recusa endereço inválido e barbeiro de outra barbearia', async () => {
    expect((await barbersGET(request('ab'))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 'tenant-a', slug: 'shop-test', active: true }])))
      .mockResolvedValueOnce(new Response(JSON.stringify([
        { id: 'b2', name: 'Outro', barbershop_id: 'tenant-b', active: true, photo_path: null }
      ])));
    expect((await barbersGET(request())).status).toBe(503);
  });
});
