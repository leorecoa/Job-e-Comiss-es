import { useEffect } from 'react';

/**
 * Tela de abertura (splash): mantém a animação da marca visível por um
 * tempo mínimo curto após a navegação e então esconde e remove o elemento
 * #splash-screen. Com prefers-reduced-motion, esconde de imediato.
 */
const SPLASH_MIN_VISIBLE_MS = 1600;

export const useSplashScreen = () => {
  useEffect(() => {
    const splash = document.getElementById('splash-screen');
    if (!splash) return;

    let hidden = false;
    let removeTimeout: number | undefined;
    const hideSplash = () => {
      if (hidden) return;
      hidden = true;
      splash.classList.add('splash-hidden');
      removeTimeout = window.setTimeout(() => {
        splash.remove();
      }, 240);
    };

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const elapsedMs = typeof performance !== 'undefined' ? performance.now() : SPLASH_MIN_VISIBLE_MS;
    const delayMs = reducedMotion ? 0 : Math.max(0, SPLASH_MIN_VISIBLE_MS - elapsedMs);
    const hideTimeout = window.setTimeout(hideSplash, delayMs);

    return () => {
      window.clearTimeout(hideTimeout);
      if (removeTimeout !== undefined) window.clearTimeout(removeTimeout);
    };
  }, []);
};
