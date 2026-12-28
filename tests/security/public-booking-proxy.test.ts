import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as createHandler } from '../../api/public-booking/_create';
import { GET as slotsHandler } from '../../api/public-booking/_slots';
import { GET as availabilityHandler } from '../../api/public-booking/_availability';

const validStart = new Date(Date.now() + 2 * 24 * 60 * 60_000);
const validPayload = {
  barbershopId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  barberId: '11111111-1111-4111-8111-111111111111',
  serviceId: '33333333-3333-4333-8333-333333333333',
  clientName: 'Cliente Teste',
  clientPhone: '85999990000',
  startAt: validStart.toISOString(),
  endAt: new Date(validStart.getTime() + 30 * 60_000).toISOString(),
  notes: null,
  turnstileToken: 'valid-token'
};

// Verificação anti-robô sempre aprovada, salvo nos testes que a exercitam:
// o restante do fluxo recebe a resposta simulada do servidor de dados.
const mockUpstream = (response: Response) => {
  vi.mocked(fetch).mockImplementation(async (input) => (
    String(input).includes('siteverify')
      ? new Response(JSON.stringify({ success: true }), { status: 200 })
      : response.clone()
  ));
};
const rpcCalls = () => vi.mocked(fetch).mock.calls.filter(([input]) => String(input).includes('/rest/v1/rpc/'));

