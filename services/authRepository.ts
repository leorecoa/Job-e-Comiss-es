
import { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

export type AppRole = 'owner' | 'barber';

/**
 * Regra de senha nova: mínimo de 8 caracteres no cadastro e na troca
 * (supabase/config.toml: minimum_password_length = 8; o mesmo valor
 * precisa estar na configuração de autenticação do projeto hospedado).
 * O mínimo não vale para entrar: quem já tem senha menor continua
 * acessando normalmente e só precisa de 8 ao trocar a senha.
 */
export const PASSWORD_MIN_LENGTH = 8;

/** Teto da senha nova: acima disso o provedor recusa ou corta a senha. */
export const PASSWORD_MAX_LENGTH = 72;

export const ACCOUNT_DEACTIVATED_MESSAGE =
  'Sua conta está desativada. Fale com o responsável pela barbearia para reativar seu acesso.';

export const ACCOUNT_ROLE_UNKNOWN_MESSAGE =
  'Não foi possível identificar o tipo da sua conta. Saia e entre novamente; se continuar, fale com o responsável pela barbearia.';

export const PROFILE_NOT_READY_MESSAGE =
  'Não foi possível carregar seu acesso. Entre novamente; se continuar, aguarde alguns instantes e tente outra vez.';

const AUTH_UNAVAILABLE_MESSAGE = 'O acesso não está configurado neste ambiente.';

/** Rota que recebe o link de recuperação de senha enviado por e-mail. */
export const RESET_PASSWORD_PATH = '/auth/reset-password';

export type AuthSession = {
  userId: string;
  email: string;
  role: AppRole;
  displayName: string;
  barbershopId?: string;
  barberId?: string;
};

export type ProfileRow = {
  id: string;
  display_name: string | null;
  role: AppRole | string;
  active?: boolean | null;
  barbershop_id: string | null;
  barber_id: string | null;
};

/** Papel desconhecido nunca vira dono: devolve null e o acesso é recusado. */
export const normalizeRole = (role: unknown): AppRole | null => {
  return role === 'owner' || role === 'barber' ? role : null;
};

/** Motivo de recusa do perfil gravado, ou null quando pode entrar. */
export const getProfileAccessError = (profile: ProfileRow | null | undefined): string | null => {
  if (!profile) return PROFILE_NOT_READY_MESSAGE;
  if (profile.active === false) return ACCOUNT_DEACTIVATED_MESSAGE;
  if (!normalizeRole(profile.role)) return ACCOUNT_ROLE_UNKNOWN_MESSAGE;
  return null;
};

export const mapAuthSession = (
  session: Session | null,
  profile?: ProfileRow | null
): AuthSession | null => {
  const user = session?.user;
  if (!user?.email) return null;
  // Com perfil gravado, ele manda: desativado ou papel desconhecido não
  // entra. Sem perfil (profile null vindo do banco) também não entra;
  // só a chamada legada sem o argumento usa o papel do cadastro.
  if (profile !== undefined && getProfileAccessError(profile)) return null;
  const role = normalizeRole(profile?.role ?? user.user_metadata?.role);
  if (!role) return null;

  return {
    userId: user.id,
    email: user.email,
    role,
    displayName: String(
      profile?.display_name ||
      user.user_metadata?.display_name ||
      user.email.split('@')[0]
    ),
    barbershopId: profile?.barbershop_id || undefined,
    barberId: profile?.barber_id || undefined,
  };
};

export const canAccessInternalPanel = (
  authSession: AuthSession | null,
  supabaseConfigured: boolean
): boolean => {
  if (!supabaseConfigured) return true;
  if (!authSession) return false;

  const hasBarbershopId = Boolean(authSession.barbershopId?.trim());

  if (authSession.role === 'owner') {
    return hasBarbershopId;
  }

  if (authSession.role === 'barber') {
    return hasBarbershopId && Boolean(authSession.barberId?.trim());
  }

  return false;
};

const getAuthenticatedUserId = async (): Promise<string | null> => {
  if (!isSupabaseConfigured || !supabase) return null;

  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) return null;

  return data.user.id;
};

const assertProfileCanAccess = async (profile: ProfileRow | null): Promise<void> => {
  const accessError = getProfileAccessError(profile);
  if (!accessError) return;
  // Encerra a sessão recusada para a tela de acesso não ficar em ciclo.
  try { await supabase?.auth.signOut(); } catch { /* a recusa já vale */ }
  const error = new Error(accessError) as Error & { code?: string };
  error.code = 'ACCOUNT_ACCESS_DENIED';
  throw error;
};

export const getCurrentAuthSession = async (): Promise<AuthSession | null> => {
  if (!isSupabaseConfigured || !supabase) return null;

  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;

  const profile = data.session?.user
    ? await getProfile(data.session.user.id)
    : null;
  if (data.session?.user) await assertProfileCanAccess(profile);

  return mapAuthSession(data.session, profile);
};

