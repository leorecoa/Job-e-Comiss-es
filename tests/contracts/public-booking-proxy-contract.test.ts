import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('public booking proxy contract', () => {
  const repository = `${read('services/appointmentRepository.ts')}\n${read('services/publicAppointmentRead.ts')}`;
  const createEndpoint = read('api/public-booking/_create.ts');
  const slotsEndpoint = read('api/public-booking/_slots.ts');
  const availabilityEndpoint = read('api/public-booking/_availability.ts');
  const catalogEndpoint = read('api/public-booking/_catalog.ts');
  const serviceRepository = read('services/serviceRepository.ts');
  const shared = read('api/public-booking/_shared.ts');
  const rollout = read('docs/public-booking-vercel-proxy.md');

  it('uses distinct same-origin endpoints without direct browser RPC fallback', () => {
    expect(repository).toContain("'/api/public-booking/create'");
    expect(repository).toContain('`/api/public-booking/slots?slug=');
    expect(repository).toContain('`/api/public-booking/availability?');
    expect(repository).not.toMatch(/supabase\.rpc\(['"]get_public_availability_by_slug/);
    expect(serviceRepository).toContain('`/api/public-booking/catalog?slug=');
    expect(repository).not.toMatch(/supabase\.rpc\(['"](?:create_public_appointment|get_public_appointment_slots)/);
    expect(serviceRepository).not.toMatch(/supabase\.rpc\(['"]get_public_services_by_slug/);
  });

  it('does not interpret client IP headers or implement an in-memory counter', () => {
    const serverSource = `${createEndpoint}\n${slotsEndpoint}\n${catalogEndpoint}\n${availabilityEndpoint}\n${shared}`;
    expect(serverSource).not.toMatch(/x-forwarded-for|cf-connecting-ip|x-real-ip/i);
    expect(serverSource).not.toMatch(/rateLimitMap|new Map|clientIp/i);
  });

  it('keeps secrets server-only and out of the Vite-prefixed environment', () => {
    expect(shared).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(shared).toContain('SUPABASE_URL');
    expect(shared).not.toContain('VITE_SUPABASE_SERVICE_ROLE_KEY');
  });

  it('documents exactly one Hobby WAF rule for the creation path', () => {
    expect(rollout).toContain('public-booking-create-rate-limit');
    expect(rollout).toContain('`/api/public-booking/create`');
    expect(rollout).toContain('5 requisicoes por 10 minutos');
    expect(rollout).toContain('uma unica regra');
    expect(rollout).not.toMatch(/regra WAF[^\n]*slots/i);
  });

  it('keeps the API paths distinct and explicit', () => {
    const vercelConfig = JSON.parse(read('vercel.json')) as { rewrites?: Array<{ source: string; destination: string }> };
    expect(existsSync(resolve(process.cwd(), 'api/public-booking/_create.ts'))).toBe(true);
    expect(existsSync(resolve(process.cwd(), 'api/public-booking/_slots.ts'))).toBe(true);
    expect(existsSync(resolve(process.cwd(), 'api/public-booking/_catalog.ts'))).toBe(true);
    expect(vercelConfig.rewrites).toEqual([
      { source: '/book/:slug', destination: '/api/public-booking/share?slug=:slug' },
      { source: '/selos/:token', destination: '/api/public-booking/share?token=:token' },
      { source: '/((?!api/|.well-known/).*)', destination: '/index.html' }
    ]);
    // A reescrita mantém o caminho original (/book/:slug) na requisição:
    // o despachante precisa reconhecer esse caminho como a rota da prévia.
    const dispatcher = read('api/public-booking/[...path].ts');
    expect(dispatcher).toContain("segments[0] === 'book' || segments[0] === 'selos'");
    expect(createEndpoint).toContain("request.method !== 'POST'");
    expect(slotsEndpoint).toContain("request.method !== 'GET'");
    expect(catalogEndpoint).toContain("request.method !== 'GET'");
  });
});
