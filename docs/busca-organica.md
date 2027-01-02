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
  isso a cada PR. A página exibe oito perguntas frequentes, idênticas às do
  `FAQPage` em `index.html`.
- O cartão "6+ barbeiros" mostra link de WhatsApp somente quando
  `VITE_WHATSAPP_CONTACT` está configurada com número real (somente
  dígitos, com DDI e DDD); sem a variável, nenhum link é exibido.

## Google Search Console (estado em 31 de dezembro de 2026)

- Propriedade de **domínio** `jobecomissoes.com.br` verificada por
  **DNS no Registro.br** (registro TXT), com a conta Google do
  produto. Não remover o registro TXT: ele mantém a verificação.
- Sitemap enviado pela URL completa
  `https://www.jobecomissoes.com.br/sitemap.xml` — na propriedade de
  domínio o Google recusa o caminho relativo `sitemap.xml`. Quatro
  páginas encontradas na leitura inicial.
- Indexação da página inicial solicitada em **Inspeção de URL**; o
  Search Console confirmou "O URL está no Google".
- Nenhum segredo entra em chat, issue ou PR. O valor de verificação
  DNS é público por natureza e vive no DNS do domínio, não no código;
  não há meta tag de verificação em `index.html`.
