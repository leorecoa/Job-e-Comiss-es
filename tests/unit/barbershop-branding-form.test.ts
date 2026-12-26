import { describe, expect, it } from 'vitest';
import {
  canManageBarbershopBranding,
  getBarbershopBrandingFormData,
  getBarbershopBrandingSaveInput,
  isBarbershopBrandingFormDirty,
  mergeBarbershopBrandingForm
} from '../../components/barbershopBrandingForm';
import { getInstagramError, normalizeInstagramUrl } from '../../utils/instagramHandle';
import type { Barbershop } from '../../types';

const shop = (overrides: Partial<Barbershop> = {}): Barbershop => ({
  id: 'shop-1',
  name: 'Barbearia Norte',
  slug: 'barbearia-norte',
  active: true,
  ...overrides
} as Barbershop);

describe('presença pública: edição não salva e permissão', () => {
  it('recarregar do servidor mantém campo editado e atualiza campo intacto', () => {
    const baseline = getBarbershopBrandingFormData(shop({ description: 'Antiga', address: 'Rua A' }));
    const current = { ...baseline, description: 'Editada e não salva' };
    const nextServer = getBarbershopBrandingFormData(shop({ description: 'Antiga', address: 'Rua B' }));

    const merged = mergeBarbershopBrandingForm(current, baseline, nextServer);

    expect(merged.description).toBe('Editada e não salva');
    expect(merged.address).toBe('Rua B');
    expect(isBarbershopBrandingFormDirty(merged, nextServer)).toBe(true);
  });

  it('sem edição, recarga substitui tudo e não fica suja', () => {
    const baseline = getBarbershopBrandingFormData(shop());
    const nextServer = getBarbershopBrandingFormData(shop({ name: 'Nome novo' }));

    const merged = mergeBarbershopBrandingForm(baseline, baseline, nextServer);

    expect(merged).toEqual(nextServer);
    expect(isBarbershopBrandingFormDirty(merged, nextServer)).toBe(false);
  });

  it('horário de funcionamento editado também é preservado', () => {
    const baseline = getBarbershopBrandingFormData(shop());
    const current = {
      ...baseline,
      businessHours: {
        ...baseline.businessHours,
        monday: { ...baseline.businessHours.monday, open: '07:00' }
      }
    };
    const nextServer = getBarbershopBrandingFormData(shop({ name: 'Outro nome' }));

    const merged = mergeBarbershopBrandingForm(current, baseline, nextServer);

    expect(merged.businessHours.monday.open).toBe('07:00');
    expect(merged.name).toBe('Outro nome');
  });

  it('permissão é fail-closed: só dono confirmado edita', () => {
    expect(canManageBarbershopBranding('owner')).toBe(true);
    expect(canManageBarbershopBranding('barber')).toBe(false);
    expect(canManageBarbershopBranding(null)).toBe(false);
    expect(canManageBarbershopBranding(undefined)).toBe(false);
  });
});

describe('instagram com formato guiado', () => {
  it.each([
    ['@barbearia.norte', 'https://www.instagram.com/barbearia.norte'],
    ['barbearia_norte', 'https://www.instagram.com/barbearia_norte'],
    ['instagram.com/barbearia', 'https://www.instagram.com/barbearia'],
    ['www.instagram.com/barbearia/', 'https://www.instagram.com/barbearia'],
    ['https://www.instagram.com/barbearia/?hl=pt-br', 'https://www.instagram.com/barbearia'],
    ['  @Barbearia  ', 'https://www.instagram.com/Barbearia'],
    ['', '']
  ])('normaliza %s', (input, expected) => {
    expect(normalizeInstagramUrl(input)).toBe(expected);
    expect(getInstagramError(input)).toBeNull();
  });

  it.each([
    '@',
    '@.barbearia',
    'barbearia.',
    'barbearia..norte',
    'barbearia norte',
    'https://example.com/barbearia',
    'instagram.com/',
    'instagram.com/barbearia/fotos',
    '@barbearia/fotos',
    'leo-do-leo'
  ])('recusa %s com erro claro', (input) => {
    expect(normalizeInstagramUrl(input)).toBeNull();
    expect(getInstagramError(input)).toContain('@usuario');
  });

  it('salvar grava a URL normalizada', () => {
    const form = { ...getBarbershopBrandingFormData(shop()), instagramUrl: '@barbearia.norte' };
    expect(getBarbershopBrandingSaveInput(form).instagramUrl)
      .toBe('https://www.instagram.com/barbearia.norte');
  });
});
