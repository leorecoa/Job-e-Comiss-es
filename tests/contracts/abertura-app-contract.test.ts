import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

/** Executa o guard de rotas com uma janela falsa e diz se a abertura some. */
const aberturaSuprimida = (url: string): boolean => {
  const parsed = new URL(url, 'https://exemplo.test');
  const classes = new Set<string>();
  const fakeWindow = {
    location: { pathname: parsed.pathname, search: parsed.search, hash: parsed.hash },
    document: undefined as unknown,
  };
  const fakeDocument = {
    documentElement: { classList: { add: (name: string) => classes.add(name) } },
  };
  const run = new Function('window', 'document', read('public/splash-route-guard.js'));
  run({ ...fakeWindow, document: fakeDocument }, fakeDocument);
  return classes.has('landing-no-splash');
};

describe('abertura do aplicativo', () => {
  it('não exibe a abertura nas rotas públicas', () => {
    for (const route of ['/', '/selos/token-do-cliente', '/book/barbearia-exemplo', '/book', '/agendar']) {
      expect(aberturaSuprimida(route), route).toBe(true);
    }
  });

  it('exibe a abertura nas rotas do aplicativo, no Android e no retorno de autenticação', () => {
    for (const route of [
      '/entrar',
      '/cadastro',
      '/onboarding',
      '/admin',
      '/auth/callback',
      '/?origem=app-android',
      '/?error_code=otp_expired',
      '/#access_token=exemplo',
    ]) {
      expect(aberturaSuprimida(route), route).toBe(false);
    }
  });

  it('é um gesto só: monograma surge, tesoura fecha uma vez e a cortina abre em duas metades', () => {
    const indexHtml = read('index.html');
    expect(indexHtml).toContain('class="splash-curtain splash-curtain-top"');
    expect(indexHtml).toContain('class="splash-curtain splash-curtain-bottom"');
    expect(indexHtml).toContain('border-bottom: 1px solid #dcdcd8');
    expect(indexHtml).toContain('#splash-screen.splash-opening .splash-curtain-top');
    expect(indexHtml).toContain('transform: translateY(-100%)');
    expect(indexHtml).toContain('#splash-screen.splash-opening .splash-curtain-bottom');
    expect(indexHtml).toContain('transform: translateY(100%)');
    // Fundo claro neutro atual da página, nunca o papel quente antigo.
    expect(indexHtml).toContain('background: #f7f7f5');
    expect(indexHtml.toLowerCase()).not.toContain('#f3f1eb');
    // A tesoura fecha exatamente uma vez: uma animação por lâmina, sem repetição.
    expect(indexHtml.match(/animation: splash-close-/g)).toHaveLength(2);
    expect(indexHtml).not.toContain('splash-snip');
    expect(indexHtml).not.toMatch(/splash-close-[ab][^;]*\b(infinite|2)\b/);
  });

  it('não tem texto, letras animadas nem barra de carregamento', () => {
    const indexHtml = read('index.html');
    const splashMarkup = indexHtml.slice(
      indexHtml.indexOf('<div id="splash-screen"'),
      indexHtml.indexOf('<div id="root">'),
    );
    expect(splashMarkup).toContain('aria-hidden="true"');
    expect(splashMarkup.replace(/<[^>]+>/g, '').trim()).toBe('');
    for (const dead of ['splash-ghost', 'splash-caps', 'splash-tag', 'splash-bar', 'splash-foot', 'splash-letter', 'splash-load', 'splash-hidden', 'Carregando seu painel']) {
      expect(indexHtml, dead).not.toContain(dead);
    }
  });

  it('a cortina só abre com o aplicativo pronto e some de imediato com movimento reduzido', () => {
    const hook = read('hooks/useSplashScreen.ts');
    expect(hook).toContain('if (!isAppReady) return;');
    expect(hook).toContain("splash.classList.add('splash-opening')");
    expect(hook).toContain('const SPLASH_GESTURE_MS = 330;');
    expect(hook).not.toContain('2600');
    expect(hook).toContain("window.matchMedia('(prefers-reduced-motion: reduce)')");
    expect(read('index.html')).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?#splash-screen \{\s*display: none;/);
    expect(read('App.tsx')).toContain('useSplashScreen(!isAuthLoading)');
  });
});
