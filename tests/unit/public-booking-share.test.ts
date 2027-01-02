import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as shareHandler, injectShareMeta } from '../../api/public-booking/_share';

const INDEX_HTML = `<!DOCTYPE html><html lang="pt-BR"><head>
<meta name="theme-color" content="#f3f1eb" />
<meta name="apple-mobile-web-app-title" content="Job & Comissões" />
<meta name="description" content="Descrição da plataforma" />
<meta property="og:title" content="Job &amp; Comissões — sistema para barbearias" />
<meta property="og:description" content="Descrição da plataforma" />
<meta property="og:url" content="https://www.jobecomissoes.com.br/" />
<meta property="og:site_name" content="Job &amp; Comissões" />
<meta property="og:image" content="https://www.jobecomissoes.com.br/og-image.png" />
<meta property="og:image:secure_url" content="https://www.jobecomissoes.com.br/og-image.png" />
<meta property="og:image:type" content="image/png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="Job" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="Job" />
<meta name="twitter:description" content="Descrição da plataforma" />
<meta name="twitter:image" content="https://www.jobecomissoes.com.br/og-image.png" />
<meta name="twitter:image:alt" content="Job" />
<title>Job e Comissões | Agenda e comissões para barbearias</title>
<link rel="canonical" href="https://www.jobecomissoes.com.br/" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />
<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png" />
<link rel="manifest" href="/site.webmanifest" />
</head><body><div id="root"></div></body></html>`;

const shop = {
  name: 'Barbearia Norte',
  slug: 'barbearia-norte',
  description: 'Corte e barba no centro.',
  logoUrl: 'https://cdn.exemplo.com/logo.png',
  coverImageUrl: 'https://cdn.exemplo.com/capa.jpg',
  address: 'Rua A, 100',
  primaryColor: '#7A1F1F'
};

