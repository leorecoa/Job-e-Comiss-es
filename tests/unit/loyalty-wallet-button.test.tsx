import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LoyaltyWalletButton } from '../../components/LoyaltyWalletButton';
import { isAndroidUserAgent, requestWalletSaveUrl } from '../../utils/loyaltyWallet';

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; moto g) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';

describe('botão de salvar selos na Google Wallet', () => {
  it('reconhece Android e não confunde com iPhone', () => {
    expect(isAndroidUserAgent(ANDROID_UA)).toBe(true);
    expect(isAndroidUserAgent(IPHONE_UA)).toBe(false);
  });

  it('no Android mostra o botão com alvo de toque de 44px', () => {
    const html = renderToStaticMarkup(
      <LoyaltyWalletButton token="token-exemplo" userAgent={ANDROID_UA} />
    );
    expect(html).toContain('Adicionar à Google Wallet');
    expect(html).toContain('min-h-11');
  });

  it('no iPhone não mostra botão que não salva e explica curto', () => {
    const html = renderToStaticMarkup(
      <LoyaltyWalletButton token="token-exemplo" userAgent={IPHONE_UA} />
    );
    expect(html).not.toContain('Adicionar à Google Wallet');
    expect(html).toContain('guarde este link');
  });

  it('aceita só o link oficial de salvar do Google', async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      json: async () => ({ saveUrl: 'https://pay.google.com/gp/v/save/exemplo' })
    }));
    await expect(requestWalletSaveUrl('token-exemplo', fetchFn)).resolves.toBe(
      'https://pay.google.com/gp/v/save/exemplo'
    );
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/public-booking/loyalty-wallet',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('carteira indisponível ou link estranho vira erro para tentar de novo', async () => {
    const unavailable = vi.fn(async () => ({
      ok: false,
      json: async () => ({ code: 'WALLET_UNAVAILABLE' })
    }));
    await expect(requestWalletSaveUrl('token-exemplo', unavailable)).rejects.toThrow(
      'WALLET_UNAVAILABLE'
    );

    const strange = vi.fn(async () => ({
      ok: true,
      json: async () => ({ saveUrl: 'https://exemplo.invalid/salvar' })
    }));
    await expect(requestWalletSaveUrl('token-exemplo', strange)).rejects.toThrow(
      'WALLET_UNAVAILABLE'
    );
  });
});
