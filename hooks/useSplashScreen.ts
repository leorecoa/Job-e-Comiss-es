import { useEffect } from 'react';

/**
 * Tela de abertura (splash): mantém a animação da marca visível por um
 * tempo mínimo para a formação do nome concluir, depois esconde e remove
 * o elemento #splash-screen. Com movimento reduzido, esconde de imediato.
 */
const SPLASH_MIN_MS = 2000;

export const useSplashScreen = () => {
  useEffect(() => {
    const splash = document.getElementById('splash-screen');
    if (!splash) return;

    let hidden = false;
    const hideSplash = () => {
      if (hidden) return;
      hidden = true;
      splash.classList.add('splash-hidden');
      setTimeout(() => {
        splash.remove();
      }, 240);
    };

    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    const minTimeout = window.setTimeout(
      hideSplash,
      reducedMotion ? 320 : SPLASH_MIN_MS,
    );

    return () => {
      window.clearTimeout(minTimeout);
    };
  }, []);
};
