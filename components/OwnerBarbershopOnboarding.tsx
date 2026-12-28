import React, { useMemo, useState } from 'react';
import { ArrowRight, LogOut, Scissors } from 'lucide-react';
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
import { AccountDeletionPanel } from './AccountDeletionPanel';
import { OwnerOnboardingIdentity } from './OwnerOnboardingIdentity';
import { OwnerBarbershopOnboardingSuccess, getOnboardingBookingUrl } from './OwnerOnboardingSuccess';

export { OwnerBarbershopOnboardingSuccess, getOnboardingBookingQrUrl, getOnboardingBookingUrl, getOnboardingWhatsAppShareHref } from './OwnerOnboardingSuccess';
import {
  BARBERSHOP_ADDRESS_MAX_LENGTH, BARBERSHOP_DESCRIPTION_MAX_LENGTH,
  BARBERSHOP_NAME_MAX_LENGTH, BARBERSHOP_SLUG_ERROR, BARBERSHOP_SLUG_MAX_LENGTH,
  getBarbershopTextLimitError, isValidBarbershopSlug
} from '../utils/barbershopOnboardingValidation';
import {
  BRAZILIAN_WHATSAPP_ERROR,
  formatBrazilianWhatsApp,
  getBrazilianWhatsAppError,
  normalizeBrazilianWhatsApp
} from '../utils/brazilianPhone';

// Reexportados para não quebrar quem já importava daqui (testes da etapa C);
// a implementação mora em utils/brazilianPhone, compartilhada com o booking público.
export { formatBrazilianWhatsApp, normalizeBrazilianWhatsApp };
export const getOnboardingWhatsAppError = getBrazilianWhatsAppError;

type OwnerBarbershopOnboardingProps = {
  authSession: AuthSession | null;
  onCreate: (input: CreateBarbershopForCurrentOwnerInput) => Promise<Barbershop>;
  onComplete?: (barbershop: Barbershop) => void;
  /** Saída da conta: quem entrou com a conta errada não fica preso aqui. */
  onLogout?: () => Promise<void> | void;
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

export const ONBOARDING_WHATSAPP_ERROR = BRAZILIAN_WHATSAPP_ERROR;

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

export const OwnerBarbershopOnboarding: React.FC<OwnerBarbershopOnboardingProps> = ({
  authSession,
  onCreate,
  onComplete,
  onLogout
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
  const [identityStepDone, setIdentityStepDone] = useState(false);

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
          slug: normalizeBarbershopSlug(value).slice(0, BARBERSHOP_SLUG_MAX_LENGTH).replace(/-$/, '')
        };
      }

      if (field === 'slug') {
        return {
          ...prev,
          slug: normalizeBarbershopSlug(value).slice(0, BARBERSHOP_SLUG_MAX_LENGTH).replace(/-$/, '')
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
    if (!form.name.trim()) {
      setError('Informe o nome da barbearia.');
      return;
    }
    if (!isValidBarbershopSlug(normalizeBarbershopSlug(form.slug))) {
      setError(BARBERSHOP_SLUG_ERROR);
      return;
    }
    const textLimitError = getBarbershopTextLimitError(form);
    if (textLimitError) {
      setError(textLimitError);
      return;
    }
    const whatsappError = getBrazilianWhatsAppError(form.whatsapp);
    if (whatsappError) {
      setError(whatsappError);
      return;
    }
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

  if (createdBarbershop && !identityStepDone) {
    return (
      <OwnerOnboardingIdentity
        barbershop={createdBarbershop}
        onDone={() => setIdentityStepDone(true)}
        onSkip={() => setIdentityStepDone(true)}
      />
    );
  }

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
          <p>Configure a base da sua operação e receba um link público para os clientes agendarem. Ao criar a barbearia, começa seu teste grátis de 14 dias no plano Essencial (até 2 barbeiros), sem cartão.</p>
          <div className="ui-onboarding-preview">
            <strong className="text-sm">Seu link vai ficar assim</strong>
            <code>{previewPath}</code>
          </div>
          <p className="ui-owner-help mt-3 text-sm">
            Você entrou como <strong>{authSession.email}</strong>. Não é a sua conta?
          </p>
          {onLogout && (
            <Button type="button" variant="secondary" className="mt-2" onClick={() => void onLogout()}>
              <LogOut size={16} aria-hidden="true" /> Sair da conta
            </Button>
          )}
        </Surface>

        <Surface>
          <form onSubmit={handleSubmit} className="ui-onboarding-form" aria-busy={saving}>
            <p className="ui-required-note">Campos marcados com * são obrigatórios.</p>
            {error && <InlineNotice id="onboarding-error" tone="error" className="mb-4">{error}</InlineNotice>}

            <div className="ui-form-grid">
              <Field id="barbershop-name" label="Nome da barbearia" value={form.name} required maxLength={BARBERSHOP_NAME_MAX_LENGTH} errorId={error ? 'onboarding-error' : undefined} onChange={(value) => handleChange('name', value)} />
              <Field
                id="barbershop-slug"
                label="Endereço do seu link de agendamento"
                value={form.slug}
                required
                maxLength={BARBERSHOP_SLUG_MAX_LENGTH}
                helpText="Entre 3 e 80 caracteres, só letras minúsculas, números e hífens."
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
              <Field id="barbershop-address" label="Endereço" value={form.address} autoComplete="street-address" maxLength={BARBERSHOP_ADDRESS_MAX_LENGTH} onChange={(value) => handleChange('address', value)} />
              <div className="ui-field ui-field-wide">
                <Label htmlFor="barbershop-description">Descrição</Label>
                <Textarea
                  id="barbershop-description"
                  value={form.description}
                  maxLength={BARBERSHOP_DESCRIPTION_MAX_LENGTH}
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

        <AccountDeletionPanel role="owner" />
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
  maxLength?: number;
  helpText?: string;
  onChange: (value: string) => void;
  onFocus?: () => void;
};

const Field: React.FC<FieldProps> = ({ id, label, value, required = false, autoComplete, className, errorId, maxLength, helpText, onChange, onFocus }) => (
  <div className={`ui-field ${className || ''}`.trim()}>
    <Label htmlFor={id}>{label}{required ? ' *' : ''}</Label>
    <Input
      id={id}
      value={value}
      required={required}
      autoComplete={autoComplete}
      maxLength={maxLength}
      aria-invalid={Boolean(errorId)}
      aria-describedby={errorId}
      onFocus={onFocus}
      onChange={(event) => onChange(event.target.value)}
    />
    {helpText && <p className="ui-owner-help mt-1 text-xs">{helpText}</p>}
  </div>
);

