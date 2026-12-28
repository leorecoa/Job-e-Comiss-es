import React, { useEffect, useRef, useState } from 'react';
import { Globe2, Save } from 'lucide-react';
import { BarbershopBrandingPreview, BrandingField, BrandingImageStatus, BrandingImageUploadField } from './BarbershopBrandingPreview';
import { getBrandingImageSpec, prepareBrandingImage } from '../utils/brandingImage';
import { Barbershop, BarbershopBusinessDayKey } from '../types';
import { AppRole } from '../services/authRepository';
import { BarbershopBrandingImageType, BarbershopBrandingInput } from '../services/barbershopRepository';
import { DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES } from '../utils/scheduling';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';
import { formatBrazilianWhatsApp, getBrazilianWhatsAppError } from '../utils/brazilianPhone';
import { getInstagramError, normalizeInstagramUrl } from '../utils/instagramHandle';
import {
  BUSINESS_DAY_FIELDS, SLOT_STEP_OPTIONS, canManageBarbershopBranding,
  getBarbershopBrandingFormData, getBarbershopBrandingImageField,
  getBarbershopBrandingSaveInput, isBarbershopBrandingFormDirty,
  mergeBarbershopBrandingForm, type BarbershopBrandingFormData
} from './barbershopBrandingForm';

export {
  canManageBarbershopBranding, getBarbershopBrandingFormData,
  getBarbershopBrandingImageField, getBarbershopBrandingSaveInput,
  type BarbershopBrandingFormData
};

type BarbershopBrandingSettingsProps = {
  barbershop: Barbershop | null;
  role?: AppRole | null;
  loading?: boolean;
  saving?: boolean;
  error?: string | null;
  success?: string | null;
  onSave: (input: BarbershopBrandingInput) => Promise<void> | void;
  onUploadImage?: (file: File, type: BarbershopBrandingImageType) => Promise<string>;
};

