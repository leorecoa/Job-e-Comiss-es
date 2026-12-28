import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Mail } from 'lucide-react';
import { Button } from './ui';

/**
 * Botão de reenvio do e-mail de confirmação do cadastro, com espera
 * entre tentativas para não esbarrar no limite de envio do provedor.
 */
export const AuthResendConfirmation: React.FC<{
  email: string;
  onResend?: (email: string) => Promise<void>;
}> = ({ email, onResend }) => {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
  }, []);

  if (!onResend) return null;

  const handleResend = async () => {
    if (state === 'sending' || cooldown > 0) return;
    setState('sending');
    setMessage(null);
    try {
      await onResend(email.trim());
      setState('sent');
      setMessage('Enviamos um novo link de confirmação. Confira sua caixa de entrada e também o spam.');
      setCooldown(60);
      timerRef.current = window.setInterval(() => {
        setCooldown((current) => {
          if (current <= 1 && timerRef.current) {
            window.clearInterval(timerRef.current);
            timerRef.current = null;
            return 0;
          }
          return current - 1;
        });
      }, 1000);
    } catch (error) {
      setState('error');
      setMessage(error instanceof Error
        ? error.message
        : 'Não foi possível reenviar o e-mail de confirmação. Tente novamente em alguns minutos.');
    }
  };

  return (
    <div className="ui-auth-form">
      {message && (
        <div
          className={`ui-auth-alert ${state === 'sent' ? 'ui-auth-alert-success' : 'ui-auth-alert-error'}`}
          role={state === 'sent' ? 'status' : 'alert'}
        >
          {state === 'sent' ? <CheckCircle2 size={18} aria-hidden="true" /> : <Mail size={18} aria-hidden="true" />}
          <span>{message}</span>
        </div>
      )}
      <Button
        type="button"
        variant="secondary"
        size="lg"
        className="w-full"
        loading={state === 'sending'}
        disabled={state === 'sending' || cooldown > 0 || !email.trim()}
        onClick={() => void handleResend()}
      >
        {state === 'sending'
          ? 'Reenviando…'
          : cooldown > 0
            ? `Reenviar e-mail de confirmação (${cooldown}s)`
            : 'Reenviar e-mail de confirmação'}
      </Button>
    </div>
  );
};
