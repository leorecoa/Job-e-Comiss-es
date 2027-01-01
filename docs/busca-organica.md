# Busca orgânica

A página pública em `https://www.jobecomissoes.com.br/` é a página principal
para mecanismos de busca. Título, descrição, endereço canônico, cartões de
compartilhamento e dados estruturados (organização, site, aplicativo e
perguntas frequentes exibidas na própria página) ficam em `index.html`.

- `public/robots.txt` libera as páginas públicas e bloqueia cartão de selos
  (`/selos/<token>`), agendamento de cada barbearia (`/book/<slug>`),
  administração, suporte interno, cadastro, entrada, autenticação,
  onboarding, convite de parceiro, rota duplicada de demonstração
  (`/agendar`) e rotas de API.
- `public/sitemap.xml` lista somente a página inicial, a demonstração
  pública de agendamento (`/book`), a política de privacidade e a página de
  exclusão de conta.
- `vercel.json` envia `X-Robots-Tag: noindex, nofollow` nas rotas privadas
  acima, como segunda barreira além do `robots.txt`.
- Preços e perguntas dos dados estruturados precisam continuar iguais aos da
  página pública; o contrato `tests/contracts/seo-busca.test.ts` confere
  isso a cada PR.

## Google Search Console (passo do responsável)

1. Abrir https://search.google.com/search-console e entrar com a conta
   Google do produto.
2. Adicionar propriedade do tipo **Prefixo do URL**:
   `https://www.jobecomissoes.com.br/`.
3. Escolher a verificação por **tag HTML** e copiar somente o valor de
   `content` da meta tag mostrada, ou a verificação por **DNS** no
   Registro.br, seguindo a tela do Google. Nenhum segredo é colado em chat,
   issue ou PR; o valor de verificação é público por natureza e, se a opção
   for a tag HTML, ele entra em `index.html` em PR próprio.
4. Depois de verificado, abrir **Sitemaps**, informar `sitemap.xml` e
   enviar.
5. Em **Inspeção de URL**, inspecionar
   `https://www.jobecomissoes.com.br/` e solicitar indexação.
