import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Copy, MessageCircle, Scissors } from 'lucide-react';
import { AuthSession } from '../services/authRepository';
import {
  CreateBarbershopForCurrentOwnerInput,
  getBarbershopPublicBookingPath,
  normalizeBarbershopSlug
} from '../services/barbershopRepository';
import { Barbershop } from '../types';
import { requireFinancialTimezone } from '../utils/financialTimezone';
import { isValidOperationalTimezone, requireOperationalTimezone } from '../utils/operationalTimezone';
import { AuthLayout, Badge, Button, EmptyState, InlineNotice, Input, Label, Surface, Textarea } from './ui';

type OwnerBarbershopOnboardingProps = {
  authSession: AuthSession | null;
  onCreate: (input: CreateBarbershopForCurrentOwnerInput) => Promise<Barbershop>;
  onComplete?: (barbershop: Barbershop) => void;
};

type OwnerBarbershopOnboardingFormState = {
  name: string;
  slug: string;
  address: string;
  whatsapp: string;
  useWhatsAppAsPhone?: boolean;
  description: string;
  financialTimezone?: string;
  operationalTimezone?: string;
};

export const ONBOARDING_WHATSAPP_ERROR = 'Confira o WhatsApp: use DDD + número, como (81) 99999-9999.';

const FALLBACK_ONBOARDING_TIMEZONE = 'America/Sao_Paulo';

/**
 * Fuso detectado do navegador, sem pedir nada no cadastro. O ajuste fino
 * continua em Configurações (fusos financeiro e da agenda). Se o navegador
 * não informar um fuso válido, cai para America/Sao_Paulo.
 */
export const detectOnboardingTimezone = (): string => {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return detected && isValidOperationalTimezone(detected) ? detected : FALLBACK_ONBOARDING_TIMEZONE;
  } catch {
    return FALLBACK_ONBOARDING_TIMEZONE;
  }
};

const getBrazilianLocalDigits = (value: string): string => {
  const digits = (value || '').replace(/\D/g, '');
  return digits.length > 11 && digits.startsWith('55') ? digits.slice(2) : digits;
};

/** Máscara brasileira progressiva: (81) 99999-9999 (ou (81) 3333-4444 no fixo). */
export const formatBrazilianWhatsApp = (value: string): string => {
  const digits = getBrazilianLocalDigits(value).slice(0, 11);
  if (!digits) return '';
  if (digits.length <= 2) return `(${digits}`;

  const areaCode = digits.slice(0, 2);
  const number = digits.slice(2);
  // Celular começa com 9 e quebra depois de 5 dígitos; fixo, depois de 4.
  const splitAt = number.startsWith('9') ? 5 : 4;
  if (number.length <= splitAt) return `(${areaCode}) ${number}`;
  return `(${areaCode}) ${number.slice(0, splitAt)}-${number.slice(splitAt)}`;
};

/** Erro amigável do WhatsApp, ou null quando está vazio (opcional) ou válido. */
export const getOnboardingWhatsAppError = (value: string): string | null => {
  const digits = getBrazilianLocalDigits(value);
  if (!digits) return null;
  if (digits.length !== 10 && digits.length !== 11) return ONBOARDING_WHATSAPP_ERROR;
  if (!/^[1-9][0-9]/.test(digits)) return ONBOARDING_WHATSAPP_ERROR;
  if (digits.length === 11 && digits[2] !== '9') return ONBOARDING_WHATSAPP_ERROR;
  return null;
};

/**
 * Normalização gravada no banco: só dígitos com o código do Brasil (55),
 * que é o formato que os links wa.me do agendamento público esperam.
 */
export const normalizeBrazilianWhatsApp = (value: string): string => {
  if (getOnboardingWhatsAppError(value)) throw new Error(ONBOARDING_WHATSAPP_ERROR);
  const digits = getBrazilianLocalDigits(value);
  return digits ? `55${digits}` : '';
};

export const getOwnerBarbershopOnboardingPreview = (slug: string): string => {
  const normalizedSlug = normalizeBarbershopSlug(slug);
  return normalizedSlug ? getBarbershopPublicBookingPath(normalizedSlug) : '/book/sua-barbearia';
};

export const getOwnerBarbershopOnboardingPayload = (
  form: OwnerBarbershopOnboardingFormState
): CreateBarbershopForCurrentOwnerInput => {
  const whatsapp = normalizeBrazilianWhatsApp(form.whatsapp);
  const detectedTimezone = detectOnboardingTimezone();

  return {
    name: form.name.trim(),
    slug: normalizeBarbershopSlug(form.slug),
    phone: form.useWhatsAppAsPhone === false ? '' : whatsapp,
    address: form.address.trim(),
    whatsapp,
    description: form.description.trim(),
    operationalTimezone: form.operationalTimezone
      ? requireOperationalTimezone(form.operationalTimezone)
      : detectedTimezone,
    financialTimezone: form.financialTimezone
      ? requireFinancialTimezone(form.financialTimezone)
      : detectedTimezone
  };
};

