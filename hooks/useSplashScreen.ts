import { useEffect } from 'react';

/**
 * Tela de abertura (splash): na primeira abertura da sessão, mantém a
 * animação da marca visível até a formação do nome e o brilho final concluírem; nas navegações e
 * recarregamentos seguintes da mesma sessão, esconde de imediato para não
 * atrasar o uso. Com prefers-reduced-motion, esconde de imediato.
 */
const SPLASH_MIN_VISIBLE_MS = 2600;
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
    // Armazenamento indisponível: o splash apenas volta a aparecer.
  }
};

export const useSplashScreen = () => {
  useEffect(() => {
    const splash = document.getElementById('splash-screen');
    if (!splash) return;
    if (document.documentElement.classList.contains('landing-no-splash')) {
      splash.remove();
      return;
    }

    let hidden = false;
    let removeTimeout: number | undefined;
    const hideSplash = () => {
      if (hidden) return;
      hidden = true;
      markSplashShown();
      splash.classList.add('splash-hidden');
      removeTimeout = window.setTimeout(() => {
        splash.remove();
      }, 240);
    };

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const alreadyShown = splashAlreadyShown();
    const elapsedMs = typeof performance !== 'undefined' ? performance.now() : SPLASH_MIN_VISIBLE_MS;
    const delayMs = reducedMotion || alreadyShown
      ? 0
      : Math.max(0, SPLASH_MIN_VISIBLE_MS - elapsedMs);
    const hideTimeout = window.setTimeout(hideSplash, delayMs);

    return () => {
      window.clearTimeout(hideTimeout);
      if (removeTimeout !== undefined) window.clearTimeout(removeTimeout);
    };
  }, []);
};
