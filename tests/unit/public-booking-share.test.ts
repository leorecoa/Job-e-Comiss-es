import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as shareHandler, injectShareMeta } from '../../api/public-booking/_share';

const INDEX_HTML = `<!DOCTYPE html><html lang="pt-BR"><head>
<meta name="theme-color" content="#f3f1eb" />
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
<meta name="twitter:title" content="Job" />
<meta name="twitter:description" content="Descrição da plataforma" />
<meta name="twitter:image" content="https://www.jobecomissoes.com.br/og-image.png" />
<meta name="twitter:image:alt" content="Job" />
<title>Job e Comissões | Agenda e comissões para barbearias</title>
<link rel="canonical" href="https://www.jobecomissoes.com.br/" />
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

    it('slug inexistente devolve o index original para a SPA tratar', async () => {
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/index.html')) return new Response(INDEX_HTML, { status: 200 });
        return new Response(JSON.stringify([]), { status: 200 });
      });

      const response = await shareHandler(
        new Request('https://www.jobecomissoes.com.br/api/public-booking/share?slug=nao-existe')
      );
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(INDEX_HTML);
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

    it('token de selos inválido devolve o index original para a SPA tratar', async () => {
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/index.html')) return new Response(INDEX_HTML, { status: 200 });
        throw new Error('não deve consultar o banco');
      });
      const response = await shareHandler(
        new Request('https://www.jobecomissoes.com.br/selos/curto')
      );
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(INDEX_HTML);
    });
  });
});
