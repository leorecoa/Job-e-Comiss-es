import React from 'react';
import { Eye, Globe2, Upload } from 'lucide-react';

/**
 * Campos e prévia ao vivo da identidade pública da barbearia.
 * Compartilhados entre as configurações do painel e o passo opcional
 * de identidade do onboarding, para a prévia ser a mesma nos dois.
 */

export type BrandingPreviewData = {
  name: string;
  address: string;
  whatsapp: string;
  instagramUrl: string;
  description: string;
  logoUrl: string;
  coverImageUrl: string;
  primaryColor: string;
  secondaryColor: string;
};

const isSafeHexColor = (color: string): boolean => /^#[0-9a-fA-F]{6}$/.test(color);

export const BarbershopBrandingPreview: React.FC<{ formData: BrandingPreviewData }> = ({ formData }) => {
  const primaryColor = isSafeHexColor(formData.primaryColor) ? formData.primaryColor : '#1f4a38';
  const secondaryColor = isSafeHexColor(formData.secondaryColor) ? formData.secondaryColor : '#dce7e0';

  return (
    <div className="ui-branding-preview min-w-0 self-start rounded-md border p-5 lg:sticky lg:top-24" style={{ borderColor: primaryColor }}>
      <div className="ui-branding-preview-heading mb-3 flex items-center gap-2">
        <Eye size={18} />
        <span className="text-xs font-bold uppercase tracking-widest">Prévia pública</span>
      </div>
      <div className="ui-branding-preview-card overflow-hidden rounded-md border">
        <div className="ui-branding-preview-cover relative flex aspect-[8/3] items-center justify-center overflow-hidden">
          {formData.coverImageUrl
            ? <img src={formData.coverImageUrl} alt="" className="h-full w-full object-cover" />
            : <span className="text-xs font-medium">Capa da barbearia (1600 × 600 px)</span>}
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-[12%] inset-y-[18%] rounded-sm border border-dashed border-[var(--on-ink)] opacity-80" />
          <span className="absolute bottom-1 right-1 rounded-sm bg-[var(--ink)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--on-ink)]">
            Zona segura da capa
          </span>
        </div>
        <div className="relative p-4">
          <div className="ui-branding-preview-logo mb-3 flex h-20 w-fit max-w-full items-center justify-center overflow-hidden rounded-md border bg-white p-2">
            {formData.logoUrl ? <img src={formData.logoUrl} alt="" className="h-full w-auto max-w-[200px] object-contain" /> : <Globe2 size={26} />}
          </div>
          <h3 className="font-display text-xl font-bold text-foreground">{formData.name || 'Nome da barbearia'}</h3>
          <p className="mt-2 text-sm text-muted-foreground">{formData.description || 'Descrição curta da experiência pública.'}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs text-foreground">
            {formData.address && <span className="ui-branding-preview-detail rounded-md px-2 py-1">{formData.address}</span>}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <span
              className="rounded-md border px-3 py-2 text-xs font-bold"
              style={{ backgroundColor: 'var(--color-surface-muted)', borderColor: primaryColor, color: 'var(--color-foreground)' }}
            >
              Agendar agora
            </span>
            {formData.whatsapp && (
              <span className="rounded-md border px-3 py-2 text-xs font-bold" style={{ borderColor: secondaryColor, color: 'var(--color-foreground)' }}>
                WhatsApp
              </span>
            )}
            {formData.instagramUrl && <span className="ui-branding-preview-action rounded-md border px-3 py-2 text-xs font-bold">Instagram</span>}
          </div>
        </div>
      </div>
    </div>
  );
};

type BrandingImageUploadFieldProps = {
  kind?: 'logo' | 'cover';
  label: string;
  helpText: string;
  previewUrl: string;
  uploading: boolean;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
};

export const BrandingImageUploadField: React.FC<BrandingImageUploadFieldProps> = ({ kind = 'cover', label, helpText, previewUrl, uploading, onChange }) => (
  <label className="ui-branding-upload block rounded-md p-4">
    <span className="mb-3 flex items-center justify-between gap-3">
      <span>
        <span className="font-display block text-base font-bold">{label}</span>
        <span className="ui-branding-help block text-xs">{helpText}</span>
      </span>
      <span className="ui-branding-upload-icon inline-flex h-9 w-9 items-center justify-center rounded-md">
        <Upload size={17} />
      </span>
    </span>
    <span className={`ui-branding-upload-preview mb-3 flex items-center justify-center overflow-hidden rounded-md border border-dashed text-xs ${kind === 'logo' ? 'h-36 w-full bg-white p-2' : 'aspect-[8/3] w-full'}`}>
      {previewUrl
        ? <img src={previewUrl} alt="" className={`h-full w-full ${kind === 'logo' ? 'object-contain' : 'object-cover'}`} />
        : 'Sem imagem'}
    </span>
    <input
      type="file"
      accept="image/png,image/jpeg,image/webp"
      disabled={uploading}
      onChange={onChange}
      className="ui-branding-file block w-full text-sm"
    />
    {uploading && <span className="ui-branding-help mt-2 block text-xs">Enviando imagem...</span>}
  </label>
);

type BrandingFieldProps = {
  label: string;
  value: string;
  type?: string;
  required?: boolean;
  onChange: (value: string) => void;
};

export const BrandingField: React.FC<BrandingFieldProps> = ({ label, value, type = 'text', required = false, onChange }) => (
  <label className="block">
    <span className="ui-branding-label block text-sm font-medium mb-1.5">{label}</span>
    <input
      type={type}
      required={required}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="ui-input"
    />
  </label>
);
