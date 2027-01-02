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
    expect(html).toContain('href="#planos"');
    expect(html).toContain('R$ 59,90');
    expect(html).toContain('R$ 599,00/ano');
    expect(html).toContain('R$ 89,90');
    expect(html).toContain('R$ 899,00/ano');
    expect(html).toContain('R$ 129,90');
    expect(html).toContain('R$ 1.299,00/ano');
    expect(html).toContain('Rede');
    expect(html).toContain('Falar com a gente');
    expect(html).toContain('Preço de fundador');
    expect(html).toContain('R$ 49,90/mês ou R$ 499,00/ano');
    expect(html).toContain('Cancelar perde');
    expect(html).toContain('sem selos de fidelidade, Google Wallet e avaliações do Google');
    expect(html).toContain('PLANOS E TESTE GRÁTIS');
    expect(html).toContain('14 dias grátis para testar.');
    expect(html).not.toContain('depois do piloto');
    expect(html).not.toContain('Grátis durante o piloto');
    expect(html).toContain('6+ barbeiros');
    expect(html).toContain('mailto:suporte@jobecomissoes.com.br');
    expect(html).toContain('Preciso instalar algo?');
    expect(html).toContain('Consigo cancelar quando quiser?');
    expect(html).toContain('O cliente precisa instalar aplicativo?');
    expect(html).toContain('Como funcionam os selos de fidelidade?');
    expect(html).toContain('Tem contrato de fidelidade?');
    expect(html.match(/landing-faq-number/g)).toHaveLength(8);
    expect(html).not.toContain('cobrança recorrente está em');
    expect(html).not.toContain('wa.me');
    expect(html).toContain('dados fictícios');
    expect(html).toContain('href="/privacidade"');
    expect(html).toContain('href="/excluir-conta"');
    expect(html).not.toContain('leorecoa2@gmail.com');
    expect(html).toContain('14 dias grátis');
  });

  it('presents an interactive hero with demo badge and owner panel tabs', () => {
    const html = renderToStaticMarkup(<LandingPage />);

    expect(html).toContain('14 dias grátis no plano Essencial');
    expect(html).not.toContain('DEMO · dados fictícios');
    expect(html).toContain('DEMO');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('Painel do dono');
    expect(html).toContain('Agenda');
    expect(html).toContain('Comissões');
    // Hero compacto com números próprios; painel completo uma vez só.
    expect(html).toContain('Faturamento do dia');
    expect(html).toContain('R$ 860');
    expect(html.match(/R\$ 1\.240/g)).toHaveLength(1);
    expect(html).not.toContain('23 DEZ');
    expect(html).toContain('HOJE ·');
    expect(html).toContain('R$ 1.240');
    expect(html).toContain('R$ 512');
    expect(html).toContain('R$ 728');
    expect(html).toContain('R$ 150');
    expect(html).toContain(
      'Telas do produto com dados fictícios de demonstração.'
    );
    // Sem portão: a demonstração já vem montada, na primeira etapa do
    // fluxo, com botão para avançar dentro do celular.
    expect(html).not.toContain('Testar o agendamento');
    expect(html).toContain('Ver planos');
    expect(html).toContain('Escolha o serviço');
    expect(html).toContain('Continuar');
    expect(html).not.toContain('Confirmar agendamento');
    expect(html).toContain('Recarregar');
  });

  it('presents loyalty stamps, Google reviews and email confirmation honestly', () => {
    const html = renderToStaticMarkup(<LandingPage />);

    expect(html).toContain('Em operação');
    expect(html).toContain('Sistema em produção');
    expect(html).toContain('Google Wallet no Android e link no iPhone');
    expect(html).toContain('Dados de cada barbearia separados');
    expect(html).toContain('Google Wallet · Android');
    expect(html).toContain('Link · iPhone');
    expect(html).toContain('Agendar horário');
    expect(html).toContain('CLIENTE QUE VOLTA');
    expect(html).toContain('Selos de fidelidade');
    expect(html).toContain('7 de 10');
    expect(html).toContain('Faltam 3 selos para o corte grátis.');
    expect(html).toContain('Google Wallet');
    expect(html).toContain('salva o cartão na Google Wallet');
    expect(html).toContain('saldo atualiza a cada selo lançado');
    expect(html).toContain('guarda o link');
    expect(html).toContain('Avaliações do Google');
    expect(html).toContain('Ver avaliações no Google');
    expect(html).toContain('não inventa');
    expect(html).toContain('Confirmação por e-mail');
    expect(html).toContain('Horário confirmado');
    expect(html).toContain('TELAS DE DEMONSTRAÇÃO · DADOS FICTÍCIOS');
    expect(html).toContain('Selos de fidelidade e Google Wallet');
    expect(html).toContain('Avaliações do Google no agendamento');
    // Confirmação é por e-mail; WhatsApp é fila manual, sem promessa
    // de envio automático na vitrine.
    expect(html).not.toContain('confirmação no WhatsApp');
    expect(html).toContain('Confirmação por e-mail');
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
    expect(html).toContain('14 dias grátis no plano Essencial');
    expect(html).toContain('14 dias grátis');
  });

  it('renders the embedded demo card without page chrome', () => {
    const html = renderToStaticMarkup(<LandingBookingDemo embedded />);

    expect(html).toContain('Escolha o serviço');
    expect(html).toContain('Barbearia Norte');
    expect(html).not.toContain('Assim seu cliente agenda sozinho.');
    expect(html).not.toContain('Voltar ao início');
  });

  it('starts the embedded demo at step one with a way to advance', () => {
    const html = renderToStaticMarkup(<LandingBookingDemo embedded />);

    expect(html).toContain('Escolha o serviço');
    expect(html).toContain('Corte + barba');
    expect(html).toContain('R$ 70,00');
    expect(html).toContain('Continuar');
    expect(html).not.toContain('Confirmar agendamento');
    expect(html).not.toContain('Escolha o profissional');
  });
});

