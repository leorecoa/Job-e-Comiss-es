import * as Sentry from '@sentry/react';
import type { ErrorEvent, EventHint } from '@sentry/react';
import { sanitizeTechnicalCode } from './operationalError';

type MonitoringConfig = {
  dsn?: string;
  environment?: string;
  release?: string;
};

type ErrorLike = {
  code?: unknown;
  status?: unknown;
  message?: unknown;
  details?: unknown;
  hint?: unknown;
  publicCode?: unknown;
  providerCode?: unknown;
  httpStatus?: unknown;
};

const PUBLIC_CODE_PATTERN = /(PUBLIC_APPOINTMENT_[A-Z_]+|FINANCIAL_COMPLETION_[A-Z_]+|OWNER_ONBOARDING_[A-Z_]+|APPOINTMENT_ACTIVE_SLOT_CONFLICT)/;
const SENSITIVE_TEXT_PATTERN = /(bearer\s+[a-z0-9._~+/=-]+|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|\b(?:\+?\d[\s().-]*){8,}\b|(?:access_token|refresh_token|authorization|apikey|client_name|client_phone|telefone|e-?mail|notes?)\s*[:=]\s*[^\s,;]+)/gi;
const FALLBACK_RELEASE = 'job-e-comissões@unversioned';

// Respostas esperadas do provedor de autenticação para uso normal da tela de
// acesso: credencial inválida, confirmação pendente, validação e limite de
// tentativas. São resultados tratados na interface, não defeitos do sistema.
// Falhas de servidor (5xx) e de rede continuam sendo reportadas ao monitoramento.
const EXPECTED_AUTH_ERROR_CODES = new Set([
  'invalid_credentials',
  'email_not_confirmed',
  'phone_not_confirmed',
  'user_banned',
  'weak_password',
  'same_password',
  'user_already_exists',
  'email_exists',
  'phone_exists',
  'email_address_invalid',
  'validation_failed',
  'captcha_failed',
  'otp_expired',
  'over_request_rate_limit',
  'over_email_send_rate_limit',
  'over_sms_send_rate_limit'
]);

const EXPECTED_AUTH_ERROR_MESSAGES = [
  'invalid login credentials',
  'email not confirmed',
  'phone not confirmed',
  'user already registered',
  'password should be at least',
  'new password should be different',
  'token has expired or is invalid'
];

let initialized = false;

const getMonitoringConfig = (): MonitoringConfig => ({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  environment: import.meta.env.VITE_APP_ENVIRONMENT || import.meta.env.VITE_VERCEL_ENV || import.meta.env.MODE,
  release: import.meta.env.VITE_VERCEL_GIT_COMMIT_SHA
});

