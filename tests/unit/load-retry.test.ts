import { describe, expect, it, vi } from 'vitest';
import { clearLoadRetryFlag, handleLoadFailure, LOAD_RETRY_FLAG } from '../../utils/loadRetry';

const makeStorage = (initial: string | null = null) => {
  let value = initial;
  return {
    getItem: vi.fn(() => value),
    setItem: vi.fn((_key: string, next: string) => { value = next; }),
    removeItem: vi.fn(() => { value = null; }),
    read: () => value,
  };
};

describe('load retry', () => {
  it('reloads once on the first failure and records the flag', () => {
    const storage = makeStorage();
    const reload = vi.fn();
    const showFallback = vi.fn();
    expect(handleLoadFailure({ storage, reload, showFallback })).toBe('reloading');
    expect(storage.setItem).toHaveBeenCalledExactlyOnceWith(LOAD_RETRY_FLAG, '1');
    expect(reload).toHaveBeenCalledOnce();
    expect(showFallback).not.toHaveBeenCalled();
  });

  it('shows the fallback instead of looping on the second failure', () => {
    const storage = makeStorage('1');
    const reload = vi.fn();
    const showFallback = vi.fn();
    expect(handleLoadFailure({ storage, reload, showFallback })).toBe('fallback');
    expect(reload).not.toHaveBeenCalled();
    expect(showFallback).toHaveBeenCalledOnce();
  });

  it('clearing after success allows a future retry', () => {
    const storage = makeStorage('1');
    clearLoadRetryFlag(storage);
    expect(storage.removeItem).toHaveBeenCalledExactlyOnceWith(LOAD_RETRY_FLAG);
    expect(storage.read()).toBeNull();
    const reload = vi.fn();
    expect(handleLoadFailure({ storage, reload, showFallback: vi.fn() })).toBe('reloading');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('shows the fallback when session storage is unavailable', () => {
    const storage = {
      getItem: vi.fn(() => { throw new Error('blocked'); }),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    const reload = vi.fn();
    const showFallback = vi.fn();
    expect(handleLoadFailure({ storage, reload, showFallback })).toBe('fallback');
    expect(reload).not.toHaveBeenCalled();
    expect(showFallback).toHaveBeenCalledOnce();
  });
});
