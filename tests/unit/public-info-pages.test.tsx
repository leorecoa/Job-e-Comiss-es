import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PrivacyPolicyPage } from '../../components/PrivacyPolicyPage';
import { AccountDeletionPage } from '../../components/AccountDeletionPage';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock('../../src/app/publicInfoBootstrap');
  vi.doUnmock('../../src/app/bootstrap');
  vi.doUnmock('../../src/app/commercialBootstrap');
});

describe('páginas públicas de privacidade e exclusão', () => {
  it('privacidade renderiza sem login e cobre a coleta real', () => {
    const html = renderToStaticMarkup(<PrivacyPolicyPage />);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('Política de privacidade');
    for (const term of [
      'Conta de acesso',
      'Clientes e agendamentos',
      'comissões',
      'vales',
      'Asaas',
      'ambiente de produção do provedor',
      'cobrança real continua desligada',
      'Fila de mensagens',
      'Acesso da equipe de suporte',
      'Turnstile',
      'Sentry',
      'Resend',
      'Supabase',
      'Vercel',
      'Lei Geral de Proteção de Dados',
      'href="/excluir-conta"'
    ]) {
      expect(html).toContain(term);
    }
    // Nenhum e-mail inventado de atendimento; o canal é o publicado.
    expect(html).not.toMatch(/mailto:|contato@|suporte@/);
    expect(html).toContain('https://wa.me/5581989064910');
    expect(html).toContain('não recebem respostas');
  });

  it('exclusão pública explica caminho, canal, retenção e prazo', () => {
    const html = renderToStaticMarkup(<AccountDeletionPage />);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('Excluir conta');
    for (const term of [
      'Gestão → Conta',
      'painel do barbeiro',
      'digite EXCLUIR',
      '15 dias',
      'apagado ou anonimizado',
      'sem identificação',
      'obrigações fiscais e',
      'assinatura ativa',
      'href="/privacidade"'
    ]) {
      expect(html).toContain(term);
    }
    expect(html).not.toMatch(/mailto:|contato@|suporte@/);
    expect(html).toContain('https://wa.me/5581989064910');
    expect(html).toContain('Nunca pedimos sua senha');
  });

  it.each(['/privacidade', '/privacidade/', '/excluir-conta', '/excluir-conta/'])(
    'rota %s monta a página pública sem inicializar o painel',
    async (pathname) => {
      vi.resetModules();
      const mount = vi.fn();
      const operationalImport = vi.fn(() => {
        throw new Error('Operational bootstrap must not load');
      });
      vi.stubGlobal('window', { location: { pathname } });
      vi.doMock('../../src/app/publicInfoBootstrap', () => ({
        mountPublicInfoPage: mount
      }));
      vi.doMock('../../src/app/bootstrap', operationalImport);
      vi.doMock('../../src/app/commercialBootstrap', operationalImport);
      await import('../../index');
      await vi.waitFor(() => expect(mount).toHaveBeenCalledOnce());
      expect(mount).toHaveBeenCalledWith(pathname);
      expect(operationalImport).not.toHaveBeenCalled();
    }
  );
});
