import { useEffect, useRef } from 'react';

/**
 * Abertura do aplicativo: um gesto só, sem texto. O monograma oficial
 * surge e a tesoura fecha exatamente uma vez (animação no index.html,
 * 180ms + 150ms); a cortina — duas metades com costura de 1px — só abre
 * quando o aplicativo está pronto, nunca por tempo cego: se o
 * carregamento demorar mais, a cortina espera fechada. Com o aplicativo
 * pronto de imediato, o gesto inteiro dura cerca de 550ms (330ms de
 * surgimento e fechamento da tesoura + 220ms de abertura da cortina).
 * Nas aberturas seguintes da mesma sessão e com prefers-reduced-motion,
 * a abertura some de imediato para não atrasar o uso.
 */
const SPLASH_GESTURE_MS = 330;
const SPLASH_CURTAIN_MS = 240;
const SPLASH_SESSION_KEY = 'job-splash-shown';

const splashAlreadyShown = (): boolean => {
  try {
    return Boolean(window.sessionStorage.getItem(SPLASH_SESSION_KEY));
  } catch {
    return false;
  }
};

const markSplashShown = () => {
  try {
    window.sessionStorage.setItem(SPLASH_SESSION_KEY, '1');
  } catch {
    // Armazenamento indisponível: a abertura apenas volta a aparecer.
  }
};

export const useSplashScreen = (isAppReady: boolean) => {
  const openingRef = useRef(false);

  useEffect(() => {
    const splash = document.getElementById('splash-screen');
    if (!splash || openingRef.current) return;
    if (document.documentElement.classList.contains('landing-no-splash')) {
      splash.remove();
      return;
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || splashAlreadyShown()) {
      openingRef.current = true;
      markSplashShown();
      splash.remove();
      return;
    }

    // Sem o aplicativo pronto, a cortina fica fechada: nenhum prazo
    // abre a abertura por cima de uma tela ainda carregando.
    if (!isAppReady) return;

    const elapsedMs = typeof performance !== 'undefined' ? performance.now() : SPLASH_GESTURE_MS;
    const delayMs = Math.max(0, SPLASH_GESTURE_MS - elapsedMs);
    const openTimeout = window.setTimeout(() => {
      if (openingRef.current) return;
      openingRef.current = true;
      markSplashShown();
      splash.classList.add('splash-opening');
      // A remoção não é cancelada pela limpeza do efeito: se o estado de
      // prontidão oscilar durante a abertura, a cortina aberta ainda sai
      // do documento ao fim da transição.
      window.setTimeout(() => {
        splash.remove();
      }, SPLASH_CURTAIN_MS);
    }, delayMs);

    return () => {
      window.clearTimeout(openTimeout);
    };
  }, [isAppReady]);
};
