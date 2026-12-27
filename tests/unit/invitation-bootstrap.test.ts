import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureInvitation, clearStoredInvitation } from '../../utils/invitationBootstrap';

const token = 'a'.repeat(64);
const browser = (hash: string, pathname = '/convite') => ({
  location: { pathname, hash, reload: vi.fn() },
  history: { replaceState: vi.fn() },
  sessionStorage: { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() },
  addEventListener: vi.fn(),
}) as unknown as Pick<Window, 'location' | 'history' | 'sessionStorage'>;

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); vi.doUnmock('../../src/app/bootstrap'); });
describe('invitation bootstrap', () => {
  it('captures the exact fragment and cleans URL before returning', () => {
    const window = browser(`#token=${token}`);
    expect(captureInvitation(window)).toEqual({ token });
    expect(window.history.replaceState).toHaveBeenCalledExactlyOnceWith(null, '', '/convite');
  });
  it.each(['', '#token=bad', `#token=${token.toUpperCase()}`, `#token=${token}&role=owner`, `#token=${token}%20`, `#token=${token}\n`])('cleans invalid fragment %s', (hash) => {
    const window = browser(hash);
    expect(captureInvitation(window)).toEqual({ token: null });
    expect(window.history.replaceState).toHaveBeenCalled();
  });
  it.each(['/auth/callback', '/convite/', '/', '/book/example'])('never consumes another route %s', (path) => {
    const window = browser(`#token=${token}`, path);
    expect(captureInvitation(window)).toBeNull();
    expect(window.history.replaceState).not.toHaveBeenCalled();
  });
  it('stores the token only in tab session and restores it without the link', () => {
    const stored = new Map<string, string>();
    const storage = {
      getItem: vi.fn((key: string) => stored.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => { stored.set(key, value); }),
      removeItem: vi.fn((key: string) => { stored.delete(key); })
    };
    const first = browser(`#token=${token}`);
    Object.assign(first, { sessionStorage: storage });
    expect(captureInvitation(first)).toEqual({ token });
    expect(storage.setItem).toHaveBeenCalledOnce();

    // Sair, trocar de aplicativo ou recarregar: sem fragmento, retoma da sessão.
    const back = browser('');
    Object.assign(back, { sessionStorage: storage });
    expect(captureInvitation(back)).toEqual({ token });

    clearStoredInvitation(back);
    expect(captureInvitation(back)).toEqual({ token: null });
  });
  it('discards stored token after the invitation lifetime', () => {
    const storage = {
      getItem: vi.fn(() => JSON.stringify({ token, storedAt: Date.now() - 49 * 60 * 60 * 1000 })),
      setItem: vi.fn(),
      removeItem: vi.fn()
    };
    const window = browser('');
    Object.assign(window, { sessionStorage: storage });
    expect(captureInvitation(window)).toEqual({ token: null });
    expect(storage.removeItem).toHaveBeenCalledOnce();
  });
  it('cleans before the application module and its initializers evaluate', async () => {
    const window = browser(`#token=${token}`);
    vi.mocked(window.history.replaceState).mockImplementation(() => { window.location.hash = ''; });
    vi.stubGlobal('window', window);
    const mount = vi.fn();
    vi.doMock('../../src/app/bootstrap', () => {
      expect(window.location.hash).toBe('');
      return { mountApplication: mount };
    });
    await import('../../index');
    await vi.waitFor(() => expect(mount).toHaveBeenCalledExactlyOnceWith({ token }));
  });
  it('discards token and exposes a safe message when application mounting fails', async () => {
    const window = browser(`#token=${token}`);
    const elements: Array<{ textContent: string }> = [];
    const root = { textContent: '', append: vi.fn() };
    const splash = { remove: vi.fn() };
    let captured: { token: string | null } | undefined;
    vi.stubGlobal('window', window);
    vi.stubGlobal('document', {
      getElementById: (id: string) => id === 'root' ? root : splash,
      createElement: () => {
        const element = { textContent: '', style: {}, setAttribute: vi.fn(), addEventListener: vi.fn(), append: vi.fn(), focus: vi.fn() };
        elements.push(element);
        return element;
      },
    });
    vi.doMock('../../src/app/bootstrap', () => ({ mountApplication: (memory: { token: string | null }) => {
      captured = memory;
      throw new Error(token);
    } }));
    await import('../../index');
    await vi.waitFor(() => expect(elements.some((element) => element.textContent.includes('Não foi possível carregar'))).toBe(true));
    expect(captured?.token).toBeNull();
    expect(elements.map((element) => element.textContent).join(' ')).not.toContain(token);
    expect(elements.some((element) => element.textContent === 'Tentar novamente')).toBe(true);
    expect(splash.remove).toHaveBeenCalledOnce();
  });
});
