import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('brand assets', () => {
  it('uses the bottle-green scissors mark for favicon and brand mark', () => {
    const favicon = read('public/favicon.svg');
    const brandMark = read('public/brand-mark.svg');
    expect(favicon).toContain('aria-label="Job e Comissões"');
    expect(brandMark).toBe(favicon);
    expect(favicon).not.toContain('Gestao Maxima');
  });

  it('keeps the horizontal logo and razor assets available', () => {
    expect(read('public/logo-horizontal.svg')).toContain('COMISSÕES');
    expect(read('public/navalha.svg')).toContain('aria-label="Navalha aberta"');
  });

  it('publishes a manifest with the product name and brand icons', () => {
    const manifest = JSON.parse(read('public/site.webmanifest')) as {
      name: string;
      short_name: string;
      icons: Array<{ src: string }>;
    };
    expect(manifest.name).toBe('Job e Comissões');
    expect(manifest.short_name).toBe('Job & Comissões');
    expect(manifest.icons.map((icon) => icon.src)).toEqual([
      '/icons/icon-192.png',
      '/icons/icon-512.png',
      '/icons/icon-maskable-512.png',
      '/favicon.svg',
    ]);
  });

  it('renders the opening gesture with reduced-motion support and no text', () => {
    const indexHtml = read('index.html');
    expect(indexHtml).toContain('id="splash-screen" aria-hidden="true"');
    expect(indexHtml).toContain('splash-curtain-top');
    expect(indexHtml).toContain('splash-curtain-bottom');
    expect(indexHtml).not.toContain('SISTEMA PARA BARBEARIAS');
    expect(indexHtml).toContain('@media (prefers-reduced-motion: reduce)');
    expect(indexHtml).not.toContain('Gestao Maxima');
    expect(indexHtml).not.toContain('id="splash-screen" role="status"');
  });

  it('publishes a styled link preview image with absolute social meta tags', () => {
    const indexHtml = read('index.html');
    expect(indexHtml).toContain(
      '<meta property="og:image" content="https://www.jobecomissoes.com.br/og-image.png" />',
    );
    expect(indexHtml).toContain('<link rel="canonical" href="https://www.jobecomissoes.com.br/" />');
    expect(indexHtml).toContain('<meta property="og:image:width" content="1200" />');
    expect(indexHtml).toContain('<meta property="og:image:height" content="630" />');
    expect(indexHtml).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(indexHtml).not.toContain('og:image" content="/brand-mark.svg"');

    const source = read('public/og-image.svg');
    expect(source).toContain('viewBox="0 0 1200 630"');
    expect(source).toContain('Job');
    expect(source).toContain('Comissões');
    expect(source).toContain('Chega de fechar');

    const encoded = read('scripts/og-image.base64.txt').replace(/\s/g, '');
    const png = Buffer.from(encoded, 'base64');
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });
});
