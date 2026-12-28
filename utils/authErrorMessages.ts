/**
 * Tradução dos erros de autenticação para mensagens claras em
 * português. O provedor devolve códigos e textos em inglês; a tela
 * nunca mostra esse texto cru nem o nome do provedor.
 */

export const EMAIL_NOT_CONFIRMED_MESSAGE =
  'Seu e-mail ainda não foi confirmado. Abra o link que enviamos para a sua caixa de entrada (confira também o spam) ou peça um novo e-mail de confirmação abaixo.';

export const AUTH_RATE_LIMIT_MESSAGE =
  'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.';

type AuthErrorLike = {
  code?: unknown;
  message?: unknown;
  status?: unknown;
};

const errorText = (error: unknown): string => {
  const like = (error ?? {}) as AuthErrorLike;
  return [like.code, like.message]
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
    .toLowerCase();
};

export const isEmailNotConfirmedError = (error: unknown): boolean => {
  const text = errorText(error);
  return text.includes('email_not_confirmed') || text.includes('email not confirmed');
};

export const getAuthErrorMessage = (error: unknown, fallback: string): string => {
  const like = (error ?? {}) as AuthErrorLike;
  const text = errorText(error);
  const status = typeof like.status === 'number' ? like.status : undefined;

  if (isEmailNotConfirmedError(error)) return EMAIL_NOT_CONFIRMED_MESSAGE;
  if (
    status === 429
    || text.includes('rate limit')
    || text.includes('rate_limit')
    || text.includes('too many requests')
    || text.includes('over_email_send_rate_limit')
    || text.includes('over_request_rate_limit')
  ) return AUTH_RATE_LIMIT_MESSAGE;
  if (text.includes('invalid login credentials') || text.includes('invalid_credentials')) {
    return 'E-mail ou senha incorretos. Confira e tente de novo.';
  }
  if (
    text.includes('user already registered')
    || text.includes('already been registered')
    || text.includes('user_already_exists')
    || text.includes('email_exists')
  ) return 'Já existe uma conta com este e-mail. Entre com sua senha ou use "Esqueci minha senha".';
  if (text.includes('weak_password') || text.includes('password is too weak')) {
    return 'Essa senha é fraca demais. Use uma senha mais longa, com letras e números.';
  }
  if (text.includes('password should be at least') || text.includes('password is too short')) {
    return 'A senha precisa ter no mínimo 8 caracteres.';
  }
  if (text.includes('password should be at most') || text.includes('password is too long')) {
    return 'A senha pode ter no máximo 72 caracteres.';
  }
  if (text.includes('same_password') || text.includes('different from the old password')) {
    return 'A nova senha precisa ser diferente da senha atual.';
  }
  if (
    text.includes('invalid email')
    || text.includes('email_address_invalid')
    || text.includes('unable to validate email')
  ) return 'Confira o e-mail: ele parece incompleto ou inválido.';
  if (text.includes('signup_disabled') || text.includes('signups not allowed')) {
    return 'O cadastro de novas contas está pausado no momento. Tente novamente mais tarde.';
  }
  if (text.includes('user not found') || text.includes('user_not_found')) {
    return 'E-mail ou senha incorretos. Confira e tente de novo.';
  }
  if (
    text.includes('session_not_found')
    || text.includes('refresh_token_not_found')
    || text.includes('invalid refresh token')
    || text.includes('auth session missing')
    || text.includes('jwt expired')
  ) return 'Sua sessão expirou. Entre novamente.';
  if (
    text.includes('failed to fetch')
    || text.includes('network')
    || text.includes('timeout')
    || text.includes('fetch')
  ) return 'Não foi possível conectar. Verifique sua internet e tente novamente.';
  return fallback;
};
