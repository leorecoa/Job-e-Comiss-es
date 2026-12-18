import { useEffect, useRef, useState } from 'react';


// Cloudflare Turnstile (Camada 2 anti-robô): script oficial carregado via CDN, sem dependência npm.
type TurnstileApi = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
};
declare global {
  interface Window { turnstile?: TurnstileApi }
}
export const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() || '';

/**
 * Widget do Cloudflare Turnstile (camada 2 anti-robô): só monta na etapa de
 * confirmação (bookingStep 3); ao voltar, o cleanup remove o widget e limpa
 * o token, e ao retornar ele é renderizado de novo. Sem site key configurada,
 * nada é carregado e o token fica vazio, como antes.
 */
export const useTurnstile = (bookingStep: number) => {
// Turnstile: token em estado; widget só existe se a site key estiver configurada.
const [turnstileToken, setTurnstileToken] = useState('');
const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
const turnstileWidgetIdRef = useRef<string | null>(null);
const resetTurnstile = () => {
  setTurnstileToken('');
  if (turnstileWidgetIdRef.current && window.turnstile) {
    try { window.turnstile.reset(turnstileWidgetIdRef.current); } catch { /* widget já removido */ }
  }
};
useEffect(() => {
  // O widget só existe na etapa de confirmação; ao voltar, o cleanup abaixo
  // remove o widget e limpa o token, e ao retornar ele é renderizado de novo.
  if (!TURNSTILE_SITE_KEY || bookingStep !== 3) return;
  let cancelled = false;
  const renderWidget = () => {
    if (cancelled || !turnstileContainerRef.current || !window.turnstile || turnstileWidgetIdRef.current) return;
    turnstileWidgetIdRef.current = window.turnstile.render(turnstileContainerRef.current, {
      sitekey: TURNSTILE_SITE_KEY,
      theme: 'auto',
      language: 'pt-BR',
      callback: (token: string) => setTurnstileToken(token),
      'expired-callback': () => setTurnstileToken(''),
      'error-callback': () => setTurnstileToken('')
    });
  };
  // O formulário só aparece depois de carregar a barbearia; tenta renderizar até o container existir.
  const retry = window.setInterval(() => {
    renderWidget();
    if (turnstileWidgetIdRef.current) window.clearInterval(retry);
  }, 500);
  if (window.turnstile) {
    renderWidget();
  } else {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = renderWidget;
    document.head.appendChild(script);
  }
  return () => {
    cancelled = true;
    window.clearInterval(retry);
    if (turnstileWidgetIdRef.current && window.turnstile) {
      try { window.turnstile.remove(turnstileWidgetIdRef.current); } catch { /* já removido */ }
      turnstileWidgetIdRef.current = null;
    }
    setTurnstileToken('');
  };
}, [bookingStep]);
  return { turnstileToken, turnstileContainerRef, resetTurnstile };
};
