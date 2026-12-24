import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LandingPage } from '../../components/LandingPage';
import {
  getPublicAuthInitialMode,
  shouldShowLandingPage
} from '../../utils/publicRoutes';

describe('public landing page', () => {
  it('presents the product, real plans and public entry points', () => {
    const html = renderToStaticMarkup(<LandingPage />);

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('Chega de fechar o mês no caderno.');
    expect(html).toContain('SISTEMA OPERACIONAL PARA BARBEARIAS');
    expect(html).toContain('href="/cadastro"');
    expect(html).toContain('href="/entrar"');
    expect(html).toContain('href="/book"');
    expect(html).toContain('R$ 49,90');
    expect(html).toContain('R$ 79,90');
    expect(html).toContain('14 dias grátis');
    expect(html).toContain('dados fictícios');
    expect(html).toContain('href="/privacidade"');
    expect(html).toContain('href="/excluir-conta"');
    expect(html).not.toContain('leorecoa2@gmail.com');
  });

  it('shows only for an unauthenticated visitor at the root', () => {
    const base = {
      pathname: '/',
      search: '',
      hash: '',
      internalAuthView: 'auth' as const,
      isPlayStoreAppSession: false
    };

    expect(shouldShowLandingPage(base)).toBe(true);
    expect(shouldShowLandingPage({
      ...base,
      search: '?origem=app-android',
      isPlayStoreAppSession: true
    })).toBe(false);
    expect(shouldShowLandingPage({
      ...base,
      internalAuthView: 'owner-dashboard'
    })).toBe(false);
    expect(shouldShowLandingPage({
      ...base,
      internalAuthView: 'loading'
    })).toBe(false);
    expect(shouldShowLandingPage({ ...base, pathname: '/entrar' })).toBe(false);
    expect(shouldShowLandingPage({
      ...base,
      hash: '#access_token=token&type=signup'
    })).toBe(false);
  });

  it('opens signup only on the public registration route', () => {
    expect(getPublicAuthInitialMode('/cadastro')).toBe('signup');
    expect(getPublicAuthInitialMode('/entrar')).toBe('signin');
    expect(getPublicAuthInitialMode('/')).toBe('signin');
  });
});
