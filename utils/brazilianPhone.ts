/**
 * Telefone/WhatsApp brasileiro compartilhado entre o cadastro da barbearia
 * (etapa C) e o agendamento público (etapa D): mesma máscara, mesma mensagem.
 */

export const BRAZILIAN_WHATSAPP_ERROR = 'Confira o WhatsApp: use DDD + número, como (81) 99999-9999.';

/** Dígitos locais (DDD + número), removendo o código do Brasil (55) quando presente. */
export const getBrazilianLocalDigits = (value: string): string => {
  const digits = (value || '').replace(/\D/g, '');
  return digits.length > 11 && digits.startsWith('55') ? digits.slice(2) : digits;
};

/** Máscara brasileira progressiva: (81) 99999-9999 (ou (81) 3333-4444 no fixo). */
export const formatBrazilianWhatsApp = (value: string): string => {
  const digits = getBrazilianLocalDigits(value).slice(0, 11);
  if (!digits) return '';
  if (digits.length <= 2) return `(${digits}`;

  const areaCode = digits.slice(0, 2);
  const number = digits.slice(2);
  // Celular começa com 9 e quebra depois de 5 dígitos; fixo, depois de 4.
  const splitAt = number.startsWith('9') ? 5 : 4;
  if (number.length <= splitAt) return `(${areaCode}) ${number}`;
  return `(${areaCode}) ${number.slice(0, splitAt)}-${number.slice(splitAt)}`;
};

/** Erro amigável do WhatsApp, ou null quando está vazio (opcional) ou válido. */
export const getBrazilianWhatsAppError = (value: string): string | null => {
  const digits = getBrazilianLocalDigits(value);
  if (!digits) return null;
  if (digits.length !== 10 && digits.length !== 11) return BRAZILIAN_WHATSAPP_ERROR;
  if (!/^[1-9][0-9]/.test(digits)) return BRAZILIAN_WHATSAPP_ERROR;
  if (digits.length === 11 && digits[2] !== '9') return BRAZILIAN_WHATSAPP_ERROR;
  return null;
};

/**
 * Normalização gravada no banco para o WhatsApp da barbearia: só dígitos com
 * o código do Brasil (55), formato que os links wa.me esperam.
 */
export const normalizeBrazilianWhatsApp = (value: string): string => {
  if (getBrazilianWhatsAppError(value)) throw new Error(BRAZILIAN_WHATSAPP_ERROR);
  const digits = getBrazilianLocalDigits(value);
  return digits ? `55${digits}` : '';
};

/**
 * Link wa.me a partir de qualquer formato salvo: nacional de 10/11 dígitos
 * ganha o código do Brasil (55) na leitura, número já internacional não
 * duplica o código e valor vazio ou inválido não gera link.
 */
export const getBrazilianWhatsAppUrl = (
  value: string | null | undefined,
  text?: string
): string | null => {
  if (!value || getBrazilianWhatsAppError(value)) return null;
  const digits = normalizeBrazilianWhatsApp(value);
  if (!digits) return null;
  return text
    ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/${digits}`;
};

/**
 * Normalização para gravação sem travar telas que não editam o número:
 * válido grava com o código do Brasil (55); legado inválido é preservado
 * para a tela de presença pedir a correção, sem bloquear outro salvamento.
 */
export const normalizeBrazilianWhatsAppForSave = (value: string): string => (
  getBrazilianWhatsAppError(value) ? value.trim() : normalizeBrazilianWhatsApp(value)
);