describe('prévia de compartilhamento por barbearia', () => {
  it('troca título, descrição, imagem e canonical pelos da barbearia', () => {
    const html = injectShareMeta(INDEX_HTML, shop, 'https://www.jobecomissoes.com.br');
    expect(html).toContain('<title>Barbearia Norte | Agendamento online</title>');
    expect(html).toContain('property="og:title" content="Barbearia Norte | Agendamento online"');
    expect(html).toContain('property="og:description" content="Corte e barba no centro."');
    expect(html).toContain('property="og:image" content="https://cdn.exemplo.com/capa.jpg"');
    expect(html).toContain('property="og:site_name" content="Barbearia Norte"');
    expect(html).toContain('rel="canonical" href="https://www.jobecomissoes.com.br/book/barbearia-norte"');
    expect(html).toContain('name="theme-color" content="#7a1f1f"');
    expect(html).not.toContain('og:image:width');
    expect(html).not.toContain('Chega de fechar');
  });

  it('sem capa usa o logo; sem capa nem logo, nenhuma imagem genérica entra', () => {
    const withLogo = injectShareMeta(INDEX_HTML, { ...shop, coverImageUrl: null }, 'https://www.jobecomissoes.com.br');
    expect(withLogo).toContain('property="og:image" content="https://cdn.exemplo.com/logo.png"');

    const withoutImage = injectShareMeta(
      INDEX_HTML,
      { ...shop, coverImageUrl: null, logoUrl: null, description: null },
      'https://www.jobecomissoes.com.br'
    );
    expect(withoutImage).not.toContain('og:image');
    expect(withoutImage).not.toContain('twitter:image');
    expect(withoutImage).not.toContain('og-image.png');
    expect(withoutImage).toContain('Agende seu horário online');
    expect(withoutImage).toContain('Rua A, 100');
    // Sem logo, ícone/manifesto da plataforma também não sobram para o
    // aplicativo de mensagens usar como imagem da prévia.
    expect(withoutImage).not.toContain('favicon.svg');
    expect(withoutImage).not.toContain('apple-touch-icon');
    expect(withoutImage).not.toContain('site.webmanifest');
    expect(withoutImage).toContain('name="twitter:card" content="summary"');
    expect(withoutImage).toContain('property="og:site_name" content="Barbearia Norte"');
    expect(withoutImage).toContain('name="theme-color" content="#7a1f1f"');
  });

  it('com logo, o ícone da página é a logo da barbearia', () => {
    const html = injectShareMeta(INDEX_HTML, shop, 'https://www.jobecomissoes.com.br');
    expect(html).toContain('<link rel="icon" href="https://cdn.exemplo.com/logo.png" />');
    expect(html).not.toContain('favicon.svg');
    expect(html).not.toContain('site.webmanifest');
    expect(html).toContain('name="apple-mobile-web-app-title" content="Barbearia Norte"');
  });

  it('escapa HTML vindo do cadastro da barbearia', () => {
    const html = injectShareMeta(
      INDEX_HTML,
      { ...shop, name: 'Barbearia "X" <script>alert(1)</script>' },
      'https://www.jobecomissoes.com.br'
    );
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&quot;X&quot;');
  });

  it('nome e descrição com cifrão entram literais, sem expandir substituição', () => {
    const html = injectShareMeta(
      INDEX_HTML,
      { ...shop, name: "Barbearia $& $' $$ $1", description: "Corte $& e barba $' por $$" },
      'https://www.jobecomissoes.com.br'
    );
    expect(html).toContain("<title>Barbearia $&amp; $' $$ $1 | Agendamento online</title>");
    expect(html).toContain("property=\"og:site_name\" content=\"Barbearia $&amp; $' $$ $1\"");
    expect(html).toContain("property=\"og:description\" content=\"Corte $&amp; e barba $' por $$\"");
    expect(html).not.toContain('Descrição da plataforma | Agendamento');
  });

  describe('handler', () => {
    beforeEach(() => {
      process.env.SUPABASE_URL = 'https://project.supabase.co';
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-key';
      vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      delete process.env.SUPABASE_URL;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    });

    it('serve o index com a prévia da barbearia resolvida pelo slug', async () => {
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/index.html')) return new Response(INDEX_HTML, { status: 200 });
        return new Response(JSON.stringify([{
          name: 'Barbearia Norte', slug: 'barbearia-norte', description: null,
          logo_url: 'https://cdn.exemplo.com/logo.png', cover_image_url: null,
          address: null, primary_color: null
        }]), { status: 200 });
      });

      const response = await shareHandler(
        new Request('https://www.jobecomissoes.com.br/api/public-booking/share?slug=barbearia-norte')
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/html');
      const body = await response.text();
      expect(body).toContain('Barbearia Norte | Agendamento online');
      expect(body).toContain('<div id="root"></div>');
    });


    it('endereço anterior redireciona para o endereço atual', async () => {
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/index.html')) return new Response(INDEX_HTML, { status: 200 });
        if (url.includes('/barbershop_slug_aliases')) {
          return new Response(JSON.stringify([{ barbershop_id: 'shop-1' }]), { status: 200 });
        }
        if (url.includes('id=eq.shop-1')) {
          return new Response(JSON.stringify([{
            id: 'shop-1', name: 'Barbearia Norte', slug: 'barbearia-norte-nova', description: null,
            logo_url: null, cover_image_url: null, address: null, primary_color: null
          }]), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      });

      const response = await shareHandler(
        new Request('https://www.jobecomissoes.com.br/book/barbearia-norte')
      );
      expect(response.status).toBe(308);
      expect(response.headers.get('location'))
        .toBe('https://www.jobecomissoes.com.br/book/barbearia-norte-nova');
    });

    it('slug inexistente devolve prévia neutra, sem a cara da plataforma', async () => {
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/index.html')) return new Response(INDEX_HTML, { status: 200 });
        return new Response(JSON.stringify([]), { status: 200 });
      });

      const response = await shareHandler(
        new Request('https://www.jobecomissoes.com.br/api/public-booking/share?slug=nao-existe')
      );
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).toContain('property="og:title" content="Agendamento online"');
      expect(body).not.toContain('og-image.png');
      expect(body).not.toContain('Job &amp; Comissões');
      expect(body).not.toContain('favicon.svg');
      expect(body).toContain('<div id="root"></div>');
    });

    it('link de selos mostra a barbearia na prévia, sem token nas meta tags', async () => {
      const token = 'a'.repeat(43);
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith('/index.html')) return new Response(INDEX_HTML, { status: 200 });
        // Só o resumo do token consulta o banco, nunca o token cru.
        expect(String(init?.body)).not.toContain(token);
        return new Response(JSON.stringify({
          barbershopName: 'Leandro Jessé', barbershopSlug: 'leandro-jesse',
          logoUrl: 'https://cdn.exemplo.com/logo.png',
          coverImageUrl: 'https://cdn.exemplo.com/capa.jpg',
          primaryColor: '#1f4a38', clientFirstName: 'Cliente', balance: 3
        }), { status: 200 });
      });

      const response = await shareHandler(
        new Request(`https://www.jobecomissoes.com.br/selos/${token}`)
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toContain('no-store');
      const body = await response.text();
      expect(body).toContain('property="og:title" content="Seus selos na Leandro Jessé"');
      expect(body).toContain('property="og:image" content="https://cdn.exemplo.com/capa.jpg"');
      expect(body).toContain('property="og:site_name" content="Leandro Jessé"');
      expect(body).toContain('rel="canonical" href="https://www.jobecomissoes.com.br/book/leandro-jesse"');
      expect(body).not.toContain(token);
      expect(body).not.toContain('Chega de fechar');
      expect(body).not.toContain('Cliente');
    });

    it('token de selos inválido devolve prévia neutra, sem vazar dado', async () => {
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/index.html')) return new Response(INDEX_HTML, { status: 200 });
        throw new Error('não deve consultar o banco');
      });
      const response = await shareHandler(
        new Request('https://www.jobecomissoes.com.br/selos/curto')
      );
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).toContain('property="og:title" content="Cartão de selos"');
      expect(body).not.toContain('og-image.png');
      expect(body).not.toContain('Job &amp; Comissões');
      expect(body).not.toContain('favicon.svg');
      expect(body).toContain('<div id="root"></div>');
    });

    it('token de selos expirado ou programa desligado não mostra a plataforma', async () => {
      const token = 'b'.repeat(43);
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/index.html')) return new Response(INDEX_HTML, { status: 200 });
        return new Response('null', { status: 200 });
      });
      const response = await shareHandler(
        new Request(`https://www.jobecomissoes.com.br/selos/${token}`)
      );
      const body = await response.text();
      expect(body).toContain('property="og:title" content="Cartão de selos"');
      expect(body).not.toContain('og-image.png');
      expect(body).not.toContain(token);
    });

    it('logo em endereço relativo vira endereço absoluto na prévia', async () => {
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/index.html')) return new Response(INDEX_HTML, { status: 200 });
        return new Response(JSON.stringify([{
          name: 'Barbearia Norte', slug: 'barbearia-norte', description: null,
          logo_url: '/logo-da-loja.png', cover_image_url: null,
          address: null, primary_color: '#1f4a38'
        }]), { status: 200 });
      });
      const response = await shareHandler(
        new Request('https://www.jobecomissoes.com.br/book/barbearia-norte')
      );
      const body = await response.text();
      expect(body).toContain('property="og:image" content="https://www.jobecomissoes.com.br/logo-da-loja.png"');
    });
  });
});