export const signInWithPassword = async (
  email: string,
  password: string
): Promise<AuthSession> => {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(AUTH_UNAVAILABLE_MESSAGE);
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password
  });

  if (error) throw error;

  const profile = data.session?.user
    ? await getProfile(data.session.user.id)
    : null;
  if (data.session?.user) await assertProfileCanAccess(profile);

  const authSession = mapAuthSession(data.session, profile);

  if (!authSession) {
    throw new Error('Não foi possível concluir a entrada. Tente novamente.');
  }

  return authSession;
};

export const signUpWithPassword = async (
  email: string,
  password: string,
  displayName: string,
  role: AppRole = 'barber'
): Promise<AuthSession | null> => {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(AUTH_UNAVAILABLE_MESSAGE);
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${window.location.origin}/auth/callback`,
      data: {
        display_name: displayName,
        role
      }
    }
  });

  if (error) throw error;

  /*
   * Supabase pode retornar user sem session quando confirmação por e-mail está ativa.
   * Sem sessão autenticada, não tente inserir em profiles porque o RLS vai bloquear.
   */
  if (!data.session?.user) {
    return null;
  }

  const profile = await getProvisionedProfile(data.session.user.id);
  await assertProfileCanAccess(profile);

  return mapAuthSession(data.session, profile);
};
const getProvisionedProfile = async (userId: string): Promise<ProfileRow> => {
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const { data, error } = await supabase!
      .from('profiles')
      .select('id,display_name,role,active,barbershop_id,barber_id')
      .eq('id', userId)
      .maybeSingle();

    if (error) throw error;
    if (data) return data as ProfileRow;

    if (attempt < maxAttempts) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 25));
    }
  }

  const error = new Error('Não foi possível concluir o cadastro. Tente entrar novamente.') as Error & { code?: string };
  error.code = 'PROFILE_PROVISIONING_UNAVAILABLE';
  throw error;
};

/**
 * Reenvia o e-mail de confirmação do cadastro. O provedor limita a
 * frequência; quem chama mostra a mensagem traduzida do limite.
 */
export const resendConfirmationEmail = async (email: string): Promise<void> => {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(AUTH_UNAVAILABLE_MESSAGE);
  }
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: `${window.location.origin}/auth/callback` }
  });
  if (error) throw error;
};

export type AuthStateChangeEvent =
  | 'INITIAL_SESSION' | 'SIGNED_IN' | 'SIGNED_OUT'
  | 'TOKEN_REFRESHED' | 'USER_UPDATED' | 'PASSWORD_RECOVERY';

/** Assina mudanças de sessão (outra aba, expiração, saída). Devolve o cancelamento. */
export const onAuthStateChange = (
  handler: (event: AuthStateChangeEvent) => void
): (() => void) => {
  if (!isSupabaseConfigured || !supabase) return () => undefined;
  const { data } = supabase.auth.onAuthStateChange((event) => {
    // Fora da trava interna de autenticação: quem recebe o evento pode
    // consultar sessão e perfil sem travar a entrada.
    window.setTimeout(() => handler(event as AuthStateChangeEvent), 0);
  });
  return () => data.subscription.unsubscribe();
};

/**
 * Pede o e-mail de recuperação de senha. O link leva para
 * RESET_PASSWORD_PATH na origem atual; essa URL precisa estar liberada em
 * Supabase Dashboard > Authentication > URL Configuration > Redirect URLs.
 * Quem chama não deve revelar se o e-mail tem conta ou não.
 */
export const requestPasswordReset = async (email: string): Promise<void> => {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(AUTH_UNAVAILABLE_MESSAGE);
  }

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}${RESET_PASSWORD_PATH}`
  });

  if (error) throw error;
};

/** Define a nova senha da sessão atual (sessão criada pelo link de recuperação). */
export const updatePassword = async (password: string): Promise<void> => {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(AUTH_UNAVAILABLE_MESSAGE);
  }

  const { error } = await supabase.auth.updateUser({ password });

  if (error) throw error;
};

export const signOut = async (): Promise<void> => {
  if (!isSupabaseConfigured || !supabase) return;

  const { error } = await supabase.auth.signOut();
  if (error) throw error;
};

export const getUserProfileName = (
  user: Pick<User, 'email' | 'user_metadata'>
): string => {
  return String(
    user.user_metadata?.display_name ||
    user.email?.split('@')[0] ||
    'Usuário'
  );
};

export const getProfile = async (userId: string): Promise<ProfileRow | null> => {
  if (!isSupabaseConfigured || !supabase) return null;

  const authenticatedUserId = await getAuthenticatedUserId();

  if (!authenticatedUserId) return null;
  if (authenticatedUserId !== userId) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('id,display_name,role,active,barbershop_id,barber_id')
    .eq('id', userId)
    .maybeSingle();

  if (error) throw error;

  return data as ProfileRow | null;
};
