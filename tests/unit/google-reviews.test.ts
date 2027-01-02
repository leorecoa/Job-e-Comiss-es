import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GoogleReviewsSettings } from '../../components/GoogleReviewsSettings';
import {
  getGoogleReviewsError,
  normalizeGoogleReviewsUrl,
  resolveGoogleReviewsUrl
} from '../../utils/googleReviews';
import { getPublicBookingBranding, getPublicBookingContactLinks } from '../../utils/publicBookingBranding';
import type { AppSettings, Barbershop } from '../../types';

const shop = (patch: Partial<Barbershop>): Barbershop => ({
  id: 'shop-1', name: 'Barbearia Teste', slug: 'barbearia-teste', active: true, ...patch
});

describe('link de avaliações do Google', () => {
  it('aceita apenas domínios oficiais do Google em https', () => {
    expect(normalizeGoogleReviewsUrl('https://g.page/r/abc/review')).toBe('https://g.page/r/abc/review');
    expect(normalizeGoogleReviewsUrl('https://maps.app.goo.gl/abc')).toBe('https://maps.app.goo.gl/abc');
    expect(normalizeGoogleReviewsUrl('https://www.google.com/maps/place/x')).toContain('google.com/maps');
    expect(normalizeGoogleReviewsUrl('https://exemplo.com/avaliacoes')).toBeNull();
    expect(normalizeGoogleReviewsUrl('http://g.page/r/abc')).toBeNull();
    expect(normalizeGoogleReviewsUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeGoogleReviewsUrl('https://g.page@exemplo.com/')).toBeNull();
    expect(getGoogleReviewsError('')).toBeNull();
    expect(getGoogleReviewsError('https://exemplo.com')).toContain('link oficial');
  });

  it('só expõe no book quando ligado e válido', () => {
    expect(resolveGoogleReviewsUrl(false, 'https://g.page/r/abc')).toBeNull();
    expect(resolveGoogleReviewsUrl(true, null)).toBeNull();
    expect(resolveGoogleReviewsUrl(true, 'https://exemplo.com')).toBeNull();
    expect(resolveGoogleReviewsUrl(true, 'https://g.page/r/abc')).toBe('https://g.page/r/abc');
  });

  it('contato público carrega o link apenas opt-in', () => {
    const settings = {} as AppSettings;
    const off = getPublicBookingContactLinks(getPublicBookingBranding(
      shop({ googleReviewsUrl: 'https://g.page/r/abc', googleReviewsEnabled: false }), settings, 'barbearia-teste'
    ));
    expect(off.googleReviews).toBeNull();
    const on = getPublicBookingContactLinks(getPublicBookingBranding(
      shop({ googleReviewsUrl: 'https://g.page/r/abc', googleReviewsEnabled: true }), settings, 'barbearia-teste'
    ));
    expect(on.googleReviews).toBe('https://g.page/r/abc');
  });

  it('contrato visual: botões na identidade, sem nota inventada nem fundo bege', () => {
    const header = readFileSync('components/public-booking/PublicBookingHeader.tsx', 'utf8');
    const states = readFileSync('components/public-booking/PublicBookingStates.tsx', 'utf8');
    const settings = readFileSync('components/GoogleReviewsSettings.tsx', 'utf8');
    expect(header).toContain('Ver avaliações no Google');
    expect(states).toContain('Avaliar no Google');
    expect(settings).toContain('Mostrar na página de agendamento');
    expect(settings).toContain('Prévia');
    for (const source of [header, states, settings]) {
      expect(source).not.toMatch(/4[.,]9|212 avaliações|surface-muted/);
    }
  });

  it('fora do plano guarda o link, bloqueia ligar e não mostra prévia', () => {
    const html = renderToStaticMarkup(React.createElement(GoogleReviewsSettings, {
      barbershop: shop({
        googleReviewsUrl: 'https://g.page/r/abc/review',
        googleReviewsEnabled: false
      }),
      featureAllowed: false
    }));
    expect(html).toContain('planos Equipe e Rede');
    expect(html).toContain('sem apagar nada');
    expect(html).toContain('https://g.page/r/abc/review');
    expect(html).not.toContain('Ver avaliações no Google</a>');
  });
});