// O token de selos é a credencial do link público e nunca pode sair em rota,
// tag, texto ou pilha ao monitoramento, solto (43 caracteres) ou em URL.
const sanitizeText = (value: string): string => value
  .replace(/\/selos\/[^\s/?#]+(?:[/?#][^\s]*)?/gi, '/selos/:token')
  .replace(/\b[A-Za-z0-9_-]{43}\b/g, '[redacted]')
  .replace(SENSITIVE_TEXT_PATTERN, '[redacted]');

export const sanitizeRoutePath = (pathname: string): string => {
  let path = String(pathname || '/');
  if (path.includes('://')) { try { path = new URL(path).pathname; } catch { path = '/'; } }
  path = path.split(/[?#]/)[0] || '/';
  if (/^\/selos\/.+/i.test(path)) return '/selos/:token';
  return path
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id')
    .replace(/\/book\/[^/]+/i, '/book/:tenant');
};

const sanitizeRoute = (): string =>
  typeof window === 'undefined' ? '/' : sanitizeRoutePath(window.location.pathname);

// A mensagem original nunca é enviada (pode conter dado pessoal), mas sem
// nenhuma pista da causa o alerta vira ruído não acionável. A classificação
// abaixo deriva apenas uma categoria técnica fixa do tipo/mensagem do erro,
// sem copiar texto livre, para o monitoramento distinguir as causas.
const ERROR_KIND_PATTERNS: Array<[string, RegExp]> = [
  ['chunk-load', /chunk|dynamically imported module|importing a module script failed/i],
  ['session-expired', /jwt expired|session (has )?expired|refresh token (not found|expired|invalid)/i],
  ['permission-denied', /permission denied|row-level security|\b42501\b/i],
  ['database-timeout', /statement timeout|canceling statement|\b57014\b/i],
  ['network-fetch', /failed to fetch|networkerror|load failed/i],
  ['resize-observer', /resizeobserver/i],
  ['null-access', /cannot read propert|cannot set propert|is not an object|undefined is not/i],
  ['not-a-function', /is not a function/i],
  ['stack-overflow', /maximum call stack/i],
  ['range', /invalid (array|date|time)|out of range/i]
];

const classifyErrorKind = (type: string | undefined, value: string | undefined): string => {
  const searchable = `${type || ''} ${value || ''}`;
  return ERROR_KIND_PATTERNS.find(([, pattern]) => pattern.test(searchable))?.[0] || 'unclassified';
};

// A pilha de componentes do React ajuda a localizar a tela que falhou, mas
// o texto bruto pode trazer caminhos e trechos fora do nosso controle. Só
// nomes validados como identificadores são mantidos, com teto de
// quantidade e de tamanho, sem props nem qualquer dado da tela.
const COMPONENT_NAME_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*(\.[A-Za-z_$][A-Za-z0-9_$]*)?$/;
const MAX_COMPONENT_NAMES = 20;
const MAX_COMPONENT_NAME_LENGTH = 64;
const MAX_COMPONENT_STACK_LENGTH = 512;

const sanitizeComponentNames = (value: unknown): string[] => {
  const candidates = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  const names: string[] = [];
  let totalLength = 0;
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const name = candidate.trim();
    if (!COMPONENT_NAME_PATTERN.test(name) || name.length > MAX_COMPONENT_NAME_LENGTH || name.length === 43) continue;
    if (names.length >= MAX_COMPONENT_NAMES || totalLength + name.length > MAX_COMPONENT_STACK_LENGTH) break;
    names.push(name);
    totalLength += name.length;
  }
  return names;
};

// A primeira entrada da pilha costuma ser genérica (Lazy, Suspense ou uma
// tag HTML) e não localiza a tela. Em produção, o nome do componente que
// falhou também chega minificado (ex.: "wI"), porque a minificação troca o
// nome da função; as telas carregam nome de exibição estável justamente
// para aparecerem na pilha. A tag de componente usa o primeiro nome
// significativo, ignorando genéricos e nomes curtos de minificação; a
// pilha completa validada segue no extra do evento.
const GENERIC_COMPONENT_NAMES = new Set([
  'Lazy', 'Suspense', 'Fragment', 'StrictMode', 'Profiler', 'div', 'span',
  'main', 'section', 'article', 'header', 'footer', 'nav', 'form', 'button',
  'input', 'label', 'ul', 'ol', 'li', 'p', 'a', 'img'
]);

const MIN_MEANINGFUL_COMPONENT_NAME_LENGTH = 4;

const pickComponentTag = (names: string[]): string | undefined =>
  names.find((name) => !GENERIC_COMPONENT_NAMES.has(name)
    && name.length >= MIN_MEANINGFUL_COMPONENT_NAME_LENGTH) || names[0];

export const extractComponentStackNames = (componentStack: string | null | undefined): string[] => {
  if (!componentStack) return [];
  const names = componentStack.split('\n').flatMap((line) => {
    const match = line.match(/^\s*(?:at|in)\s+([A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)?)(?=[\s(]|$)/);
    return match ? [match[1]] : [];
  });
  return sanitizeComponentNames(names);
};

export const sanitizeSentryEvent = (event: ErrorEvent, _hint?: EventHint): ErrorEvent => {
  const firstValue = event.exception?.values?.[0];
  const errorKind = classifyErrorKind(firstValue?.type, firstValue?.value);
  const exception = event.exception?.values?.map((value) => ({
    type: sanitizeText(String(value.type || 'Error')).slice(0, 80),
    value: 'Unexpected application error',
    stacktrace: value.stacktrace
      ? {
          frames: (value.stacktrace.frames || []).map((frame) => ({
            filename: frame.filename ? sanitizeText(frame.filename) : frame.filename,
            function: frame.function ? sanitizeText(frame.function) : frame.function,
            module: frame.module ? sanitizeText(frame.module) : frame.module,
            lineno: frame.lineno,
            colno: frame.colno,
            in_app: frame.in_app
          }))
        }
      : undefined
  }));
  const allowedTagNames = new Set(['operation', 'public_code', 'provider_code', 'http_status', 'route', 'error_kind', 'component']);
  const tags = Object.fromEntries(
    Object.entries(event.tags || {})
      .filter(([key]) => allowedTagNames.has(key))
      .map(([key, value]) => [key, key === 'route' ? sanitizeRoutePath(String(value)) : sanitizeText(String(value))])
  );
  // Erros de objeto simples do provedor (sem instância de Error) são
  // classificados na captura e chegam aqui com error_kind no escopo; a
  // classificação pelo evento genérico não pode apagar essa categoria.
  tags.error_kind = errorKind !== 'unclassified' || !tags.error_kind ? errorKind : tags.error_kind;
  // Nomes de componentes são revalidados na sanitização: tag ou extra fora
  // do padrão de identificador nunca chegam ao monitoramento.
  const componentNames = sanitizeComponentNames(event.extra?.component_stack);
  const tagComponent = sanitizeComponentNames(tags.component)[0];
  if (componentNames.length > 0) tags.component = pickComponentTag(componentNames);
  else if (tagComponent) tags.component = tagComponent;
  else delete tags.component;
  const rawCorrelationId = typeof event.extra?.correlation_id === 'string' ? event.extra.correlation_id : '';
  const correlationId = rawCorrelationId && sanitizeText(rawCorrelationId) === rawCorrelationId
    ? rawCorrelationId
    : createCorrelationId();

  return {
    type: event.type,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    environment: event.environment ? sanitizeText(event.environment) : event.environment,
    release: sanitizeText(event.release || FALLBACK_RELEASE),
    exception: exception ? { values: exception } : undefined,
    tags,
    extra: {
      correlation_id: correlationId,
      ...(componentNames.length > 0 ? { component_stack: componentNames } : {})
    }
  };
};


// O navegador interno de aplicativos sociais injeta um script próprio de
// medição de navegação (iabjs://navigation_performance_logger_android) que
// ocasionalmente lança erro sem nenhuma participação do código da aplicação.
// A pilha real desse ruído traz, na base, o frame do bundle onde o listener
// foi registrado e, acima dele, somente frames do script injetado até o
// frame que lançou o erro (o último da lista, na ordem do Sentry). Evento
// assim é ruído do ambiente, não defeito do produto: é descartado antes do
// envio. Se qualquer frame a partir do script injetado for da aplicação, o
// erro foi lançado pelo produto e o evento segue para o monitoramento.
const IN_APP_BROWSER_NOISE_PATTERN = /iabjs:\/\/navigation_performance_logger/i;

const isInAppBrowserNoise = (event: ErrorEvent): boolean => {
  const frames = (event.exception?.values || []).flatMap((value) => value.stacktrace?.frames || []);
  const isNoiseFrame = (frame: (typeof frames)[number]): boolean => IN_APP_BROWSER_NOISE_PATTERN.test(
    [frame.filename, frame.abs_path, frame.module, frame.function].filter(Boolean).join(' ')
  );
  const firstNoiseIndex = frames.findIndex(isNoiseFrame);
  if (firstNoiseIndex === -1) return false;
  return frames.slice(firstNoiseIndex).every(isNoiseFrame);
};

// Tradução automática e extensões do navegador reescrevem nós de texto do
// DOM. Na reconciliação seguinte o React tenta remover ou inserir um nó que
// já não é filho do pai e o navegador lança NotFoundError, sem defeito do
// produto. Só esse padrão exato (tipo e operação de DOM) é descartado;
// qualquer outro NotFoundError segue para o monitoramento.
const DOM_MUTATION_NOISE_PATTERN = /removeChild|insertBefore|not a child of this node/i;

const isDomMutationNoise = (event: ErrorEvent): boolean =>
  (event.exception?.values || []).some((value) =>
    value.type === 'NotFoundError' && DOM_MUTATION_NOISE_PATTERN.test(value.value || ''));

export const beforeSendSentryEvent = (event: ErrorEvent, hint?: EventHint): ErrorEvent | null => {
  if (isInAppBrowserNoise(event)) return null;
  if (isDomMutationNoise(event)) return null;
  return sanitizeSentryEvent(event, hint);
};

export const initializeObservability = (config: MonitoringConfig = getMonitoringConfig()): boolean => {
  if (initialized || !config.dsn?.trim()) return false;

  try {
    Sentry.init({
      dsn: config.dsn.trim(),
      environment: config.environment || 'unknown',
      release: config.release?.trim() || FALLBACK_RELEASE,
      sendDefaultPii: false,
      tracesSampleRate: 0,
      beforeSend: beforeSendSentryEvent
    });
    initialized = true;
    return true;
  } catch {
    return false;
  }
};

const getPublicCode = (error: unknown): string | undefined => {
  const errorLike = error as ErrorLike;
  const searchable = [errorLike?.publicCode, errorLike?.code, errorLike?.message, errorLike?.details, errorLike?.hint]
    .filter((value): value is string => typeof value === 'string')
    .join(' ');
  return searchable.match(PUBLIC_CODE_PATTERN)?.[1];
};

const isExpectedAuthError = (error: unknown): boolean => {
  const errorLike = error as ErrorLike;
  const statusValue = typeof errorLike?.httpStatus === 'number' ? errorLike.httpStatus : errorLike?.status;
  // Erro de servidor nunca é tratado como resultado esperado de uso.
  if (typeof statusValue === 'number' && statusValue >= 500) return false;

  const providerCode = [errorLike?.code, errorLike?.providerCode]
    .find((value): value is string => typeof value === 'string')
    ?.trim()
    .toLowerCase();
  if (providerCode && EXPECTED_AUTH_ERROR_CODES.has(providerCode)) return true;

  const message = String(errorLike?.message || '').toLowerCase();
  return EXPECTED_AUTH_ERROR_MESSAGES.some((expected) => message.includes(expected));
};

const isSessionExpiredError = (error: unknown): boolean => {
  const errorLike = error as ErrorLike;
  const code = [errorLike?.code, errorLike?.providerCode]
    .find((value): value is string => typeof value === 'string')
    ?.trim()
    .toLowerCase();
  if (code === 'session_expired') return true;
  const message = String(errorLike?.message || '');
  return /jwt expired|session (has )?expired|refresh token (not found|expired|invalid)/i.test(message);
};

export const isExpectedOperationalError = (error: unknown): boolean => {
  if (isExpectedAuthError(error)) return true;
  // Sessão expirada durante uma carga do painel é ciclo de vida esperado da
  // autenticação, tratado na interface com pedido de novo acesso. Erros de
  // validação de token sem expiração (assinatura, relógio, audiência)
  // continuam sendo reportados.
  if (isSessionExpiredError(error)) return true;

  const code = getPublicCode(error);
  if (code?.startsWith('PUBLIC_APPOINTMENT_') || code === 'APPOINTMENT_ACTIVE_SLOT_CONFLICT') return true;
  if (code?.startsWith('OWNER_ONBOARDING_')) return true;
  if (code?.startsWith('FINANCIAL_COMPLETION_')) return true;

  const message = String((error as ErrorLike)?.message || '').toLowerCase();
  return [
    'selecione um',
    'informe seu',
    'confira os dados obrigatórios',
    'indisponível para agendamento',
    'horário inválido',
    'acabou de ser reservado',
    'aguarde um minuto antes de tentar agendar novamente',
    'agendamentos futuros ativos nesta barbearia',
    'barbearia não encontrada ou indisponível',
    'barbeiro inválido para esta barbearia',
    'serviço inválido para esta barbearia',
    'whatsapp deve ter'
  ].some((expected) => message.includes(expected));
};

const createCorrelationId = (): string => {
  try {
    return crypto.randomUUID();
  } catch {
    return `error-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
};

export const reportUnexpectedError = (
  operation: string,
  error: unknown,
  options?: { componentNames?: readonly string[] }
): string | undefined => {
  if (!initialized || isExpectedOperationalError(error)) return undefined;

  const correlationId = createCorrelationId();
  const errorLike = error as ErrorLike;
  const publicCode = getPublicCode(error);
  // Erros do banco/API chegam como objeto simples com o código técnico em
  // `code` (ex.: PGRST303, 42501, 57014), sem providerCode. Sem esse
  // fallback o alerta chega sem código e sem categoria acionável.
  const providerCode = sanitizeTechnicalCode(errorLike?.providerCode)
    ?? sanitizeTechnicalCode(errorLike?.code);
  const statusValue = typeof errorLike?.httpStatus === 'number' ? errorLike.httpStatus : errorLike?.status;
  const status = typeof statusValue === 'number' ? String(statusValue) : undefined;

  try {
    Sentry.withScope((scope) => {
      scope.setTag('operation', sanitizeText(operation));
      scope.setTag('route', sanitizeRoute());
      if (publicCode) scope.setTag('public_code', publicCode);
      if (providerCode) scope.setTag('provider_code', providerCode);
      scope.setTag('error_kind', classifyErrorKind(
        error instanceof Error ? error.name : undefined,
        [errorLike?.message, providerCode].filter((value): value is string => typeof value === 'string').join(' ')
      ));
      if (status) scope.setTag('http_status', status);
      scope.setExtra('correlation_id', correlationId);
      const componentNames = sanitizeComponentNames(options?.componentNames);
      if (componentNames.length > 0) {
        scope.setTag('component', pickComponentTag(componentNames) || componentNames[0]);
        scope.setExtra('component_stack', componentNames);
      }
      // Captura o erro original para preservar tipo e pilha reais; a
      // sanitização no beforeSend remove a mensagem e qualquer dado pessoal.
      Sentry.captureException(
        error instanceof Error ? error : new Error('Unexpected operational error')
      );
    });
    return correlationId;
  } catch {
    return undefined;
  }
};

export const resetObservabilityForTests = (): void => {
  initialized = false;
};
