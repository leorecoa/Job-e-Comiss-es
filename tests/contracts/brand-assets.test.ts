import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('brand assets', () => {
  it('uses the gold scissors mark for favicon and brand mark', () => {
    const favicon = read('public/favicon.svg');
    const brandMark = read('public/brand-mark.svg');
    expect(favicon).toContain('aria-label="Job e Comissões"');
    expect(brandMark).toBe(favicon);
    expect(favicon).not.toContain('Gestao Maxima');
  });

  it('keeps the horizontal logo and gold razor assets available', () => {
    expect(read('public/logo-horizontal.svg')).toContain('COMISSÕES');
    expect(read('public/navalha-ouro.svg')).toContain('aria-label="Navalha de ouro aberta"');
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
      '/favicon.svg',
      '/brand-mark.svg',
      '/logo-horizontal.svg',
    ]);
  });

  it('renders the motion splash with reduced-motion support', () => {
    const indexHtml = read('index.html');
    expect(indexHtml).toContain('id="splash-screen"');
    expect(indexHtml).toContain('/navalha-ouro.svg');
    expect(indexHtml).toContain('SISTEMA PARA BARBEARIAS');
    expect(indexHtml).toContain('@media (prefers-reduced-motion: reduce)');
    expect(indexHtml).not.toContain('Gestao Maxima');
    expect(indexHtml).not.toContain('id="splash-screen" role="status"');
  });
});
