import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  getBrandingImageSpec,
  getCenterCropRect,
  getLogoFitLayout,
  validateBrandingImageDimensions
} from '../../utils/brandingImage';

describe('identidade: tamanho e proporção de logo e capa', () => {
  it('logo quadrada 512 e capa 1600 × 600 com mínimos claros', () => {
    expect(getBrandingImageSpec('logo').idealLabel).toContain('512 × 512');
    expect(getBrandingImageSpec('logo').idealLabel).toContain('1024 × 512');
    expect(getBrandingImageSpec('cover').idealLabel).toContain('1600 × 600');
    expect(getBrandingImageSpec('logo').helpText).toContain('sem corte');
    expect(getBrandingImageSpec('cover').helpText).toContain('centro');
  });

  it('rejeita imagem abaixo do mínimo com mensagem clara', () => {
    expect(() => validateBrandingImageDimensions('logo', 100, 100)).toThrow(/pelo menos 256 × 128/);
    expect(() => validateBrandingImageDimensions('logo', 1200, 400)).not.toThrow();
    expect(() => validateBrandingImageDimensions('cover', 800, 600)).toThrow(/pelo menos 1200 × 450/);
    expect(() => validateBrandingImageDimensions('logo', 512, 512)).not.toThrow();
    expect(() => validateBrandingImageDimensions('cover', 1600, 600)).not.toThrow();
  });

  it('logo larga preserva a proporção, sem fundo transparente nem corte', () => {
    expect(getLogoFitLayout(1200, 400)).toEqual({ width: 1024, height: 341 });
    expect(getLogoFitLayout(800, 400)).toEqual({ width: 800, height: 400 });
    expect(getLogoFitLayout(512, 512)).toEqual({ width: 512, height: 512 });
    expect(getLogoFitLayout(400, 800)).toEqual({ width: 256, height: 512 });
  });

  it('capa fora da proporção recorta pelo centro para 8:3', () => {
    const tall = getCenterCropRect(1600, 1200, 8 / 3);
    expect(tall).toEqual({ x: 0, y: 300, width: 1600, height: 600 });
    const wide = getCenterCropRect(2400, 600, 8 / 3);
    expect(wide).toEqual({ x: 400, y: 0, width: 1600, height: 600 });
    expect(getCenterCropRect(1600, 600, 8 / 3)).toEqual({ x: 0, y: 0, width: 1600, height: 600 });
  });

  it('mesma regra no onboarding e nas configurações, logo sempre inteira', () => {
    const onboarding = readFileSync('components/OwnerOnboardingIdentity.tsx', 'utf8');
    const settings = readFileSync('components/BarbershopBrandingSettings.tsx', 'utf8');
    const preview = readFileSync('components/BarbershopBrandingPreview.tsx', 'utf8');
    const header = readFileSync('components/public-booking/PublicBookingHeader.tsx', 'utf8');
    for (const source of [onboarding, settings]) {
      expect(source).toContain('prepareBrandingImage');
      expect(source).toContain("getBrandingImageSpec('logo').helpText");
      expect(source).toContain("getBrandingImageSpec('cover').helpText");
    }
    expect(preview).toContain('object-contain');
    expect(preview).toContain('Zona segura da capa');
    expect(preview).toContain('aspect-[8/3]');
    expect(header).toContain('aspect-[8/3]');
    expect(header).toContain('object-contain');
    expect(header).toContain('h-16');
    expect(header).toContain('max-w-[168px]');
    expect(header).toContain('sm:h-20');
    expect(header).toContain('sm:max-w-[220px]');
    expect(preview).toContain('h-20');
    expect(preview).toContain('max-w-[200px]');
    expect(settings).toContain('ui-branding-block');
    expect(settings).toContain('aria-label="Logo e capa"');
    expect(settings).toContain('aria-label="Dias e horários de funcionamento"');
    expect(settings).toContain('ui-branding-save');
    expect(settings).toContain('minmax(0,1.2fr)');
  });
});
