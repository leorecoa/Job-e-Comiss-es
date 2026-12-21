import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readText = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const manifest = JSON.parse(readText('public/site.webmanifest'));

const pngSize = (name: string) => {
  const png = Buffer.from(
    readText(`scripts/pwa-icons/${name}.base64.txt`).replace(/\s/g, ''), 'base64'
  );
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

describe('manifesto do aplicativo instalável', () => {
  it('identidade, abertura e cores coerentes com a interface grafite', () => {
    expect(manifest.name).toBe('Job e Comissões');
    expect(manifest.short_name).toBe('Job & Comissões');
    expect(manifest.id).toBe('/');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.lang).toBe('pt-BR');
    expect(manifest.theme_color).toBe('#171512');
    expect(manifest.background_color).toBe('#171512');
    const indexHtml = readText('index.html');
    expect(indexHtml).toContain('<meta name="theme-color" content="#171512" />');
    expect(indexHtml).toContain('<link rel="manifest" href="/site.webmanifest" />');
    expect(indexHtml).toContain('/icons/apple-touch-icon.png');
  });

  it('ícones PNG instaláveis e maskable com dimensões reais', () => {
    const bySrc = new Map(manifest.icons.map((icon: any) => [icon.src, icon]));
    expect(bySrc.get('/icons/icon-192.png')).toMatchObject({
      sizes: '192x192', type: 'image/png', purpose: 'any'
    });
    expect(bySrc.get('/icons/icon-512.png')).toMatchObject({
      sizes: '512x512', type: 'image/png', purpose: 'any'
    });
    expect(bySrc.get('/icons/icon-maskable-512.png')).toMatchObject({
      sizes: '512x512', type: 'image/png', purpose: 'maskable'
    });
    expect(pngSize('icon-192')).toEqual([192, 192]);
    expect(pngSize('icon-512')).toEqual([512, 512]);
    expect(pngSize('icon-maskable-512')).toEqual([512, 512]);
    expect(pngSize('apple-touch-icon')).toEqual([180, 180]);
  });

  it('build gera os ícones antes de empacotar', () => {
    const pkg = JSON.parse(readText('package.json'));
    expect(pkg.scripts.build).toContain('node scripts/build-pwa-icons.mjs');
    expect(pkg.scripts.build.indexOf('build-pwa-icons'))
      .toBeLessThan(pkg.scripts.build.indexOf('vite build'));
  });
});
