import { useEffect } from 'react';

/**
 * Tela de abertura (splash): esconde e remove o elemento #splash-screen
 * logo após o primeiro frame, com tempo de reserva caso o frame demore.
 * Extraído do App.tsx sem mudança de comportamento (etapa 5 da quebra gradual).
 */
export const useSplashScreen = () => {
  useEffect(() => {
    const splash = document.getElementById('splash-screen');
    if (splash) {
      let hidden = false;
      const hideSplash = () => {
        if (hidden) return;
        hidden = true;
        splash.classList.add('splash-hidden');
        setTimeout(() => {
          splash.remove();
        }, 240);
      };

      const fallbackTimeout = window.setTimeout(hideSplash, 320);
      const firstFrame = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(hideSplash);
      });

      return () => {
        window.clearTimeout(fallbackTimeout);
        window.cancelAnimationFrame(firstFrame);
      };
    }
  }, []);
};