describe('public booking Vercel proxy', () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-key';
    process.env.TURNSTILE_SECRET_KEY = 'test-secret';
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;
  });

  it('creation accepts only POST and is never cacheable', async () => {
    const response = await createHandler(new Request('https://example.test/api/public-booking/create'));
    expect(response.status).toBe(405);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('sanitizes engine errors through the real server transport', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ message: 'PUBLIC_AVAILABILITY_TIMEZONE_REQUIRED', details: 'private SQL', hint: 'private hint' }), { status: 400 }));
    const response = await availabilityHandler({ method: 'GET', url: `/api/public-booking/availability?slug=shop-test&service_id=${validPayload.serviceId}&barber_id=${validPayload.barberId}&local_date=2030-01-07` } as Request);
    expect(await response.json()).toEqual({ code: 'PUBLIC_AVAILABILITY_TIMEZONE_REQUIRED' });
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('https://project.supabase.co/rest/v1/rpc/get_public_availability_by_slug');
  });

  it('commercial pause returns its own code without revealing plan details', async () => {
    mockUpstream(new Response(JSON.stringify({ message: 'PUBLIC_APPOINTMENT_COMMERCIAL_UNAVAILABLE', details: 'plan=private-plan; status=paused; trial=private; capability=false', hint: 'private SQL' }), { status: 400 }));
    const response = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(validPayload)
    }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: 'PUBLIC_APPOINTMENT_COMMERCIAL_UNAVAILABLE' });
    expect(rpcCalls()).toHaveLength(1);
  });

  it.each(['COMMERCIAL_ENTITLEMENT_TRIAL_INVALID', 'canceling statement due to lock timeout'])('hides internal creation failure %s without retry', async (message) => {
    mockUpstream(new Response(JSON.stringify({ message, details: 'plan=private-plan; status=paused; trial=private; capability=false', hint: 'private SQL' }), { status: 400 }));
    const response = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(validPayload)
    }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: 'PUBLIC_BOOKING_UNAVAILABLE' });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(rpcCalls()).toHaveLength(1);
  });

  it('slots accepts only GET', async () => {
    const response = await slotsHandler(new Request('https://example.test/api/public-booking/slots', { method: 'POST' }));
    expect(response.status).toBe(405);
  });

  it('rejects invalid content type, JSON, fields and oversized payloads', async () => {
    expect((await createHandler(new Request('https://example.test/api/public-booking/create', { method: 'POST', body: '{}' }))).status).toBe(415);
    expect((await createHandler(new Request('https://example.test/api/public-booking/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }))).status).toBe(400);
    expect((await createHandler(new Request('https://example.test/api/public-booking/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...validPayload, token: 'forbidden' }) }))).status).toBe(400);
    expect((await createHandler(new Request('https://example.test/api/public-booking/create', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '9000' }, body: '{}' }))).status).toBe(413);
  });

  it('calls only the controlled creation RPC and returns a sanitized id', async () => {
    mockUpstream(new Response(JSON.stringify('appointment-id'), { status: 200 }));
    const response = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(validPayload)
    }));

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: 'appointment-id', emailConfirmation: 'skipped' });
    expect(rpcCalls()[0]?.[0]).toBe('https://project.supabase.co/rest/v1/rpc/create_public_appointment');
    expect(rpcCalls()[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('repetição idempotente devolve a mesma reserva sem reenviar a confirmação', async () => {
    process.env.RESEND_API_KEY = 're_test';
    const emailKeys: string[] = [];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('siteverify')) {
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      if (url.includes('/rest/v1/rpc/create_public_appointment')) {
        // Criação e repetição idempotente devolvem o mesmo id.
        return new Response(JSON.stringify('appointment-id'), { status: 200 });
      }
      if (url.includes('api.resend.com')) {
        emailKeys.push((init?.headers as Record<string, string>)['idempotency-key']);
        return new Response(JSON.stringify({ id: 'email-1' }), { status: 200 });
      }
      const row = url.includes('/barbershops')
        ? { name: 'Barbearia', address: null, whatsapp: null, operational_timezone: 'America/Recife' }
        : url.includes('/barbers') ? { name: 'Gabriel' } : { name: 'Corte' };
      return new Response(JSON.stringify([row]), { status: 200 });
    });
    const payload = {
      ...validPayload,
      clientEmail: 'cliente@exemplo.com',
      idempotencyKey: '123e4567-e89b-42d3-a456-426614174000'
    };
    const send = () => createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
    }));
    try {
      const first = await send();
      const replay = await send();
      expect(first.status).toBe(201);
      expect(replay.status).toBe(201);
      expect(await first.json()).toEqual({ id: 'appointment-id', emailConfirmation: 'sent' });
      expect(await replay.json()).toEqual({ id: 'appointment-id', emailConfirmation: 'sent' });
    } finally {
      delete process.env.RESEND_API_KEY;
    }
    // Mesma chave nos dois envios: o Resend deduplica e só um e-mail sai.
    expect(emailKeys).toEqual([
      'public-booking-confirmation/appointment-id',
      'public-booking-confirmation/appointment-id'
    ]);
  });

  it('fails closed without credentials and sanitizes unexpected failures', async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const missing = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(validPayload)
    }));
    expect(missing.status).toBe(503);
    expect(await missing.json()).toEqual({ code: 'PUBLIC_BOOKING_UNAVAILABLE' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('preserves public conflict and rate-limit codes without leaking upstream details', async () => {
    mockUpstream(new Response(JSON.stringify({ message: 'PUBLIC_APPOINTMENT_SLOT_CONFLICT', details: 'private sql' }), { status: 400 }));
    const conflict = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(validPayload)
    }));
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ code: 'PUBLIC_APPOINTMENT_SLOT_CONFLICT' });

    mockUpstream(new Response(JSON.stringify({ message: 'PUBLIC_APPOINTMENT_RATE_LIMITED' }), { status: 400 }));
    const limited = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(validPayload)
    }));
    expect(limited.status).toBe(429);
  });

  it('resolves slots by slug and returns the minimal cacheable projection', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify([{
      barber_id: validPayload.barberId,
      barber_name: 'Barbeiro',
      start_at: validPayload.startAt,
      end_at: validPayload.endAt,
      status: 'scheduled',
      barbershop_id: 'tenant-interno',
      client_name: 'Não deve vazar'
    }]), { status: 200 }));
    const response = await slotsHandler({
      method: 'GET',
      url: '/api/public-booking/slots?slug=barbearia-alpha'
    } as Request);
    const body = await response.json() as { slots: Array<Record<string, unknown>> };

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, s-maxage=15, stale-while-revalidate=30');
    expect(body.slots[0]).toEqual({
      barber_id: validPayload.barberId,
      start_at: validPayload.startAt,
      end_at: validPayload.endAt
    });
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe('https://project.supabase.co/rest/v1/rpc/get_public_appointment_slots_by_slug?order=start_at.asc%2Cbarber_id.asc%2Cend_at.asc%2Cstatus.asc&limit=1000&offset=0');
  });

  it('does not cache invalid slug or upstream errors', async () => {
    const invalid = await slotsHandler(new Request('https://example.test/api/public-booking/slots?slug=../tenant'));
    expect(invalid.status).toBe(400);
    expect(invalid.headers.get('cache-control')).toBe('no-store');

    vi.mocked(fetch).mockRejectedValue(new Error('upstream with private details'));
    const failed = await slotsHandler(new Request('https://example.test/api/public-booking/slots?slug=barbearia-alpha'));
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ code: 'PUBLIC_BOOKING_UNAVAILABLE' });
  });

  it('rejects a filled honeypot without calling the RPC', async () => {
    const response = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...validPayload, website: 'https://spam.example', formStartedAt: Date.now() - 60_000 })
    }));
    expect(response.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects submissions faster than a human could fill the form', async () => {
    const response = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...validPayload, website: '', formStartedAt: Date.now() - 500 })
    }));
    expect(response.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects future or stale form timestamps', async () => {
    for (const formStartedAt of [Date.now() + 60_000, Date.now() - 3 * 60 * 60 * 1000]) {
      const response = await createHandler(new Request('https://example.test/api/public-booking/create', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...validPayload, website: '', formStartedAt })
      }));
      expect(response.status).toBe(400);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects invalid Brazilian phones', async () => {
    for (const clientPhone of ['123', 'abcdefghij', '10999990000', '81899990000', '999990000']) {
      const response = await createHandler(new Request('https://example.test/api/public-booking/create', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...validPayload, clientPhone })
      }));
      expect(response.status).toBe(400);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('accepts formatted Brazilian phones and normalizes before the RPC', async () => {
    mockUpstream(new Response(JSON.stringify('appointment-id'), { status: 200 }));
    const response = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...validPayload, clientPhone: '+55 (81) 99999-0000', website: '', formStartedAt: Date.now() - 60_000 })
    }));
    expect(response.status).toBe(201);
    const rpcBody = JSON.parse(String(rpcCalls()[0]?.[1]?.body));
    expect(rpcBody.p_client_phone).toBe('81999990000');
  });

  it('without Turnstile secret refuses creation with a clear unavailable error', async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    const response = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(validPayload)
    }));
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json() as { code: string; message: string };
    expect(body.code).toBe('PUBLIC_BOOKING_TURNSTILE_UNCONFIGURED');
    expect(body.message).toContain('temporariamente indisponível');
    expect(body.message).toContain('WhatsApp');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not cache malformed slot rows from the RPC', async () => {
    for (const data of [
      { slots: [] },
      [{ barber_id: 42, barber_name: 'Barbeiro', start_at: validPayload.startAt, end_at: validPayload.endAt, status: 'scheduled' }],
      [{ barber_id: null, barber_name: 'Barbeiro', start_at: 'não-é-data', end_at: validPayload.endAt, status: 'scheduled' }],
      [{ barber_id: null, barber_name: 'Barbeiro', start_at: validPayload.endAt, end_at: validPayload.startAt, status: 'scheduled' }]
    ]) {
      vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify(data), { status: 200 }));
      const response = await slotsHandler({
        method: 'GET',
        url: '/api/public-booking/slots?slug=barbearia-alpha'
      } as Request);
      expect(response.status).toBe(503);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({ code: 'PUBLIC_BOOKING_UNAVAILABLE' });
    }
  });

  it('with Turnstile secret accepts a valid token and then calls the RPC', async () => {
    process.env.TURNSTILE_SECRET_KEY = 'test-secret';
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify('appointment-id'), { status: 200 }));
    const response = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...validPayload, turnstileToken: 'valid-token' })
    }));
    expect(response.status).toBe(201);
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    const verifyBody = String(vi.mocked(fetch).mock.calls[0]?.[1]?.body);
    expect(verifyBody).toContain('response=valid-token');
    expect(vi.mocked(fetch).mock.calls[1]?.[0]).toBe('https://project.supabase.co/rest/v1/rpc/create_public_appointment');
  });

  it('with Turnstile secret rejects missing or invalid token without calling the RPC', async () => {
    process.env.TURNSTILE_SECRET_KEY = 'test-secret';
    const missing = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...validPayload, turnstileToken: null })
    }));
    expect(missing.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();

    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ success: false }), { status: 200 }));
    const invalid = await createHandler(new Request('https://example.test/api/public-booking/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...validPayload, turnstileToken: 'bad-token' })
    }));
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ code: 'PUBLIC_APPOINTMENT_INVALID_INPUT' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
