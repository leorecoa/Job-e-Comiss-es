import React, { useState } from 'react';
import { ArrowRight, Palette } from 'lucide-react';
import type { Barbershop } from '../types';
import {
  BarbershopBrandingImageType,
  updateCurrentBarbershopBranding,
  uploadBarbershopBrandingImage
} from '../services/barbershopRepository';
import {
  getBarbershopBrandingFormData,
  getBarbershopBrandingImageField,
  getBarbershopBrandingSaveInput
} from './BarbershopBrandingSettings';
import {
  BarbershopBrandingPreview,
  BrandingField,
  BrandingImageUploadField
} from './BarbershopBrandingPreview';
import { Badge, Button, InlineNotice, Surface } from './ui';
import { getBrandingImageSpec, prepareBrandingImage } from '../utils/brandingImage';
import { getOperationalErrorMessage, logOperationalError } from '../utils/errorHandling';

/**
 * Passo opcional de identidade logo depois de criar a barbearia:
 * logo, capa e cores com a mesma prévia ao vivo das configurações.
 * Pular não trava nada — a página pública já funciona com a identidade
 * padrão e tudo pode ser ajustado depois no painel.
 */

type OwnerOnboardingIdentityProps = {
  barbershop: Barbershop;
  onDone: () => void;
  onSkip: () => void;
};

export const OwnerOnboardingIdentity: React.FC<OwnerOnboardingIdentityProps> = ({
  barbershop,
  onDone,
  onSkip
}) => {
  const [formData, setFormData] = useState(() => getBarbershopBrandingFormData(barbershop));
  const [uploadingType, setUploadingType] = useState<BarbershopBrandingImageType | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleChange = (field: 'logoUrl' | 'coverImageUrl' | 'primaryColor' | 'secondaryColor', value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleImageUpload = async (type: BarbershopBrandingImageType, event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setError(null);
    setUploadingType(type);
    try {
      const preparedFile = await prepareBrandingImage(file, type);
      const publicUrl = await uploadBarbershopBrandingImage({ barbershopId: barbershop.id, file: preparedFile, type });
      handleChange(getBarbershopBrandingImageField(type), publicUrl);
    } catch (uploadFailure) {
      logOperationalError('owner:onboarding-upload-branding-image', uploadFailure);
      const uploadMessage = uploadFailure instanceof Error ? uploadFailure.message : '';
      setError(
        /^Use uma imagem|deve ter no máximo|precisa ter pelo menos/i.test(uploadMessage)
          ? uploadMessage
          : getOperationalErrorMessage(uploadFailure, 'Não foi possível enviar a imagem. Tente novamente ou pule esta etapa.')
      );
    } finally {
      setUploadingType(null);
      input.value = '';
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await updateCurrentBarbershopBranding(barbershop.id, getBarbershopBrandingSaveInput(formData));
      onDone();
    } catch (saveFailure) {
      logOperationalError('owner:onboarding-save-branding', saveFailure);
      setError(getOperationalErrorMessage(
        saveFailure,
        'Não foi possível salvar a identidade agora. Você pode pular e ajustar depois no painel.'
      ));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="ui-auth-shell">
      <div className="ui-onboarding-grid">
        <Surface className="ui-onboarding-intro">
          <span className="ui-auth-mark"><Palette size={22} aria-hidden="true" /></span>
          <Badge className="mt-4">Identidade da página pública</Badge>
          <h1>Deixe a página com a sua cara</h1>
          <p>
            Logo, capa e cores aparecem na página de agendamento e na prévia
            do link que você compartilha. É opcional: dá para pular e
            ajustar depois no painel, em Aparência pública.
          </p>
          <BarbershopBrandingPreview formData={formData} />
        </Surface>

        <Surface className="ui-onboarding-form">
          {error && <InlineNotice tone="error" className="mb-4">{error}</InlineNotice>}
          <div className="grid gap-4 md:grid-cols-2">
            <BrandingImageUploadField
              kind="logo"
              label="Upload da logo"
              helpText={getBrandingImageSpec('logo').helpText}
              previewUrl={formData.logoUrl}
              uploading={uploadingType === 'logo'}
              onChange={(event) => void handleImageUpload('logo', event)}
            />
            <BrandingImageUploadField
              kind="cover"
              label="Upload da capa"
              helpText={getBrandingImageSpec('cover').helpText}
              previewUrl={formData.coverImageUrl}
              uploading={uploadingType === 'cover'}
              onChange={(event) => void handleImageUpload('cover', event)}
            />
            <BrandingField
              label="Cor principal"
              type="color"
              value={formData.primaryColor}
              onChange={(value) => handleChange('primaryColor', value)}
            />
            <BrandingField
              label="Cor secundária"
              type="color"
              value={formData.secondaryColor}
              onChange={(value) => handleChange('secondaryColor', value)}
            />
          </div>

          <div className="ui-onboarding-actions mt-5 flex flex-wrap gap-2">
            <Button type="button" variant="secondary" className="min-h-11" disabled={saving} onClick={onSkip}>
              Pular por agora
            </Button>
            <Button type="button" className="min-h-11" loading={saving} onClick={() => void handleSave()}>
              {saving ? 'Salvando...' : 'Salvar identidade'}
              <ArrowRight size={18} aria-hidden="true" />
            </Button>
          </div>
        </Surface>
      </div>
    </main>
  );
};
