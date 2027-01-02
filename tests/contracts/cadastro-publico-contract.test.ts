import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/**
 * Contrato da correção de cadastro e agendamento público: o código lê
 * barbeiros pela rota do servidor antes de a migração revogar a
 * leitura direta do visitante, e nenhum texto visível dessas telas
 * volta a usar jargão interno.
 */
describe('cadastro e agendamento público', () => {
  it('página pública lê barbeiros pela rota do servidor, não da tabela', () => {
    const appointments = read('hooks/useAppointments.ts');
    expect(appointments).toContain('listPublicBarbers(publicBookingSlug!');
    const dispatch = read('api/public-booking/[...path].ts');
    expect(dispatch).toContain('barbers: { GET: barbersGET }');
  });

  it('migração revoga a enumeração do visitante e mantém a criação no servidor', () => {
    const migration = read('supabase/migrations/20260809006700_cadastro_e_agendamento_publico.sql');
    expect(migration).toContain('drop policy if exists barbershops_public_read_active');
    expect(migration).toContain('drop policy if exists barbers_public_read_active');
    expect(migration).toContain('revoke select on table public.barbers from anon');
    expect(migration).toContain('pg_catalog.length(v_slug) not between 3 and 80');
    expect(migration).toContain('PUBLIC_APPOINTMENT_IDEMPOTENCY_CONFLICT');
    expect(migration).toContain('grant execute on function public.correct_barbershop_slug(text) to authenticated');
    expect(migration).not.toContain('grant select');
  });

  it('criação pública degrada antes da migração da idempotência', () => {
    const create = read('api/public-booking/_create.ts');
    expect(create).toContain('p_idempotency_key');
    expect(create).toContain('result.missingFunction');
    expect(create).toContain('PUBLIC_BOOKING_TURNSTILE_UNCONFIGURED');
  });

  it('endereço público editável mantém apelido e carteira estável', () => {
    const migration = read('supabase/migrations/20260809008000_endereco_publico_editavel.sql');
    const component = read('components/BarbershopSlugCorrection.tsx');
    const share = read('api/public-booking/_share.ts');
    expect(migration).toContain('create table public.barbershop_slug_aliases');
    expect(migration).toContain('add column wallet_slug');
    expect(migration).toContain('BARBERSHOP_SLUG_RESERVED');
    expect(migration).toContain('grant select on table public.barbershop_slug_aliases to service_role');
    expect(component).toContain('O endereço anterior continua abrindo');
    expect(component).not.toContain('somente leitura');
    expect(share).toContain('status: 308');
  });

  it('textos visíveis de cadastro e público sem jargão interno', () => {
    const visibleSources = [
      'components/AuthScreen.tsx',
      'components/OwnerBarbershopOnboarding.tsx',
      'components/OwnerSetupChecklist.tsx',
      'components/BarbershopBrandingSettings.tsx',
      'services/authRepository.ts',
      'services/barbershopRepository.ts',
      'hooks/useAuthSession.ts'
    ].map(read).join('\n');
    expect(visibleSources).not.toContain('Está conta');
    expect(visibleSources).not.toContain('Sessão invalida');
    expect(visibleSources).not.toContain('Este slug já está em uso');
    expect(visibleSources).not.toContain('Slug somente leitura');
    expect(visibleSources).not.toContain('cadastro do tenant');
    expect(visibleSources).not.toContain('Supabase Auth não está configurado');
    expect(visibleSources).not.toContain('conectar ao Supabase');
  });
});
