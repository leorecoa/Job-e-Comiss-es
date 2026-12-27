import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  getBrandingImageSpec,
  getCenterCropRect,
  getLogoFitLayout,
  validateBrandingImageDimensions
} from '../../utils/brandingImage';
import { getBarbershopBrandingImagePath } from '../../services/barbershopRepository';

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
    const cover = readFileSync('components/public-booking/PublicBookingUi.tsx', 'utf8');
    for (const source of [onboarding, settings]) {
      expect(source).toContain('prepareBrandingImage');
      expect(source).toContain("getBrandingImageSpec('logo').helpText");
      expect(source).toContain("getBrandingImageSpec('cover').helpText");
    }
    expect(preview).toContain('object-contain');
    expect(preview).toContain('Zona segura da capa');
    expect(preview).toContain('aspect-[8/3]');
    expect(cover).toContain('aspect-[8/3]');
    expect(header).toContain('PublicBookingCover');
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

  it('cada imagem substituída ganha endereço novo, sem depender de cache', () => {
    const first = getBarbershopBrandingImagePath('shop-1', 'logo', 'png', 'versao1');
    const second = getBarbershopBrandingImagePath('shop-1', 'logo', 'png', 'versao2');
    expect(first).toBe('shop-1/logo-versao1.png');
    expect(second).toBe('shop-1/logo-versao2.png');
    expect(second).not.toBe(first);
    // Sem versão informada, dois envios seguidos também não repetem o caminho.
    const uploads = new Set(
      Array.from({ length: 20 }, () => getBarbershopBrandingImagePath('shop-1', 'cover', 'png'))
    );
    expect(uploads.size).toBe(20);
    for (const path of uploads) expect(path).toMatch(/^shop-1\/cover-.+\.png$/);
  });

  it('um botão por imagem, estado visível e salvar junto aos quadros', () => {
    const settings = readFileSync('components/BarbershopBrandingSettings.tsx', 'utf8');
    const preview = readFileSync('components/BarbershopBrandingPreview.tsx', 'utf8');
    const css = readFileSync('styles.css', 'utf8');
    expect(preview).toContain("'Escolher logo'");
    expect(preview).toContain("'Escolher capa'");
    expect(preview).toContain("pending: 'Falta salvar'");
    expect(preview).toContain("published: 'Publicada'");
    // O quadro não é mais um <label> clicável: só o botão abre o seletor.
    expect(preview).not.toContain('<label className="ui-branding-upload');
    expect(preview).toContain('inputRef.current?.click()');
    // Salvar fica no quadro de logo e capa, antes dos dados da página.
    expect(settings.indexOf('Salvar aparência')).toBeGreaterThan(settings.indexOf('aria-label="Logo e capa"'));
    expect(settings.indexOf('Salvar aparência')).toBeLessThan(settings.indexOf('aria-label="Dados da página"'));
    expect(settings.match(/Salvar aparência/g)).toHaveLength(1);
    // URL manual fora do caminho principal, em área recolhida própria.
    expect(settings).toContain('Endereço manual das imagens (alternativa)');
    expect(settings.indexOf('URL da logo')).toBeLessThan(settings.indexOf('aria-label="Dados da página"'));
    // Respiro único das seções da Gestão.
    expect(css).toContain('--settings-section-padding');
    expect(css).toContain('.ui-settings-group > div > .ui-surface');
  });
});