export const BarbershopBrandingSettings: React.FC<BarbershopBrandingSettingsProps> = ({
  barbershop, role, loading = false, saving = false, error, success, onSave, onUploadImage
}) => {
  const [formData, setFormData] = useState<BarbershopBrandingFormData>(() => getBarbershopBrandingFormData(barbershop));
  const baselineRef = useRef({
    barbershopId: barbershop?.id ?? null, data: getBarbershopBrandingFormData(barbershop)
  });
  const [serverReloadedWhileDirty, setServerReloadedWhileDirty] = useState(false);
  const formDataRef = useRef(formData);
  formDataRef.current = formData;
  const [uploadingType, setUploadingType] = useState<BarbershopBrandingImageType | null>(null);
  const [imageFeedback, setImageFeedback] = useState<Partial<Record<
    BarbershopBrandingImageType,
    { tone: 'success' | 'error'; message: string }
  >>>({});
  const [operationalError, setOperationalError] = useState<string | null>(null);

  useEffect(() => {
    const nextServer = getBarbershopBrandingFormData(barbershop);
    const baseline = baselineRef.current;
    if (baseline.barbershopId !== (barbershop?.id ?? null)) {
      // Troca de barbearia: reset completo, edição de uma não vaza para outra.
      baselineRef.current = { barbershopId: barbershop?.id ?? null, data: nextServer };
      setServerReloadedWhileDirty(false);
      setFormData(nextServer);
      return;
    }
    const current = formDataRef.current;
    const merged = mergeBarbershopBrandingForm(current, baseline.data, nextServer);
    // Avisa só quando sobra edição não salva depois da mesclagem; recarga
    // logo após salvar, com tudo igual ao servidor, não gera aviso.
    if (isBarbershopBrandingFormDirty(current, baseline.data)
      && isBarbershopBrandingFormDirty(merged, nextServer)) {
      setServerReloadedWhileDirty(true);
    }
    setFormData(merged);
    baselineRef.current = { barbershopId: baseline.barbershopId, data: nextServer };
  }, [barbershop]);

  // Fail-closed: enquanto o papel não é conhecido, nenhum controle de
  // edição aparece como se pudesse salvar.
  if (role === null || role === undefined) {
    return (
      <section id="owner-barbershop-settings" className="ui-branding-settings scroll-mt-24" aria-busy="true">
        <p className="ui-owner-info rounded-md p-3 text-sm" role="status">Carregando permissões da barbearia...</p>
      </section>
    );
  }
  if (!canManageBarbershopBranding(role)) return null;

  const handleChange = (field: keyof BarbershopBrandingFormData, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  // Estado de cada imagem comparando a tela com o que está publicado:
  // diferente do cadastro gravado é "Falta salvar", igual é "Publicada".
  const getImageStatus = (type: BarbershopBrandingImageType): BrandingImageStatus => {
    const field = getBarbershopBrandingImageField(type);
    const current = formData[field].trim();
    const published = (type === 'logo' ? barbershop?.logoUrl : barbershop?.coverImageUrl)?.trim() || '';
    if (current !== published) return 'pending';
    return current ? 'published' : 'empty';
  };

  const handleBusinessDayChange = (
    dayKey: BarbershopBusinessDayKey,
    field: 'active' | 'open' | 'close',
    value: boolean | string
  ) => {
    setFormData((prev) => ({
      ...prev,
      businessHours: {
        ...prev.businessHours,
        [dayKey]: {
          ...prev.businessHours[dayKey],
          [field]: value
        }
      }
    }));
  };

  const handleSlotStepMinutesChange = (value: string) => {
    setFormData((prev) => ({
      ...prev,
      slotStepMinutes: SLOT_STEP_OPTIONS.includes(Number(value) as typeof SLOT_STEP_OPTIONS[number])
        ? Number(value)
        : DEFAULT_BARBERSHOP_SLOT_STEP_MINUTES
    }));
  };

  const handleImageUpload = async (type: BarbershopBrandingImageType, event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setImageFeedback(prev => ({ ...prev, [type]: undefined }));

    if (!onUploadImage) {
      setImageFeedback(prev => ({
        ...prev,
        [type]: { tone: 'error', message: 'Upload de imagens não está disponível neste ambiente.' }
      }));
      input.value = '';
      return;
    }

    setUploadingType(type);

    try {
      const preparedFile = await prepareBrandingImage(file, type);
      const publicUrl = await onUploadImage(preparedFile, type);
      handleChange(getBarbershopBrandingImageField(type), publicUrl);
      setImageFeedback(prev => ({
        ...prev,
        [type]: {
          tone: 'success',
          message: type === 'logo'
            ? 'Logo enviada. Falta salvar para publicar.'
            : 'Capa enviada. Falta salvar para publicar.'
        }
      }));
    } catch (uploadFailure) {
      logOperationalError('owner:upload-branding-image', uploadFailure);
      const uploadMessage = uploadFailure instanceof Error ? uploadFailure.message : '';
      setImageFeedback(prev => ({
        ...prev,
        [type]: {
          tone: 'error',
          message: /^Use uma imagem|deve ter no máximo|precisa ter pelo menos/i.test(uploadMessage)
            ? uploadMessage
            : getOperationalErrorMessage(
              uploadFailure,
              'Não foi possível enviar a imagem. Tente novamente.',
              {
                authExpiredMessage: 'Sua sessão pode ter expirado. Entre novamente antes de enviar a imagem.',
                networkMessage: 'Não foi possível conectar ao Supabase para enviar a imagem.'
              }
            )
        }
      }));
    } finally {
      setUploadingType(null);
      input.value = '';
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const invalidDay = BUSINESS_DAY_FIELDS.find(({ key }) => {
      const current = formData.businessHours[key];
      return current.active && current.open >= current.close;
    });

    if (invalidDay) {
      setOperationalError(`Revise o horário de ${invalidDay.label}. O fechamento precisa ser maior que a abertura.`);
      return;
    }

    const whatsappError = getBrazilianWhatsAppError(formData.whatsapp)
      || getBrazilianWhatsAppError(formData.phone);
    if (whatsappError) {
      setOperationalError(whatsappError);
      return;
    }

    // Instagram antigo fora do formato não trava salvar logo, capa ou
    // outro dado: só valida quando o dono altera o campo.
    const instagramError = formData.instagramUrl !== baselineRef.current.data.instagramUrl
      ? getInstagramError(formData.instagramUrl)
      : null;
    if (instagramError) {
      setOperationalError(instagramError);
      return;
    }

    setOperationalError(null);
    const normalizedInstagram = normalizeInstagramUrl(formData.instagramUrl) ?? formData.instagramUrl;
    const toSave = { ...formData, instagramUrl: normalizedInstagram };
    setFormData(toSave);
    setServerReloadedWhileDirty(false);
    await onSave(getBarbershopBrandingSaveInput(toSave));
  };

  return (
    <section id="owner-barbershop-settings" className="ui-branding-settings scroll-mt-24">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between mb-5">
        <div>
          <div className="ui-branding-eyebrow flex items-center gap-2 mb-2">
            <Globe2 size={20} />
            <span className="text-xs font-bold uppercase tracking-widest">Aparência pública</span>
          </div>
          <h2 className="font-display text-2xl font-bold">Configurações da barbearia</h2>
          <p className="ui-branding-help text-sm mt-1">Personalize como sua barbearia aparece no link público de agendamento.</p>
        </div>
        {barbershop?.slug && (
          <div className="ui-branding-readonly rounded-md px-3 py-2 text-xs">
            Endereço da página (somente leitura): <span className="font-mono">{barbershop.slug}</span>
          </div>
        )}
      </div>

      {loading && <p className="ui-owner-info mb-4 rounded-md p-3 text-sm">Carregando dados da barbearia...</p>}
      {error && <p className="ui-owner-status-error mb-4 rounded-md p-3 text-sm">{error}</p>}
      {success && <p className="ui-owner-status-success mb-4 rounded-md p-3 text-sm">{success}</p>}
      {operationalError && <p className="ui-owner-status-error mb-4 rounded-md p-3 text-sm">{operationalError}</p>}
      {serverReloadedWhileDirty && (
        <p className="ui-owner-info mb-4 rounded-md p-3 text-sm" role="status">
          Os dados foram recarregados e suas alterações não salvas foram mantidas nesta tela. Confira e salve para publicar.
        </p>
      )}

      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <form onSubmit={handleSubmit} className="ui-branding-form min-w-0 space-y-5">
          <section className="ui-branding-block rounded-md p-5 sm:p-6" aria-label="Logo e capa">
            <div className="mb-4">
              <p className="ui-branding-block-eyebrow">01 · Identidade</p>
              <h3 className="font-display text-lg font-bold">Logo e capa</h3>
              <p className="ui-branding-help mt-1 text-sm">Cada imagem no seu quadro, no tamanho guiado para caber certinho na página pública.</p>
            </div>
          <div className="grid gap-4 md:grid-cols-2">
            <BrandingImageUploadField
              kind="logo"
              label="Upload da logo"
              helpText={getBrandingImageSpec('logo').helpText}
              previewUrl={formData.logoUrl}
              uploading={uploadingType === 'logo'}
              status={getImageStatus('logo')}
              feedback={imageFeedback.logo}
              onChange={(event) => handleImageUpload('logo', event)}
            />
            <BrandingImageUploadField
              kind="cover"
              label="Upload da capa"
              helpText={getBrandingImageSpec('cover').helpText}
              previewUrl={formData.coverImageUrl}
              uploading={uploadingType === 'cover'}
              status={getImageStatus('cover')}
              feedback={imageFeedback.cover}
              onChange={(event) => handleImageUpload('cover', event)}
            />
          </div>

          <details className="ui-branding-manual mt-4 rounded-md">
            <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium">
              Endereço manual das imagens (alternativa)
            </summary>
            <div className="grid gap-4 px-4 pb-4 md:grid-cols-2">
              <BrandingField label="URL da logo" value={formData.logoUrl} onChange={(value) => handleChange('logoUrl', value)} />
              <BrandingField label="URL da imagem de capa" value={formData.coverImageUrl} onChange={(value) => handleChange('coverImageUrl', value)} />
            </div>
          </details>

          <div className="ui-branding-save mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="ui-branding-help text-sm">
              Confira a prévia ao lado. Salvar publica logo, capa e os demais dados desta tela.
            </p>
            <button type="submit" disabled={saving || loading} className="ui-button ui-button-primary min-h-11 shrink-0">
              <Save size={18} />
              {saving ? 'Salvando...' : 'Salvar aparência'}
            </button>
          </div>
          </section>

          <section className="ui-branding-block rounded-md p-5 sm:p-6" aria-label="Dados da página">
            <div className="mb-4">
              <p className="ui-branding-block-eyebrow">02 · Página pública</p>
              <h3 className="font-display text-lg font-bold">Dados da página</h3>
            </div>
          <div className="grid gap-4 md:grid-cols-2">
            <BrandingField label="Nome da barbearia" value={formData.name} onChange={(value) => handleChange('name', value)} required />
            <BrandingField label="Telefone" value={formData.phone} onChange={(value) => handleChange('phone', formatBrazilianWhatsApp(value))} />
            <BrandingField label="Endereço" value={formData.address} onChange={(value) => handleChange('address', value)} />
            <BrandingField label="WhatsApp" value={formData.whatsapp} onChange={(value) => handleChange('whatsapp', formatBrazilianWhatsApp(value))} />
            <BrandingField
              label="Instagram"
              value={formData.instagramUrl}
              placeholder="@usuario"
              helpText="Aceita @usuario, usuario ou o link instagram.com/usuario."
              onChange={(value) => handleChange('instagramUrl', value)}
            />
            <BrandingField label="Cor principal" type="color" value={formData.primaryColor} onChange={(value) => handleChange('primaryColor', value)} />
            <BrandingField label="Cor secundária" type="color" value={formData.secondaryColor} onChange={(value) => handleChange('secondaryColor', value)} />
          </div>

          <label className="mt-4 block">
            <span className="ui-branding-label block text-sm font-medium mb-1.5">Descrição curta</span>
            <textarea
              value={formData.description}
              onChange={(event) => handleChange('description', event.target.value)}
              rows={3}
              className="ui-textarea"
            />
          </label>
          </section>

          <section className="ui-branding-block ui-branding-hours rounded-md p-5 sm:p-6" aria-label="Dias e horários de funcionamento">
            <div className="mb-4">
              <p className="ui-branding-block-eyebrow">03 · Funcionamento</p>
              <h3 className="font-display text-lg font-bold">Dias e horários de funcionamento</h3>
              <p className="ui-branding-help mt-1 text-sm">Cada dia pode ficar aberto ou fechado. O agendamento público da sua barbearia usa somente esta configuração.</p>
            </div>

            <div className="mb-4 max-w-xs">
              <label className="block">
                <span className="ui-branding-label block text-sm font-medium mb-1.5">Intervalo entre horários</span>
                <select
                  value={String(formData.slotStepMinutes)}
                  onChange={(event) => handleSlotStepMinutesChange(event.target.value)}
                  className="ui-input"
                >
                  {SLOT_STEP_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option} minutos
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="space-y-3">
              {BUSINESS_DAY_FIELDS.map((day) => {
                const dayConfig = formData.businessHours[day.key];

                return (
                  <div key={day.key} className="ui-branding-day rounded-md p-3">
                    <div className="grid gap-3 md:grid-cols-[1.1fr_1fr_1fr] md:items-end">
                      <label className="ui-branding-day-toggle flex items-center gap-3 rounded-md px-3 py-3 text-sm">
                        <input
                          type="checkbox"
                          checked={dayConfig.active}
                          onChange={(event) => handleBusinessDayChange(day.key, 'active', event.target.checked)}
                          className="ui-branding-checkbox h-4 w-4 rounded"
                        />
                        <span className="font-medium">{day.label}</span>
                      </label>

                      <BrandingField
                        label="Abre"
                        type="time"
                        value={dayConfig.open}
                        onChange={(value) => handleBusinessDayChange(day.key, 'open', value)}
                      />

                      <BrandingField
                        label="Fecha"
                        type="time"
                        value={dayConfig.close}
                        onChange={(value) => handleBusinessDayChange(day.key, 'close', value)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

        </form>

        <BarbershopBrandingPreview formData={formData} />
      </div>
    </section>
  );
};

