import { afterEach, describe, expect, it, vi } from 'vitest';

import { callBookingRpcPaged } from '../../api/public-booking/_shared';

const slot = (index: number) => ({
  barber_id: 'barber-1',
  barber_name: 'Barbeiro',
  start_at: new Date(Date.UTC(2027, 0, 1) + index * 3_600_000).toISOString(),
  end_at: new Date(Date.UTC(2027, 0, 1) + index * 3_600_000 + 1_800_000).toISOString(),
  status: 'scheduled'
});

describe('leitura pública completa em lotes', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('junta mais de 1000 horários ocupados pedindo lotes com ordenação estável', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://supabase.example.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'chave-de-teste');
    const rows = Array.from({ length: 2300 }, (_, index) => slot(index));
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      const params = new URL(url).searchParams;
      const offset = Number(params.get('offset'));
      const limit = Number(params.get('limit'));
      return {
        ok: true,
        json: async () => rows.slice(offset, offset + limit)
      };
    }));

    const result = await callBookingRpcPaged(
      'get_public_appointment_slots_by_slug',
      { p_slug: 'barbearia-teste' },
      'start_at.asc,barber_id.asc,end_at.asc,status.asc'
    );

    expect(result.errorCode).toBeUndefined();
    expect(result.data).toHaveLength(2300);
    expect(urls).toHaveLength(3);
    for (const url of urls) {
      const params = new URL(url).searchParams;
      expect(params.get('order')).toBe('start_at.asc,barber_id.asc,end_at.asc,status.asc');
      expect(params.get('limit')).toBe('1000');
    }
    expect(urls.map((url) => new URL(url).searchParams.get('offset')))
      .toEqual(['0', '1000', '2000']);
  });

  it('erro em lote posterior não devolve lista parcial', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://supabase.example.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'chave-de-teste');
    const rows = Array.from({ length: 1000 }, (_, index) => slot(index));
    let call = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      call += 1;
      return call === 1
        ? { ok: true, json: async () => rows }
        : { ok: false, json: async () => ({ message: 'falha' }) };
    }));

    const result = await callBookingRpcPaged(
      'get_public_appointment_slots_by_slug',
      { p_slug: 'barbearia-teste' },
      'start_at.asc,barber_id.asc,end_at.asc,status.asc'
    );

    expect(result.data).toBeNull();
    expect(result.errorCode).toBe('PUBLIC_BOOKING_UNAVAILABLE');
  });
});
