import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const indexHtml = read('index.html');
const robots = read('public/robots.txt');
const sitemap = read('public/sitemap.xml');
const vercel = JSON.parse(read('vercel.json')) as {
  headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
};

describe('busca orgânica da página pública', () => {
  it('mantém título, descrição, canonical e cartões sociais da página inicial', () => {
    expect(indexHtml).toContain('<title>Job & Comissões | Agenda e comissões para barbearias</title>');
    expect(indexHtml).toContain('name="description"');
    expect(indexHtml).toContain('rel="canonical" href="https://www.jobecomissoes.com.br/"');
    expect(indexHtml).toContain('property="og:image" content="https://www.jobecomissoes.com.br/og-image.png"');
    expect(indexHtml).toContain('name="twitter:card" content="summary_large_image"');
    expect(indexHtml).toContain('name="robots" content="index, follow, max-image-preview:large"');
  });

  it('publica dados estruturados verdadeiros do produto e das perguntas da página', () => {
    const match = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(match).not.toBeNull();
    const graph = JSON.parse(match![1])['@graph'] as Array<Record<string, unknown>>;
    const types = graph.map((item) => item['@type']);
    expect(types).toEqual(expect.arrayContaining(['Organization', 'WebSite', 'SoftwareApplication', 'FAQPage']));
    const app = graph.find((item) => item['@type'] === 'SoftwareApplication') as {
      offers: Array<{ name: string; price: string; priceCurrency: string }>;
    };
    expect(app.offers).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Essencial', price: '59.90', priceCurrency: 'BRL' }),
      expect.objectContaining({ name: 'Equipe', price: '89.90', priceCurrency: 'BRL' }),
      expect.objectContaining({ name: 'Rede', price: '129.90', priceCurrency: 'BRL' })
    ]));
    expect(indexHtml).not.toContain('aggregateRating');
    const faqPage = graph.find((item) => item['@type'] === 'FAQPage') as {
      mainEntity: Array<{ name: string; acceptedAnswer: { text: string } }>;
    };
    const landing = read('components/LandingPage.tsx');
    expect(faqPage.mainEntity).toHaveLength(8);
    for (const question of faqPage.mainEntity) {
      expect(landing).toContain(question.name);
      expect(landing).toContain(question.acceptedAnswer.text);
    }
  });

  it('lista só páginas públicas no mapa do site', () => {
    for (const url of [
      'https://www.jobecomissoes.com.br/',
      'https://www.jobecomissoes.com.br/book',
      'https://www.jobecomissoes.com.br/privacidade',
      'https://www.jobecomissoes.com.br/excluir-conta'
    ]) expect(sitemap).toContain(`<loc>${url}</loc>`);
    expect(sitemap).not.toMatch(/selos|admin|suporte|cadastro|entrar|auth|onboarding|convite|agendar|api/);
    expect(sitemap).not.toMatch(/book\//);
  });

  it('impede indexação de cartão de selos, agendamento da barbearia e gestão', () => {
    expect(robots).toContain('Sitemap: https://www.jobecomissoes.com.br/sitemap.xml');
    for (const path of ['/book/', '/selos/', '/admin', '/suporte', '/cadastro', '/entrar', '/auth/', '/onboarding', '/convite-parceiro', '/agendar', '/api/']) {
      expect(robots).toContain(`Disallow: ${path}`);
    }
    const noindex = (vercel.headers || [])
      .filter((entry) => entry.headers.some((h) => h.key === 'X-Robots-Tag' && h.value === 'noindex, nofollow'))
      .map((entry) => entry.source);
    expect(noindex).toEqual(expect.arrayContaining(['/selos/(.*)', '/book/(.+)', '/admin', '/suporte', '/api/(.*)']));
    expect(noindex).not.toContain('/(.*)');
  });
});
