import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LandingPage } from '../../components/LandingPage';
import { LandingBookingDemo } from '../../components/LandingBookingDemo';
import {
  getPublicAuthInitialMode,
  getSignupBackHref,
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
    expect(html).toContain('PILOTO DE LANÇAMENTO');
    expect(html).toContain('Grátis durante o piloto.');
    expect(html).toContain('depois do piloto');
    expect(html).toContain('6+ barbeiros');
    expect(html).toContain('mailto:suporte@jobecomissoes.com.br');
    expect(html).toContain('Preciso instalar algo?');
    expect(html).toContain('Consigo cancelar quando quiser?');
    expect(html).not.toContain('cobrança recorrente está em');
    expect(html).not.toContain('wa.me');
    expect(html).toContain('dados fictícios');
    expect(html).toContain('href="/privacidade"');
    expect(html).toContain('href="/excluir-conta"');
    expect(html).not.toContain('leorecoa2@gmail.com');
    expect(html).not.toContain('14 dias grátis');
  });

  it('presents an interactive hero with demo badge and owner panel tabs', () => {
    const html = renderToStaticMarkup(<LandingPage />);

    expect(html).toContain('Grátis durante o piloto');
    expect(html).not.toContain('DEMO · dados fictícios');
    expect(html).toContain('DEMO');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('Painel do dono');
    expect(html).toContain('Agenda');
    expect(html).toContain('Comissões');
    expect(html).toContain('R$ 1.240');
    expect(html).toContain('R$ 512');
    expect(html).toContain('R$ 728');
    expect(html).toContain('R$ 150');
    expect(html).toContain(
      'Telas do produto com dados fictícios de demonstração.'
    );
    // Sem portão: a demonstração já vem montada, toda na primeira tela.
    expect(html).not.toContain('Testar o agendamento');
    expect(html).toContain('Testar agendamento público');
    expect(html).toContain('Escolha o serviço');
    expect(html).toContain('Escolha o dia');
    expect(html).toContain('Escolha o horário');
    expect(html).toContain('Confirmar agendamento');
    expect(html).toContain('Recarregar');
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

  it('returns from public signup to the landing, not to login', () => {
    expect(getSignupBackHref('/cadastro')).toBe('/');
    expect(getSignupBackHref('/entrar')).toBeUndefined();
    expect(getSignupBackHref('/')).toBeUndefined();
  });

  it('renders a fictional booking demo with no real reservation', () => {
    const html = renderToStaticMarkup(<LandingBookingDemo />);

    expect(html).toContain('Assim seu cliente agenda sozinho.');
    expect(html).toContain('DEMONSTRAÇÃO');
    expect(html).toContain('DADOS FICTÍCIOS');
    expect(html).toContain('nenhum horário é reservado de verdade');
    expect(html).toContain('Escolha o serviço');
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/cadastro"');
    expect(html).not.toContain('expirou');
    expect(html).toContain('Grátis durante o piloto');
    expect(html).not.toContain('14 dias grátis');
  });

  it('renders the embedded demo card without page chrome', () => {
    const html = renderToStaticMarkup(<LandingBookingDemo embedded />);

    expect(html).toContain('Escolha o serviço');
    expect(html).toContain('Barbearia Norte');
    expect(html).not.toContain('Assim seu cliente agenda sozinho.');
    expect(html).not.toContain('Voltar ao início');
  });

  it('shows the whole embedded demo on the first screen, no steps to advance', () => {
    const html = renderToStaticMarkup(<LandingBookingDemo embedded />);

    expect(html).toContain('Corte + barba');
    expect(html).toContain('R$ 70,00');
    expect(html).toContain('Escolha o dia');
    expect(html).toContain('Escolha o horário');
    expect(html).toContain('09:45');
    expect(html).toContain('Confirmar agendamento');
    expect(html).not.toContain('Continuar');
  });
});
