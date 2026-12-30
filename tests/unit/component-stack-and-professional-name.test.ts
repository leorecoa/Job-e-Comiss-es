import { beforeEach, describe, expect, it, vi } from 'vitest';

const sentry = vi.hoisted(() => {
  const scope = { setTag: vi.fn(), setExtra: vi.fn() };
  return {
    init: vi.fn(),
    captureException: vi.fn(),
    scope,
    withScope: vi.fn((callback: (currentScope: typeof scope) => void) => callback(scope))
  };
});

vi.mock('@sentry/react', () => sentry);
vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: false,
  isProductionWithoutSupabase: false,
  shouldUseLocalFallback: true,
  assertOperationalSupabase: vi.fn(),
  supabase: null
}));

import {
  extractComponentStackNames,
  initializeObservability,
  reportUnexpectedError,
  resetObservabilityForTests,
  sanitizeSentryEvent
} from '../../utils/observability';
import { normalizeProfessionalName } from '../../utils/professionalName';
import {
  mapAppointmentFromDb,
  mapBarberAppointmentFromDb,
  type DatabaseAppointmentRow,
  type DatabaseInternalAppointmentRow
} from '../../services/appointmentRepository';

const makeRow = (overrides: Partial<DatabaseAppointmentRow> = {}): DatabaseAppointmentRow => ({
  id: 'appointment-1',
  barbershop_id: 'shop-1',
  client_name: 'Cliente',
  client_phone: '11999990000',
  barber_id: 'barber-1',
  barber_name: 'Carlos',
  service_id: 'service-1',
  service_type: 'Corte',
  service_value: 50,
  start_at: '2026-12-26T12:00:00.000Z',
  end_at: '2026-12-26T12:30:00.000Z',
  status: 'scheduled',
  notes: null,
  financial_record_id: null,
  commission_rate: null,
  created_at: '2026-12-26T11:00:00.000Z',
  updated_at: '2026-12-26T11:00:00.000Z',
  ...overrides
});

describe('pilha de componentes no monitoramento', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetObservabilityForTests();
  });

  it('extrai somente nomes de componentes validados, sem props, caminhos ou dados', () => {
    const names = extractComponentStackNames([
      '',
      '    at DashboardPanel (https://example.test/assets/index.js:1:2)',
      '    at div',
      '    at Owner.Agenda (client_name=Maria)',
      '    at <script>alert(1)</script>',
      '    linha solta maria@example.com',
      '    in MonthlyClosing (at App.tsx:10)'
    ].join('\n'));

    expect(names).toEqual(['DashboardPanel', 'div', 'Owner.Agenda', 'MonthlyClosing']);
    expect(extractComponentStackNames(null)).toEqual([]);
    expect(extractComponentStackNames(undefined)).toEqual([]);
    expect(extractComponentStackNames('')).toEqual([]);
  });

  it('aplica teto de quantidade e de tamanho por nome', () => {
    const stack = Array.from({ length: 30 }, (_, index) => `    at Component${index}`).join('\n');
    expect(extractComponentStackNames(stack)).toHaveLength(20);
    expect(extractComponentStackNames(`    at ${'A'.repeat(65)}`)).toEqual([]);
  });

  it('sanitização revalida o extra e define a tag do primeiro componente', () => {
    const event = sanitizeSentryEvent({
      type: undefined,
      environment: 'production',
      tags: { operation: 'react:error-boundary', route: '/' },
      extra: {
        correlation_id: 'random-correlation',
        component_stack: ['DashboardPanel', 'Maria maria@example.com', 'A'.repeat(65), 42, 'Agenda'],
        payload: { client_name: 'Maria' }
      },
      exception: { values: [{ type: 'TypeError', value: 'Cannot read properties of null' }] }
    });

    expect(event.tags?.component).toBe('DashboardPanel');
    expect(event.extra).toEqual({
      correlation_id: 'random-correlation',
      component_stack: ['DashboardPanel', 'Agenda']
    });
  });

  it('tag ignora nome minificado de produção e usa o nome estável da tela', () => {
    // Pilha real de produção: o componente que falhou chega com o nome
    // trocado pela minificação ("wI") e a tela, com o nome de exibição
    // estável logo acima. A tag precisa nomear a tela, não o código minificado.
    const event = sanitizeSentryEvent({
      type: undefined,
      environment: 'production',
      tags: { operation: 'react:error-boundary', route: '/' },
      extra: {
        correlation_id: 'random-correlation',
        component_stack: ['wI', 'LoyaltyPanel', 'Suspense', 'OwnerManagementSection']
      },
      exception: { values: [{ type: 'TypeError', value: 'Cannot read properties of null' }] }
    });

    expect(event.tags?.component).toBe('LoyaltyPanel');
    expect(event.extra?.component_stack).toEqual(
      ['wI', 'LoyaltyPanel', 'Suspense', 'OwnerManagementSection']
    );
  });

  it('sanitização descarta tag de componente fora do padrão de identificador', () => {
    const event = sanitizeSentryEvent({
      type: undefined,
      environment: 'production',
      tags: { operation: 'react:error-boundary', component: 'Maria Silva' },
      exception: { values: [{ type: 'Error', value: 'unexpected' }] }
    });

    expect(event.tags?.component).toBeUndefined();
    expect(event.extra?.component_stack).toBeUndefined();
  });

  it('reporte registra tag e extra validados somente quando há nomes', () => {
    initializeObservability({ dsn: 'https://public@example.invalid/1' });

    reportUnexpectedError('react:error-boundary', new TypeError('Cannot read properties of null'), {
      componentNames: ['DashboardPanel', 'nome com espaco', 'Agenda']
    });
    expect(sentry.scope.setTag).toHaveBeenCalledWith('component', 'DashboardPanel');
    expect(sentry.scope.setExtra).toHaveBeenCalledWith('component_stack', ['DashboardPanel', 'Agenda']);

    vi.clearAllMocks();
    reportUnexpectedError('dashboard:load', new Error('unexpected'));
    expect(sentry.scope.setTag).not.toHaveBeenCalledWith('component', expect.anything());
    expect(sentry.scope.setExtra).not.toHaveBeenCalledWith('component_stack', expect.anything());
  });
});

describe('nome do profissional normalizado', () => {
  it('nome nulo, vazio ou não textual vira o rótulo seguro', () => {
    expect(normalizeProfessionalName(null)).toBe('Profissional');
    expect(normalizeProfessionalName(undefined)).toBe('Profissional');
    expect(normalizeProfessionalName('')).toBe('Profissional');
    expect(normalizeProfessionalName('   ')).toBe('Profissional');
    expect(normalizeProfessionalName(42)).toBe('Profissional');
    expect(normalizeProfessionalName(' Carlos ')).toBe('Carlos');
  });

  it('mapeamentos de agendamento não propagam nome nulo', () => {
    expect(mapAppointmentFromDb(makeRow({ barber_name: null })).barberName).toBe('Profissional');
    expect(mapAppointmentFromDb(makeRow({ barber_name: '  ' })).barberName).toBe('Profissional');
    expect(mapAppointmentFromDb(makeRow()).barberName).toBe('Carlos');

    const barberRow = { ...makeRow({ barber_name: null }), viewer_role: 'barber' } as DatabaseInternalAppointmentRow;
    expect(mapBarberAppointmentFromDb(barberRow).barberName).toBe('Profissional');
  });
});