export const getOnboardingBookingUrl = (slug: string, origin?: string): string => {
  const path = getBarbershopPublicBookingPath(slug);
  const baseOrigin = origin ?? (typeof window !== 'undefined' ? window.location.origin : undefined);
  return baseOrigin ? new URL(path, baseOrigin).href : path;
};

export const getOnboardingWhatsAppShareHref = (barbershopName: string, bookingUrl: string): string => {
  const text = `Olá! Agora você pode agendar seu horário na ${barbershopName} pelo link: ${bookingUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
};

type OwnerBarbershopOnboardingSuccessProps = {
  barbershop: Barbershop;
  bookingUrl: string;
  onComplete?: (barbershop: Barbershop) => void;
};

/**
 * Tela de sucesso que fica: sem redirect automático, para dar tempo de
 * copiar ou mandar o link de agendamento antes de ir pro painel.
 */
export const OwnerBarbershopOnboardingSuccess: React.FC<OwnerBarbershopOnboardingSuccessProps> = ({
  barbershop,
  bookingUrl,
  onComplete
}) => {
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const handleCopyLink = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      setCopyFeedback('Não foi possível copiar. Segure o link acima para copiar.');
      return;
    }

    try {
      await navigator.clipboard.writeText(bookingUrl);
      setCopyFeedback('Link copiado.');
    } catch {
      setCopyFeedback('Não foi possível copiar. Segure o link acima para copiar.');
    }
  };

  const handleGoToPanel = () => {
    if (onComplete) {
      onComplete(barbershop);
      return;
    }
    window.location.assign('/');
  };

  return (
    <AuthLayout>
      <Surface className="ui-auth-content ui-auth-content-center" role="status" aria-live="polite">
        <CheckCircle2 className="ui-success-mark mx-auto" size={34} aria-hidden="true" />
        <h1 className="ui-state-title mt-4 text-3xl">Barbearia criada</h1>
        <p className="mt-2 text-sm text-[var(--color-muted)]">
          Guarde o link abaixo e compartilhe com seus clientes. Quando quiser, é só ir pro painel.
        </p>
        <InlineNotice tone="success" className="mt-5 text-left">
          <strong>Seu link de agendamento</strong>
          <code className="mt-1 block break-all">{bookingUrl}</code>
        </InlineNotice>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button type="button" variant="secondary" className="min-h-11" onClick={() => void handleCopyLink()}>
            <Copy size={16} aria-hidden="true" />
            Copiar link
          </Button>
          <a
            href={getOnboardingWhatsAppShareHref(barbershop.name, bookingUrl)}
            target="_blank"
            rel="noreferrer"
            className="ui-button ui-button-secondary min-h-11"
          >
            <MessageCircle size={16} aria-hidden="true" />
            Mandar no WhatsApp
          </a>
          <Button type="button" className="min-h-11" onClick={handleGoToPanel}>
            Ir pro painel
            <ArrowRight size={16} aria-hidden="true" />
          </Button>
        </div>
        {copyFeedback && (
          <p className="mt-3 text-sm text-[var(--color-muted)]" role="status">{copyFeedback}</p>
        )}
      </Surface>
    </AuthLayout>
  );
};

export const OwnerBarbershopOnboarding: React.FC<OwnerBarbershopOnboardingProps> = ({
  authSession,
  onCreate,
  onComplete
}) => {
  const [form, setForm] = useState<OwnerBarbershopOnboardingFormState>(() => ({
    name: '',
    slug: '',
    address: '',
    whatsapp: '',
    useWhatsAppAsPhone: true,
    description: ''
  }));
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [createdBarbershop, setCreatedBarbershop] = useState<Barbershop | null>(null);

  const previewPath = useMemo(() => getOwnerBarbershopOnboardingPreview(form.slug), [form.slug]);

  if (!authSession) {
    return (
      <AuthLayout>
        <Surface>
          <EmptyState title="Crie sua barbearia" description="Entre com sua conta para criar a barbearia e liberar o link público de agendamento." />
        </Surface>
      </AuthLayout>
    );
  }

  const handleChange = (field: 'name' | 'slug' | 'address' | 'whatsapp' | 'description', value: string) => {
    setForm((prev) => {
      if (field === 'name' && !slugTouched) {
        return {
          ...prev,
          name: value,
          slug: normalizeBarbershopSlug(value)
        };
      }

      if (field === 'slug') {
        return {
          ...prev,
          slug: normalizeBarbershopSlug(value)
        };
      }

      if (field === 'whatsapp') {
        return { ...prev, whatsapp: formatBrazilianWhatsApp(value) };
      }

      return { ...prev, [field]: value };
    });
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const created = await onCreate(getOwnerBarbershopOnboardingPayload(form));
      setCreatedBarbershop(created);
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : 'Não foi possível criar a barbearia.');
    } finally {
      setSaving(false);
    }
  };

  if (createdBarbershop) {
    return (
      <OwnerBarbershopOnboardingSuccess
        barbershop={createdBarbershop}
        bookingUrl={getOnboardingBookingUrl(createdBarbershop.slug)}
        onComplete={onComplete}
      />
    );
  }

  return (
    <main className="ui-auth-shell">
      <div className="ui-onboarding-grid">
        <Surface className="ui-onboarding-intro">
          <span className="ui-auth-mark"><Scissors size={22} aria-hidden="true" /></span>
          <Badge className="mt-4">Configuração inicial</Badge>
          <h1>Crie sua barbearia</h1>
          <p>Configure a base da sua operação e receba um link público para os clientes agendarem.</p>
          <div className="ui-onboarding-preview">
            <strong className="text-sm">Seu link vai ficar assim</strong>
            <code>{previewPath}</code>
          </div>
        </Surface>

        <Surface>
          <form onSubmit={handleSubmit} className="ui-onboarding-form" aria-busy={saving}>
            <p className="ui-required-note">Campos marcados com * são obrigatórios.</p>
            {error && <InlineNotice id="onboarding-error" tone="error" className="mb-4">{error}</InlineNotice>}

            <div className="ui-form-grid">
              <Field id="barbershop-name" label="Nome da barbearia" value={form.name} required errorId={error ? 'onboarding-error' : undefined} onChange={(value) => handleChange('name', value)} />
              <Field
                id="barbershop-slug"
                label="Endereço do seu link de agendamento"
                value={form.slug}
                required
                errorId={error ? 'onboarding-error' : undefined}
                onFocus={() => setSlugTouched(true)}
                onChange={(value) => {
                  setSlugTouched(true);
                  handleChange('slug', value);
                }}
              />
              <div className="ui-field">
                <Label htmlFor="barbershop-whatsapp">WhatsApp</Label>
                <Input
                  id="barbershop-whatsapp"
                  value={form.whatsapp}
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="(81) 99999-9999"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'onboarding-error' : undefined}
                  onChange={(event) => handleChange('whatsapp', event.target.value)}
                />
                <label className="mt-2 flex min-h-11 items-center gap-2 text-foreground">
                  <input
                    type="checkbox"
                    checked={form.useWhatsAppAsPhone !== false}
                    disabled={saving}
                    onChange={(event) => setForm((prev) => ({ ...prev, useWhatsAppAsPhone: event.target.checked }))}
                  />
                  Usar também como telefone da barbearia
                </label>
              </div>
              <Field id="barbershop-address" label="Endereço" value={form.address} autoComplete="street-address" onChange={(value) => handleChange('address', value)} />
              <div className="ui-field ui-field-wide">
                <Label htmlFor="barbershop-description">Descrição</Label>
                <Textarea
                  id="barbershop-description"
                  value={form.description}
                  onChange={(event) => handleChange('description', event.target.value)}
                  rows={3}
                />
              </div>
            </div>

            <div className="ui-onboarding-actions">
              <Button type="submit" loading={saving}>
                {saving ? 'Criando...' : 'Criar barbearia'}
                <ArrowRight size={18} aria-hidden="true" />
              </Button>
            </div>
          </form>
        </Surface>
      </div>
    </main>
  );
};

type FieldProps = {
  id: string;
  label: string;
  value: string;
  required?: boolean;
  autoComplete?: string;
  className?: string;
  errorId?: string;
  onChange: (value: string) => void;
  onFocus?: () => void;
};

const Field: React.FC<FieldProps> = ({ id, label, value, required = false, autoComplete, className, errorId, onChange, onFocus }) => (
  <div className={`ui-field ${className || ''}`.trim()}>
    <Label htmlFor={id}>{label}{required ? ' *' : ''}</Label>
    <Input
      id={id}
      value={value}
      required={required}
      autoComplete={autoComplete}
      aria-invalid={Boolean(errorId)}
      aria-describedby={errorId}
      onFocus={onFocus}
      onChange={(event) => onChange(event.target.value)}
    />
  </div>
);
