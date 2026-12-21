# Job & Comissões

SaaS multi-tenant para barbearias: agenda, agendamento público, catálogo por barbearia, comissões calculadas, relatórios e cobrança por assinatura — em um único painel, com isolamento de dados por barbearia.

[![CI](https://github.com/leorecoa/Job-e-Comiss-es/actions/workflows/ci.yml/badge.svg)](https://github.com/leorecoa/Job-e-Comiss-es/actions/workflows/ci.yml)
[![Licença proprietária](https://img.shields.io/badge/licen%C3%A7a-propriet%C3%A1ria-171512?style=flat-square)](./LICENSE)
![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=111827)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-38B2AC?style=flat-square&logo=tailwind-css&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?style=flat-square&logo=supabase&logoColor=111827)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)

**Produção:** https://job-e-comiss-es.vercel.app

---

## Visão geral

O **Job & Comissões** nasceu como ferramenta de controle interno de uma barbearia e hoje é uma aplicação React + Supabase em piloto multi-tenant: cada barbearia (tenant) opera isolada por `barbershop_id`, com Row Level Security (RLS) no banco e fluxos separados para dono, barbeiro, cliente final e operação da plataforma.

| Frente | O que cobre |
| --- | --- |
| Operação interna | Agenda, clientes, vendas, comissões calculadas e relatórios |
| Agendamento público | Link `/book/:slug` em 4 passos, sem login para o cliente |
| Cobrança | Assinatura recorrente via Asaas, com planos, trial e bloqueio suave |
| Operação da plataforma | Super Admin (`/admin`) e suporte (`/suporte`), com papéis separados e auditoria |

Estado atual: piloto controlado pronto e cobrança implementada em sandbox (ativação em produção após o teste completo de assinatura). As migrações 001–053 estão aplicadas em produção (a 051, dos vales, aplicada em 2026-12-19, a 052, do pagamento de comissão, e a 053, da integridade do saldo e da idempotência do pagamento, aplicadas em 2026-12-20, todas com backup prévio), com Super Admin, suporte, convite por e-mail, fila de mensagens assistidas e fechamento mensal no ar. Os vales (adiantamentos) são persistidos no banco com isolamento por barbearia, estorno auditado e desconto no saldo do profissional. Limites atuais, explícitos na interface: **fechar o mês registra a conferência dos valores e não confirma pagamento de comissão**; o registro de pagamento efetivo por profissional e período está ativo em produção (migração 052 aplicada em 2026-12-20 com backup prévio), separado da conferência do fechamento; e o painel administrativo exibe **MRR contratado**, que não é receita recebida nem lucro. O livro de cobranças da assinatura (migração 054, aguardando aplicação em produção) registra cada cobrança do provedor com bruto, líquido e taxa somente quando informados, alimentado pelo webhook e reconciliado com o histórico da API do Asaas. A evolução para SaaS comercial em escala ainda depende de itens do [roadmap](#roadmap).

## Funcionalidades

### Painel do dono

- **Hoje:** saudação, indicadores do dia e linha do tempo da agenda.
- **Agenda:** visão do dia e faixa da semana, status de agendamento e criação manual.
- **Clientes:** busca sem acento, última visita, total gasto e histórico.
- **Vendas e comissões:** faturamento bruto, comissão calculada, vales persistidos por profissional com desconto no saldo estimado e relatórios com exportação.
- **Fechamento mensal e pagamento de comissão:** retrato dos valores por barbeiro para conferência, separado do registro de pagamento efetivo (valor pago, data, forma, responsável, pagamento parcial com teto no saldo e estorno auditado, migrações 052 e 053 aplicadas em produção em 2026-12-20; o banco recalcula comissão, vales e saldo a partir dos registros oficiais, ignorando os valores enviados pelo cliente como teto e retrato, com idempotência preservada entre tentativas).
- **Mensagens assistidas:** fila de mensagens prontas (confirmação, lembrete e retorno) abertas no WhatsApp via `wa.me` — o dono revisa e envia com um clique, sem custo de API e sem envio automático.
- **Gestão:** catálogo de serviços e barbeiros, horários de funcionamento, branding público, convite de barbeiro com aceite explícito (por e-mail via Resend, com link manual como alternativa) e tela de plano da assinatura.
- Onboarding guiado para criar a barbearia e checklist de prontidão do agendamento público.

### Painel do barbeiro

- Agenda própria, restrita ao próprio escopo autenticado.
- Criação manual de agendamento apenas para si, usando a sessão — nunca dados do formulário.
- Orientação clara quando o perfil está incompleto ou a sessão precisa ser renovada.

### Agendamento público (`/book/:slug`)

Fluxo em 4 passos — **Serviço → Profissional → Data e hora → Confirmação** — curto e pensado para o celular:

- stepper clicável para voltar, resumo fixo com serviço, profissional, data, duração e preço;
- faixa de 14 dias, horários agrupados em manhã/tarde/noite e estados completos (carregando, vazio e erro sempre com uma ação);
- nome e WhatsApp com máscara brasileira e validação no campo;
- tela de sucesso com adicionar ao calendário, enviar no WhatsApp e fazer outro agendamento;
- link inválido com tela de resgate própria, sem beco sem saída.

O fluxo público nunca lê a tabela de agendamentos: disponibilidade e criação passam por RPCs dedicadas e por endpoints de servidor na Vercel (`api/public-booking/*`).

### Cobrança por assinatura (Asaas)

- **Essencial:** R$ 49,90/mês, para 1–2 barbeiros.
- **Equipe:** R$ 79,90/mês, para 3–5 barbeiros.
- **14 dias grátis** na primeira assinatura, sem cartão.
- **Tolerância de 3 dias** após o vencimento, com a agenda funcionando normalmente.
- **Bloqueio suave** depois da tolerância: novos agendamentos pausam (público e interno), mas a agenda continua visível e agendamentos existentes podem ser editados, concluídos ou cancelados.
- Barbearias que já usavam o sistema sem assinatura seguem no _grandfather_, sem cobrança nem bloqueio.
- Endpoints somente de servidor em `api/billing/*`, webhook com token validado em tempo constante, processamento idempotente e tolerante a eventos fora de ordem, com reprocessamento de eventos pendentes e histórico de cobranças.
- `GET /api/billing/health` para diagnóstico de configuração sem expor segredos, com alerta no painel quando a cobrança está mal configurada.

A cobrança roda hoje em **sandbox**: a ativação em produção acontece depois do teste completo (assinar, pagar e cancelar em barbearia de teste), seguindo o [checklist de produção](./docs/checklist-producao.md).

Detalhes: [docs/billing-asaas.md](./docs/billing-asaas.md) e [docs/billing-foundation.md](./docs/billing-foundation.md).

### Operação da plataforma

- **Super Admin (`/admin`):** painel global somente leitura do dono do SaaS — barbearias, assinaturas, MRR contratado (não é receita recebida nem lucro), eventos de pagamento e trilha de auditoria. Ninguém vira Super Admin por cadastro ou convite: a concessão é manual, via SQL. Detalhes: [docs/super-admin.md](./docs/super-admin.md).
- **Suporte (`/suporte`):** papel separado e limitado, sem acesso financeiro, para diagnóstico de acesso, reenvio de convite e desbloqueio operacional — tudo com auditoria. Detalhes: [docs/suporte.md](./docs/suporte.md).

## Identidade visual

Direção **grafite/dourado** sobre papel neutro: títulos em Fraunces, interface em IBM Plex Sans, textos em pt-BR acentuados, alvos de toque de pelo menos 44px, foco visível e respeito a `prefers-reduced-motion`. Tokens e componentes-base são únicos no projeto — login, agendamento público e painel compartilham o mesmo sistema.

A marca é a **tesoura dourada em quadrado escuro arredondado** (`public/favicon.svg` e `public/brand-mark.svg`), com assinatura horizontal em `public/logo-horizontal.svg` e a navalha dourada em `public/navalha-ouro.svg` — tesoura ao lado do nome **JOB & COMISSÕES** em caixa alta. A tela de abertura (`index.html`) é animada em fundo escuro: letras vazadas ao fundo, tesoura cortando, crista sobre o nome e navalha dourada no lugar do sinal de e comercial, reluzindo ao fim da formação do nome; a animação é somente CSS e SVG, sem script inline, e respeita `prefers-reduced-motion`. Nome, cores e ícones do app instalado ficam em `public/site.webmanifest`, coerentes com a mesma marca. O cartão de compartilhamento do link (Instagram, WhatsApp e redes sociais) usa imagem própria de 1200×630 em fundo grafite, com a tesoura pequena na assinatura, o nome em caixa alta com régua dourada e a frase do produto; a fonte vetorial é `public/og-image.svg`, o PNG servido em `/og-image.png` é gerado no build por `scripts/build-og-image.mjs` a partir de `scripts/og-image.base64.txt`, e as meta tags Open Graph e Twitter Card ficam no `index.html` com URL absoluta de produção.

## Stack

| Camada | Tecnologias |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide |
| Backend gerenciado | Supabase Auth, Database (Postgres), RLS, Storage para branding |
| Endpoints de servidor | Vercel Functions consolidadas em 5 funções (`api/admin/*`, `api/billing/*`, `api/invitations/*`, `api/public-booking/*`, `api/support/*`), dentro do limite do plano Hobby |
| Pagamentos | Asaas (Pix e cartão), via servidor |
| E-mail transacional | Resend (convite de equipe), opcional, com link manual como alternativa |
| Anti-robô | Cloudflare Turnstile no agendamento público |
| Observabilidade | Sentry (opcional), logs técnicos sanitizados; resultados esperados de agendamento e autenticação não geram exceção |
| Exportação | jsPDF para relatórios |
| Qualidade | Vitest, Playwright, typecheck, `npm audit`, GitHub Actions |
| Deploy | Vercel |

## Segurança e multi-tenant

- Isolamento por `barbershop_id` com RLS tenant-aware em todas as tabelas operacionais.
- Dono opera a própria barbearia; barbeiro opera apenas o próprio escopo.
- Super Admin e suporte são papéis de plataforma separados dos papéis de barbearia, concedidos manualmente e com trilha de auditoria; dono e barbeiro não acessam `/admin` nem `/suporte`.
- Agendamento público sem `SELECT` público em `appointments`: disponibilidade por RPC estreita e criação por endpoint de servidor.
- Proteção contra abuso no booking: honeypot, tempo mínimo de preenchimento, validação e normalização de telefone brasileiro, **Turnstile ativo em produção** e regra de rate limit no WAF documentada.
- `Content-Security-Policy` ativa (enforcing) no deploy, com origens revisadas (Supabase, Sentry, Google Fonts e Turnstile).
- Chaves de servidor (`service_role`, Asaas, segredo do Turnstile, Resend) nunca vão para o frontend nem para logs; webhook do Asaas valida token em tempo constante e falha fechado sem configuração.
- Logs técnicos sanitizados, sem tokens, sessões ou dados pessoais; em produção sem Supabase configurado, o app falha fechado em vez de operar dados reais no navegador.

Modelo completo: [docs/security-model.md](./docs/security-model.md). Auditoria e plano de endurecimento do `service_role`: [docs/service-role-hardening.md](./docs/service-role-hardening.md).

## Como rodar localmente

Pré-requisitos: Node.js 22 (mesma versão da CI) e npm.

```bash
git clone https://github.com/leorecoa/Job-e-Comiss-es.git
cd Job-e-Comiss-es
npm install
cp .env.example .env
npm run dev
```

Acesse http://localhost:5173. Sem Supabase configurado, o app usa dados locais apenas para desenvolvimento e demonstração; em produção o comportamento esperado é falhar fechado.

Para um ambiente Supabase novo, revise e aplique a sequência completa de migrações `supabase/migrations/` (**001–053** aplicadas em produção, não reaplique) seguindo [docs/deployment.md](./docs/deployment.md) e [docs/supabase-local-development.md](./docs/supabase-local-development.md). Não aplique só o schema base: RLS, RPCs públicas, índice de conflito de horário, convites, cobrança, Super Admin, suporte e fechamento fazem parte do estado operacional.

O plano gratuito do Supabase não tem backup automático: a rotina é exportação manual, descrita em [docs/BACKUP_RESTORE.md](./docs/BACKUP_RESTORE.md).

## Variáveis de ambiente

Nomes apenas — valores reais ficam na Vercel/Supabase e nunca neste repositório. O arquivo [`.env.example`](./.env.example) é a referência comentada.

| Variável | Onde | Uso |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Frontend | URL do projeto Supabase |
| `VITE_SUPABASE_ANON_KEY` | Frontend | Chave pública (anon) do Supabase |
| `VITE_SENTRY_DSN` | Frontend | Monitoramento de erros (opcional) |
| `VITE_APP_ENVIRONMENT` | Frontend | Nome do ambiente (opcional) |
| `VITE_TURNSTILE_SITE_KEY` | Frontend | Chave pública do Turnstile |
| `SUPABASE_URL` | Servidor | URL do Supabase para os endpoints `api/*` |
| `SUPABASE_SERVICE_ROLE_KEY` | Servidor | Chave de serviço, somente servidor |
| `TURNSTILE_SECRET_KEY` | Servidor | Segredo do Turnstile, somente servidor |
| `ASAAS_API_KEY` | Servidor | Chave da API do Asaas |
| `ASAAS_WEBHOOK_TOKEN` | Servidor | Token do webhook do Asaas |
| `ASAAS_ENV` | Servidor | `sandbox` ou `production` |
| `RESEND_API_KEY` | Servidor | Chave do Resend para convite por e-mail (opcional) |
| `INVITATION_EMAIL_FROM` | Servidor | Remetente verificado do convite (opcional) |

Sem as chaves do Turnstile, do Asaas ou do Resend, os recursos correspondentes ficam desligados/indisponíveis sem quebrar o restante do app.

## Testes e qualidade

```bash
npm run validate   # testes + typecheck + build (Node, qualquer sistema operacional)
npm run check      # o mesmo conjunto, usado pela CI
npm run test       # somente Vitest
npm run test:db    # testes SQL contra Supabase de staging (ignorado sem staging)
npx playwright test
npm audit --audit-level=moderate
```

- **Vitest:** mais de 850 testes — regras de domínio, repositórios, booking público, cobrança, isolamento entre tenants e regressões de segurança.
- **Playwright:** fluxos críticos de autenticação, painel do dono, painel do barbeiro e agendamento público — executados na CI a cada push e pull request.
- **`test:db`:** aplica as migrações em um projeto Supabase de staging dedicado e roda os testes SQL de `supabase/tests/`; sem staging configurado, imprime "ignorado" e sai com sucesso, com travas para nunca apontar para produção.

Nenhum merge entra na `main` com a CI vermelha ou pendente.

## Estrutura do projeto

```txt
api/                  Endpoints de servidor (Vercel Functions, 5 funções)
  admin/              Super Admin da plataforma
  billing/            Assinatura, webhook e health da cobrança
  invitations/        Convite de equipe por e-mail
  public-booking/     Proxy do agendamento público
  support/            Módulo de suporte
components/           Telas e componentes (inclui public-booking/)
hooks/                Estado e fluxos reutilizáveis
lib/                  Infraestrutura compartilhada (clientes e utilidades de base)
services/             Repositórios (Supabase e fallback local de dev)
utils/                Funções puras e utilidades
public/               Favicon (tesoura), marca, logo horizontal, imagem de compartilhamento e manifesto do app
tests/                Vitest: unit, integration, security e contracts
e2e/                  Playwright: fluxos críticos
supabase/
  migrations/         Migrações 001–053 aplicadas em produção
  tests/              Testes SQL para staging
scripts/              Validação portável e test:db
docs/                 Documentação (índice em docs/README.md)
```

## Rotas principais

```txt
/                     Painel interno (dono ou barbeiro) ou entrada pública
/book/:slug           Agendamento público da barbearia
/book                 Agendamento público sem slug explícito
/agendar              Alias público
/onboarding           Criação inicial da barbearia do dono
/auth/reset-password  Redefinição de senha
/admin                Super Admin da plataforma (acesso restrito)
/suporte              Suporte da plataforma (acesso restrito)
```

## Documentação

O índice completo, organizado por tema, está em [docs/README.md](./docs/README.md). Comece por:

- [Arquitetura](./docs/ARCHITECTURE.md) — camadas, rotas, persistência e limites.
- [Cobrança Asaas](./docs/billing-asaas.md) — planos, sandbox, webhook e ativação.
- [Super Admin](./docs/super-admin.md) e [Suporte](./docs/suporte.md) — operação da plataforma, papéis e como ativar.
- [Onboarding](./docs/onboarding.md) — entrada da barbearia, trial, equipe e publicação do link.
- [Modelo de segurança](./docs/security-model.md) — isolamento por tenant e proteções.
- [Booking público](./docs/public-booking-vercel-proxy.md) — proxy, Turnstile e rate limit.
- [Deploy](./docs/deployment.md) — Vercel, variáveis e sequência de migrações.
- [Checklist de produção](./docs/checklist-producao.md) — ordem final de liberação.
- [Roadmap](./docs/ROADMAP.md) e [Changelog](./CHANGELOG.md).

## Roadmap

Próximos passos, em ordem de impacto:

1. Concluir a liberação em produção: concessão do Super Admin, Redirect URLs de redefinição de senha e conferência das telas, seguindo o [checklist de produção](./docs/checklist-producao.md).
2. Conferir os vales persistidos no app: lançar um vale de teste, ver o desconto no saldo e estornar.
3. Conferir o registro de pagamento de comissão no app (migrações 052 e 053 aplicadas em produção em 2026-12-20, com backup prévio): registrar pagamento parcial e integral, tentar acima do saldo, ver pago × pendente e estornar preservando o histórico.
4. Concluir o teste da cobrança no Asaas sandbox (assinar, pagar e cancelar em barbearia de teste), com livro de cobranças e reconciliação, e só depois ativar a cobrança em produção.
5. Validar o piloto controlado com uma barbearia real no uso diário.
6. Criar o projeto Supabase de staging para ativar o `test:db` de verdade na CI e rotina de backup.
7. Capturar screenshots públicas atualizadas, com dados fictícios.

Itens já entregues e critérios de priorização: [docs/ROADMAP.md](./docs/ROADMAP.md).

## Licença

Software proprietário — todos os direitos reservados. Este repositório não é open source: nenhum uso, cópia, modificação ou distribuição é permitido sem autorização prévia e por escrito do titular. Consulte o arquivo [LICENSE](./LICENSE).

## Autor

Desenvolvido por **Leandro Jessé** — barbeiro e desenvolvedor, Recife/PE.

GitHub: https://github.com/leorecoa
