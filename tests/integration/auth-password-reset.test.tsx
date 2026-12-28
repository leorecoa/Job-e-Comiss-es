import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn()
}));

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  isProductionWithoutSupabase: false,
  shouldUseLocalFallback: false,
  assertOperationalSupabase: vi.fn(),
  supabase: {
    auth: {
      resetPasswordForEmail: mocks.resetPasswordForEmail,
      updateUser: mocks.updateUser
    }
  }
}));

import { AuthScreen, ROLE_OPTIONS } from '../../components/AuthScreen';
import { ResetPasswordScreen } from '../../components/ResetPasswordScreen';
import { getPasswordStrength } from '../../components/PasswordStrength';
import {
  PASSWORD_MIN_LENGTH,
  RESET_PASSWORD_PATH,
  requestPasswordReset,
  updatePassword,
  type AuthSession
} from '../../services/authRepository';

const session: AuthSession = {
  userId: 'user-1',
  email: 'leo@example.com',
  role: 'owner',
  displayName: 'Leo',
  barbershopId: 'shop-1'
};

describe('password reset service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('window', { location: { origin: 'https://app.example.test' } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the recovery email pointing to the reset route on the current origin', async () => {
    mocks.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });

    await requestPasswordReset('leo@example.com');

    expect(RESET_PASSWORD_PATH).toBe('/auth/reset-password');
    expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith('leo@example.com', {
      redirectTo: 'https://app.example.test/auth/reset-password'
    });
  });

  it('updates the password of the recovery session', async () => {
    mocks.updateUser.mockResolvedValue({ data: {}, error: null });

    await updatePassword('nova-senha');

    expect(mocks.updateUser).toHaveBeenCalledWith({ password: 'nova-senha' });
  });

  it('keeps the minimum password rule of 8 characters for new passwords', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
  });
});

describe('auth screen login improvements', () => {
  it('shows the forgot-password action and the show-password eye on sign in', () => {
    const html = renderToStaticMarkup(
      <AuthScreen onSignIn={vi.fn()} onSignUp={vi.fn()} onRequestPasswordReset={vi.fn()} />
    );

    expect(html).toContain('Esqueci minha senha');
    expect(html).toContain('aria-label="Mostrar senha"');
    expect(html).toContain('type="password"');
    // Entrar não exige o mínimo novo: senha antiga menor continua valendo.
    expect(html).not.toMatch(/minlength=/i);
  });

  it('renders the redesigned login shell with one kicker and no repeated headings', () => {
    const html = renderToStaticMarkup(
      <AuthScreen onSignIn={vi.fn()} onSignUp={vi.fn()} onRequestPasswordReset={vi.fn()} />
    );

    expect(html).toContain('Sistema operacional para barbearias');
    expect(html.match(/Sistema operacional para barbearias/g)).toHaveLength(1);
    expect(html).toContain('Job &amp; Comissões');
    expect(html).toContain('Entrar no painel');
    expect(html).not.toContain('Painel interno');
    expect(html).not.toContain('Acesso da equipe');
    expect(html).toContain('Primeira vez?');
    // O cliente agenda pela página pública da barbearia, sem entrada
    // de agendamento na tela de acesso da equipe.
    expect(html).not.toContain('Sou cliente');
    expect(html).not.toContain('href="/book"');
    expect(html).toContain('Feito para barbearias');
    expect(html).toContain('ui-auth-preview');
    // Sem interruptor falso: a sessão já é persistida sempre.
    expect(html).not.toContain('Manter conectado');
  });

  it('shows the credential error as an inline danger banner without revealing the account', () => {
    const html = renderToStaticMarkup(
      <AuthScreen
        onSignIn={vi.fn()}
        onSignUp={vi.fn()}
        onRequestPasswordReset={vi.fn()}
        error="E-mail ou senha incorretos. Confira e tente de novo."
      />
    );

    expect(html).toContain('ui-auth-alert-error');
    expect(html).toContain('E-mail ou senha incorretos. Confira e tente de novo.');
    expect(html).not.toContain('Email ou senha');
  });

  it('keeps more specific sign-in errors as they are', () => {
    const html = renderToStaticMarkup(
      <AuthScreen
        onSignIn={vi.fn()}
        onSignUp={vi.fn()}
        error="Não foi possível conectar ao Supabase para entrar."
      />
    );

    expect(html).toContain('Não foi possível conectar ao Supabase para entrar.');
  });

  it('shows the loading label with spinner and disabled submit while signing in', () => {
    const html = renderToStaticMarkup(
      <AuthScreen onSignIn={vi.fn()} onSignUp={vi.fn()} loading />
    );

    expect(html).toContain('Entrando…');
    expect(html).toContain('ui-button-spinner');
    expect(html).toMatch(/disabled=""/);
  });

  it('hides the forgot-password action when no reset handler is provided', () => {
    const html = renderToStaticMarkup(
      <AuthScreen embedded signupRole="barber" onSignIn={vi.fn()} onSignUp={vi.fn()} />
    );

    expect(html).not.toContain('Esqueci minha senha');
    expect(html).toContain('aria-label="Mostrar senha"');
  });

  it('offers the two profile cards keeping the internal role values', () => {
    expect(ROLE_OPTIONS.map((option) => option.value)).toEqual(['owner', 'barber']);
    expect(ROLE_OPTIONS[0].title).toBe('Sou dono de barbearia');
    expect(ROLE_OPTIONS[1].title).toBe('Sou barbeiro convidado');
    expect(ROLE_OPTIONS.every((option) => option.description.length > 0)).toBe(true);
  });
});

describe('password strength meter', () => {
  it('is only visual guidance over the real 8-character rule', () => {
    expect(getPasswordStrength('')).toEqual({ score: 0, label: 'Digite uma senha' });
    expect(getPasswordStrength('abc')).toEqual({ score: 1, label: 'Fraca' });
    expect(getPasswordStrength('abcdef')).toEqual({ score: 1, label: 'Fraca' });
    expect(getPasswordStrength('abcdefgh')).toEqual({ score: 1, label: 'Fraca' });
    expect(getPasswordStrength('Abcdefghij')).toEqual({ score: 3, label: 'Forte' });
    expect(getPasswordStrength('Abcdef1!xy').score).toBe(3);
  });
});

describe('reset password screen', () => {
  it('asks for the new password twice with the visible minimum rule and eyes', () => {
    const html = renderToStaticMarkup(<ResetPasswordScreen loading={false} session={session} />);

    expect(html).toContain('Criar nova senha');
    expect(html).toContain('Nova senha');
    expect(html).toContain('Repita a nova senha');
    expect(html).toContain('Pelo menos 8 caracteres');
    expect(html).toContain('Força da senha');
    expect(html).toContain('Progresso da recuperação de senha');
    expect(html).toContain('Nova senha');
    expect(html).toContain('Voltar');
    expect(html.match(/aria-label="Mostrar senha"/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(html).toContain('Salvar nova senha');
  });

  it('shows a human expired-link message without a session', () => {
    const html = renderToStaticMarkup(<ResetPasswordScreen loading={false} session={null} />);

    expect(html).toContain('Link inválido ou expirado');
    expect(html).toContain('Esqueci minha senha');
    expect(html).not.toContain('Salvar nova senha');
  });
});
