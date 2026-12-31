import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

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

import { AppErrorBoundary } from '../../components/AppErrorBoundary';
import { OperationalError } from '../../utils/operationalError';
import {
  initializeObservability,
  isExpectedOperationalError,
  reportUnexpectedError,
  resetObservabilityForTests,
  beforeSendSentryEvent,
  sanitizeRoutePath,
  sanitizeSentryEvent
} from '../../utils/observability';

describe('privacy-safe production observability', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetObservabilityForTests();
  });

  it('does not initialize without a DSN', () => {
    expect(initializeObservability({ dsn: '' })).toBe(false);
    expect(sentry.init).not.toHaveBeenCalled();
  });

  it('initializes once with privacy-safe options', () => {
    expect(initializeObservability({ dsn: 'https://public@example.invalid/1', environment: 'preview', release: 'commit-sha' })).toBe(true);
    expect(initializeObservability({ dsn: 'https://public@example.invalid/1' })).toBe(false);
    expect(sentry.init).toHaveBeenCalledTimes(1);
    expect(sentry.init).toHaveBeenCalledWith(expect.objectContaining({
      sendDefaultPii: false,
      tracesSampleRate: 0,
      environment: 'preview',
      release: 'commit-sha',
      beforeSend: beforeSendSentryEvent
    }));
  });

  it('removes request data, headers, tokens, PII, user, breadcrumbs and storage-like context', () => {
    const event = sanitizeSentryEvent({
      type: undefined,
      environment: 'preview',
      release: 'preview-commit-sha',
      message: 'Maria maria@example.com 81999999999 notes=segredo',
      request: {
        url: 'https://example.test/book/shop?access_token=secret',
        headers: { Authorization: 'Bearer token', apikey: 'secret' },
        data: { client_name: 'Maria', client_phone: '81999999999' },
        cookies: { session: 'secret' }
      },
      user: { email: 'maria@example.com', id: 'auth-uuid' },
      breadcrumbs: [{ message: 'Telefone 81999999999' }],
      contexts: { localStorage: { token: 'secret' }, sessionStorage: { refresh_token: 'secret' } },
      tags: {
        operation: 'appointment-repository:create',
        route: '/book/:tenant',
        ignored: 'client_name=Maria'
      },
      extra: {
        correlation_id: 'random-correlation',
        payload: { client_name: 'Maria' },
        notes: 'segredo'
      },
      exception: {
        values: [{ type: 'Error', value: 'Maria maria@example.com', stacktrace: { frames: [] } }]
      }
    });

    const serialized = JSON.stringify(event);
    expect(event.request).toBeUndefined();
    expect(event.user).toBeUndefined();
    expect(event.breadcrumbs).toBeUndefined();
    expect(event.contexts).toBeUndefined();
    expect(event.message).toBeUndefined();
    expect(event.tags).toEqual({ operation: 'appointment-repository:create', route: '/book/:tenant', error_kind: 'unclassified' });
    expect(event.extra).toEqual({ correlation_id: 'random-correlation' });
    expect(event.environment).toBe('preview');
    expect(event.release).toBe('preview-commit-sha');
    expect(serialized).not.toMatch(/Maria|maria@example|81999999999|Bearer|apikey|access_token|refresh_token|segredo|payload/);
  });

  it('adds safe metadata to automatic global errors', () => {
    const event = sanitizeSentryEvent({
      type: undefined,
      environment: 'preview',
      release: 'vercel-build-sha',
      exception: {
        values: [{ type: 'Error', value: 'global timer failure', stacktrace: { frames: [] } }]
      }
    });

    expect(event.environment).toBe('preview');
    expect(event.release).toBe('vercel-build-sha');
    expect(event.release).not.toBeNull();
    expect(event.extra?.correlation_id).toMatch(/^[0-9a-f-]{36}$|^error-/);
    expect(event.exception?.values?.[0]?.value).toBe('Unexpected application error');
    expect(event.request).toBeUndefined();
    expect(event.user).toBeUndefined();
  });

  it('drops in-app browser navigation logger noise but keeps real application errors', () => {
    const noise = beforeSendSentryEvent({
      type: undefined,
      environment: 'production',
      exception: {
        values: [{
          type: 'Error',
          value: 'Unexpected application error',
          stacktrace: {
            frames: [
              { filename: 'iabjs://navigation_performance_logger_android', function: 'sendDataToNative' },
              { filename: 'iabjs://navigation_performance_logger_android', function: 'sendJsBlockingTimeMessage' }
            ]
          }
        }]
      }
    });
    expect(noise).toBeNull();

    // Pilha real do alerta de produção: o frame do bundle onde o listener foi
    // registrado fica na base e o erro é lançado pelo script injetado.
    const realStackNoise = beforeSendSentryEvent({
      type: undefined,
      environment: 'production',
      exception: {
        values: [{
          type: 'Error',
          value: 'Unexpected application error',
          stacktrace: {
            frames: [
              { filename: '/assets/bootstrap.js', function: 'n' },
              { filename: 'iabjs://navigation_performance_logger_android', function: 'None' },
              { filename: 'iabjs://navigation_performance_logger_android', function: 'sendJsBlockingTimeMessage' },
              { filename: 'iabjs://navigation_performance_logger_android', function: 'sendDataToNative' }
            ]
          }
        }]
      }
    });
    expect(realStackNoise).toBeNull();

    const real = beforeSendSentryEvent({
      type: undefined,
      environment: 'production',
      exception: {
        values: [{
          type: 'Error',
          value: 'boom',
          stacktrace: {
            frames: [
              { filename: 'iabjs://navigation_performance_logger_android', function: 'sendDataToNative' },
              { filename: 'https://www.jobecomissoes.com.br/assets/index.js', function: 'render' }
            ]
          }
        }]
      }
    });
    expect(real).not.toBeNull();
    expect(real?.exception?.values?.[0]?.value).toBe('Unexpected application error');
  });

  it('drops DOM mutation noise from translation or extensions but keeps other NotFoundError', () => {
    const noise = beforeSendSentryEvent({
      exception: { values: [{ type: 'NotFoundError', value: "Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node." }] },
      tags: { operation: 'react:error-boundary', route: '/entrar' }
    } as never);
    expect(noise).toBeNull();

    const real = beforeSendSentryEvent({
      exception: { values: [{ type: 'NotFoundError', value: 'Record not found' }] },
      tags: { operation: 'react:error-boundary', route: '/entrar' }
    } as never);
    expect(real).not.toBeNull();
  });

  it('tags the first meaningful component instead of a generic wrapper', () => {
    const event = beforeSendSentryEvent({
      exception: { values: [{ type: 'TypeError', value: "Cannot read properties of null (reading 'trim')" }] },
      tags: { operation: 'react:error-boundary', route: '/' },
      extra: { component_stack: ['Lazy', 'div', 'OwnerDashboard'] }
    } as never);
    expect(event?.tags?.component).toBe('OwnerDashboard');
    expect(event?.extra?.component_stack).toEqual(['Lazy', 'div', 'OwnerDashboard']);
  });

  it('uses a safe release fallback only when build SHA is unavailable', () => {
    initializeObservability({ dsn: 'https://public@example.invalid/1', environment: 'preview' });

    expect(sentry.init).toHaveBeenCalledWith(expect.objectContaining({
      release: 'job-e-comissões@unversioned'
    }));
  });

  it('does not report expected public booking outcomes', () => {
    initializeObservability({ dsn: 'https://public@example.invalid/1' });

    for (const code of [
      'PUBLIC_APPOINTMENT_SLOT_CONFLICT',
      'PUBLIC_APPOINTMENT_RATE_LIMITED',
      'PUBLIC_APPOINTMENT_ACTIVE_LIMIT',
      'PUBLIC_APPOINTMENT_INVALID_INPUT',
      'PUBLIC_APPOINTMENT_INACTIVE_SERVICE'
    ]) {
      expect(isExpectedOperationalError({ message: code })).toBe(true);
      expect(reportUnexpectedError('public-booking:submit', { message: code })).toBeUndefined();
    }

    for (const message of [
      'Aguarde um minuto antes de tentar agendar novamente com este WhatsApp.',
      'Este WhatsApp já possui três agendamentos futuros ativos nesta barbearia.',
      'Barbeiro indisponível para agendamento.'
    ]) {
      expect(reportUnexpectedError('public-booking:submit', new Error(message))).toBeUndefined();
    }

    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it('does not report controlled owner onboarding outcomes', () => {
    initializeObservability({ dsn: 'https://public@example.invalid/1' });

    for (const code of [
      'OWNER_ONBOARDING_AUTH_REQUIRED',
      'OWNER_ONBOARDING_PROFILE_NOT_FOUND',
      'OWNER_ONBOARDING_NOT_AUTHORIZED',
      'OWNER_ONBOARDING_ALREADY_CONFIGURED',
      'OWNER_ONBOARDING_SLUG_TAKEN',
      'OWNER_ONBOARDING_INVALID_INPUT'
    ]) {
      expect(isExpectedOperationalError({ message: code })).toBe(true);
      expect(reportUnexpectedError('owner:onboarding', { message: code })).toBeUndefined();
    }

    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it('does not report an expected financial completion error', () => {
    initializeObservability({ dsn: 'https://public@example.invalid/1' });
    const error = new OperationalError('Você não tem permissão para concluir este agendamento.', {
      publicCode: 'FINANCIAL_COMPLETION_FORBIDDEN',
      providerCode: 'P0001',
      httpStatus: 403
    });

    expect(isExpectedOperationalError(error)).toBe(true);
    expect(reportUnexpectedError('dashboard:complete-appointment', error)).toBeUndefined();
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it('does not report expected authentication outcomes', () => {
    initializeObservability({ dsn: 'https://public@example.invalid/1' });

    for (const error of [
      { code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' },
      { code: 'email_not_confirmed', status: 400, message: 'Email not confirmed' },
      { code: 'weak_password', status: 422, message: 'Password should be at least 6 characters' },
      { code: 'over_request_rate_limit', status: 429, message: 'Request rate limit reached' },
      { status: 400, message: 'Invalid login credentials' }
    ]) {
      expect(isExpectedOperationalError(error)).toBe(true);
      expect(reportUnexpectedError('auth:sign-in', error)).toBeUndefined();
    }

    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it('still reports authentication server and network failures', () => {
    initializeObservability({ dsn: 'https://public@example.invalid/1' });

    expect(isExpectedOperationalError({ code: 'invalid_credentials', status: 500 })).toBe(false);
    expect(reportUnexpectedError('auth:sign-in', { code: 'unexpected_failure', status: 500 })).toBeDefined();
    expect(reportUnexpectedError('auth:sign-in', new Error('Failed to fetch'))).toBeDefined();
    expect(sentry.captureException).toHaveBeenCalledTimes(2);
  });

  it('reports only allowlisted metadata for an unexpected provider error', () => {
    initializeObservability({ dsn: 'https://public@example.invalid/1' });
    const error = new OperationalError('Friendly fallback without provider details', {
      providerCode: '23514',
      httpStatus: 500
    });

    const correlationId = reportUnexpectedError('dashboard:complete-appointment', error);

    expect(sentry.scope.setTag).toHaveBeenCalledWith('operation', 'dashboard:complete-appointment');
    expect(sentry.scope.setTag).toHaveBeenCalledWith('provider_code', '23514');
    expect(sentry.scope.setTag).toHaveBeenCalledWith('http_status', '500');
    expect(sentry.scope.setExtra).toHaveBeenCalledWith('correlation_id', correlationId);
    expect(sentry.captureException).toHaveBeenCalledWith(error);
  });

  it('classifies the error cause without sending the original message', () => {
    const event = sanitizeSentryEvent({
      type: undefined,
      environment: 'production',
      exception: {
        values: [{
          type: 'TypeError',
          value: "Failed to fetch dynamically imported module: https://example.test/assets/chunk.js?email=maria@example.com",
          stacktrace: { frames: [{ filename: '/assets/index.js', function: 'load', vars: { token: 'secret' } }] }
        }]
      }
    });

    expect(event.tags?.error_kind).toBe('chunk-load');
    expect(event.exception?.values?.[0]?.type).toBe('TypeError');
    expect(event.exception?.values?.[0]?.value).toBe('Unexpected application error');
    expect(JSON.stringify(event)).not.toMatch(/maria@example|secret|chunk\.js/);
  });

  it('reports unexpected errors with a non-persistent correlation id', () => {
    initializeObservability({ dsn: 'https://public@example.invalid/1' });
    const correlationId = reportUnexpectedError('owner:load-catalog', { message: 'database unavailable', status: 503 });

    expect(correlationId).toMatch(/^[0-9a-f-]{36}$|^error-/);
    expect(sentry.withScope).toHaveBeenCalledTimes(1);
    expect(sentry.captureException).toHaveBeenCalledWith(expect.objectContaining({ message: 'Unexpected operational error' }));
  });

  it('classifies plain provider errors with their technical code', () => {
    initializeObservability({ dsn: 'https://public@example.invalid/1' });

    // Erros do banco/API chegam como objeto simples, sem instância de Error.
    const correlationId = reportUnexpectedError('dashboard:load-appointments', {
      message: 'permission denied for table appointments',
      code: '42501',
      details: null,
      hint: null
    });

    expect(correlationId).toBeDefined();
    expect(sentry.scope.setTag).toHaveBeenCalledWith('provider_code', '42501');
    expect(sentry.scope.setTag).toHaveBeenCalledWith('error_kind', 'permission-denied');
  });

  it('keeps the scoped error kind when sanitizing a generic event', () => {
    const event = sanitizeSentryEvent({
      type: undefined,
      environment: 'production',
      tags: { operation: 'dashboard:load-appointments', error_kind: 'database-timeout', provider_code: '57014' },
      exception: {
        values: [{ type: 'Error', value: 'Unexpected operational error' }]
      }
    });

    expect(event.tags?.error_kind).toBe('database-timeout');
    expect(event.tags?.provider_code).toBe('57014');
  });

  it('does not report an expired session during a dashboard load', () => {
    initializeObservability({ dsn: 'https://public@example.invalid/1' });

    expect(isExpectedOperationalError({ message: 'JWT expired', code: 'PGRST303' })).toBe(true);
    expect(reportUnexpectedError('dashboard:load-appointments', { message: 'JWT expired', code: 'PGRST303' })).toBeUndefined();
    // Token inválido sem expiração continua sendo defeito reportável.
    expect(isExpectedOperationalError({ message: 'No suitable key or wrong key type', code: 'PGRST301' })).toBe(false);
    expect(reportUnexpectedError('dashboard:load-appointments', { message: 'No suitable key or wrong key type', code: 'PGRST301' })).toBeDefined();
    expect(sentry.scope.setTag).toHaveBeenCalledWith('provider_code', 'PGRST301');
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('does not break the application when the reporter fails', () => {
    initializeObservability({ dsn: 'https://public@example.invalid/1' });
    sentry.withScope.mockImplementationOnce(() => {
      throw new Error('reporter unavailable');
    });

    expect(() => reportUnexpectedError('dashboard:load', new Error('unexpected'))).not.toThrow();
  });

  it('keeps a friendly Error Boundary without exposing a stack', () => {
    const boundary = new AppErrorBoundary({ children: React.createElement('div', null, 'App') });
    boundary.state = { hasError: true };
    const html = renderToStaticMarkup(boundary.render());

    expect(html).toContain('Não foi possível carregar esta tela.');
    expect(html).not.toContain('Error:');
  });
});

describe('sanitização do token de selos no monitoramento', () => {
  it('mascara o token na rota de selos', () => {
    expect(sanitizeRoutePath('/selos/abc123')).toBe('/selos/:token');
    expect(sanitizeRoutePath('/selos/abc123')).not.toContain('abc123');
  });

  it('mascara o token na rota de selos com consulta', () => {
    expect(sanitizeRoutePath('/selos/abc123?origem=qr')).toBe('/selos/:token');
    expect(sanitizeRoutePath('/selos/abc123?origem=qr')).not.toContain('abc123');
  });

  it('mascara o token na rota de selos com barra final', () => {
    expect(sanitizeRoutePath('/selos/abc123/')).toBe('/selos/:token');
    expect(sanitizeRoutePath('/selos/abc123/')).not.toContain('abc123');
  });

  it('mantém a máscara da rota pública de agendamento', () => {
    expect(sanitizeRoutePath('/book/minha-barbearia')).toBe('/book/:tenant');
    expect(sanitizeRoutePath('/book/minha-barbearia')).not.toContain('minha-barbearia');
  });

  it('mascara identificador no formato UUID', () => {
    const uuid = '123e4567-e89b-12d3-a456-426614174000';
    expect(sanitizeRoutePath(`/painel/${uuid}`)).toBe('/painel/:id');
    expect(sanitizeRoutePath(`/painel/${uuid}`)).not.toContain(uuid);
  });

  it('mantém rotas administrativas sem credencial na consulta', () => {
    expect(sanitizeRoutePath('/gestao/fidelidade')).toBe('/gestao/fidelidade');
    expect(sanitizeRoutePath('/admin/barbearias')).toBe('/admin/barbearias');
    expect(sanitizeRoutePath('/selos')).toBe('/selos');
    expect(sanitizeRoutePath('/gestao/fidelidade?access_token=segredo')).toBe('/gestao/fidelidade');
  });

  it('não envia o token original em nenhum dado do evento', () => {
    const token = 'A'.repeat(43);
    const event = sanitizeSentryEvent({
      type: undefined,
      environment: 'production',
      message: `falha em /selos/${token}`,
      request: { url: `https://www.jobecomissoes.com.br/selos/${token}?origem=qr` },
      breadcrumbs: [{ message: `/selos/${token}` }],
      contexts: { rota: { caminho: `/selos/${token}` } },
      tags: {
        operation: `loyalty:load /selos/${token}`,
        route: `/selos/${token}?origem=qr`
      },
      extra: { correlation_id: token, payload: { token } },
      exception: {
        values: [{
          type: `Error /selos/${token}`,
          value: `falha ao abrir /selos/${token}`,
          stacktrace: {
            frames: [{
              filename: `https://www.jobecomissoes.com.br/selos/${token}?origem=qr`,
              function: `abrir /selos/${token}`,
              module: `/selos/${token}`
            }]
          }
        }]
      }
    } as never);

    expect(event.tags?.route).toBe('/selos/:token');
    expect(event.request).toBeUndefined();
    expect(event.breadcrumbs).toBeUndefined();
    expect(event.contexts).toBeUndefined();
    expect(JSON.stringify(event)).not.toContain(token);
  });
});
