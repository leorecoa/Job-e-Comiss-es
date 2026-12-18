# Job & Comissões

SaaS multi-tenant para barbearias: agenda, agendamento público, catálogo por barbearia, comissões, vales, relatórios e cobrança por assinatura — em um único painel, com isolamento de dados por barbearia.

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

O **Job & Comissões** nasceu como ferramenta de controle interno de uma barbearia e hoje é uma aplicação React + Supabase em baseline de piloto multi-tenant: cada barbearia (tenant) opera isolada por `barbershop_id`, com Row Level Security (RLS) no banco e fluxos separados para dono, barbeiro e cliente final.

| Frente | O que cobre |
| --- | --- |
| Operação interna | Agenda, clientes, vendas, comissões, vales e relatórios |
| Agendamento público | Link `/book/:slug` em 4 passos, sem login para o cliente |
| Cobrança | Assinatura recorrente via Asaas, com planos, trial e bloqueio suave |

Estado atual: MVP técnico concluído, piloto controlado pronto e cobrança implementada (sandbox configurado; ativação em produção após o teste de assinatura). A evolução para SaaS comercial em escala ainda depende de itens do [roadmap](#roadmap).

## Funcionalidades

### Painel do dono

- **Hoje:** saudação, indicadores do dia e linha do tempo da agenda.
- **Agenda:** visão do dia e faixa da semana, status de agendamento e criação manual.
- **Clientes:** busca sem acento, última visita, total gasto e histórico.
- **Vendas e comissões:** faturamento bruto, comissão calculada, saldo estimado, vales e relatórios com exportação.
- **Gestão:** catálogo de serviços e barbeiros, horários de funcionamento, branding público, convite de barbeiro com aceite explícito e tela de plano da assinatura.
- Onboarding guiado para criar a barbearia e checklist de prontidão do agendamento público.

### Painel do barbeiro

- Agenda própria, restrita ao próprio escopo autenticado.
- Criação manual de agendamento apenas para si, usando a sessão — nunca dados do formulário.
- Orientação clara quando o perfil está incompleto ou a sessão precisa ser renovada.

### Agendamento público (`/book/:slug`)

Fluxo em 4 passos — **Serviço → Profissional → Data e hora → Confirmação** — pensado para o celular, em menos de 60 segundos:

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
- Endpoints somente de servidor em `api/billing/*`, webhook com token validado e processamento idempotente, e `GET /api/billing/health` para diagnóstico de configuração sem expor segredos.

Detalhes: [docs/billing-asaas.md](./docs/billing-asaas.md) e [docs/billing-foundation.md](./docs/billing-foundation.md).

## Identidade visual

Direção **grafite/dourado** sobre papel neutro: títulos em Fraunces, interface em IBM Plex Sans, textos em pt-BR acentuados, alvos de toque de pelo menos 44px, foco visível e respeito a `prefers-reduced-motion`. Tokens e componentes-base são únicos no projeto — login, agendamento público e painel compartilham o mesmo sistema.

## Stack

| Camada | Tecnologias |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide |
| Backend gerenciado | Supabase Auth, Database (Postgres), RLS, Storage para branding |
| Endpoints de servidor | Vercel Functions (`api/public-booking/*`, `api/billing/*`) |
| Pagamentos | Asaas (Pix e cartão), via servidor |
| Anti-robô | Cloudflare Turnstile no agendamento público |
| Qualidade | Vitest, Playwright, typecheck, `npm audit`, GitHub Actions |
| Deploy | Vercel |

## Segurança e multi-tenant

- Isolamento por `barbershop_id` com RLS tenant-aware em todas as tabelas operacionais.
- Dono opera a própria barbearia; barbeiro opera apenas o próprio escopo.
- Agendamento público sem `SELECT` público em `appointments`: disponibilidade por RPC estreita e criação por endpoint de servidor.
- Proteção contra abuso no booking: honeypot, tempo mínimo de preenchimento, validação e normalização de telefone brasileiro, **Turnstile ativo em produção** e regra de rate limit no WAF documentada.
- `Content-Security-Policy` ativa (enforcing) no deploy, com origens revisadas (Supabase, Sentry, Google Fonts e Turnstile).
- Chaves de servidor (`service_role`, Asaas, segredo do Turnstile) nunca vão para o frontend nem para logs; webhook do Asaas valida token em tempo constante e falha fechado sem configuração.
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

Para um ambiente Supabase novo, revise e aplique a sequência completa de migrações `supabase/migrations/` (**001–050**; em produção, 001–045 aplicadas e 046–050 aguardando a ordem do [checklist de produção](./docs/checklist-producao.md)) seguindo [docs/deployment.md](./docs/deployment.md) e [docs/supabase-local-development.md](./docs/supabase-local-development.md). Não aplique só o schema base: RLS, RPCs públicas, índice de conflito de horário, convites e cobrança fazem parte do estado operacional.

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

Sem as chaves do Turnstile ou do Asaas, os recursos correspondentes ficam desligados/indisponíveis sem quebrar o restante do app.

## Testes e qualidade

```bash
npm run validate   # testes + typecheck + build (Node, qualquer sistema operacional)
npm run check      # o mesmo conjunto, usado pela CI
npm run test       # somente Vitest
npm run test:db    # testes SQL contra Supabase de staging (ignorado sem staging)
npx playwright test
npm audit --audit-level=moderate
```

- **Vitest:** regras de domínio, repositórios, booking público, cobrança, isolamento entre tenants e regressões de segurança.
- **Playwright:** fluxos críticos de autenticação, painel do dono, painel do barbeiro e agendamento público — executados na CI a cada push e pull request.
- **`test:db`:** aplica as migrações em um projeto Supabase de staging dedicado e roda os testes SQL de `supabase/tests/`; sem staging configurado, imprime “ignorado” e sai com sucesso, com travas para nunca apontar para produção.

Nenhum merge entra na `main` com a CI vermelha ou pendente.

## Estrutura do projeto

```txt
api/                  Endpoints de servidor (Vercel Functions)
  billing/            Assinatura, webhook e health da cobrança
  public-booking/     Proxy do agendamento público
components/           Telas e componentes (inclui public-booking/)
hooks/                Estado e fluxos reutilizáveis
services/             Repositórios (Supabase e fallback local de dev)
utils/                Funções puras e utilidades
tests/                Vitest: unit, integration, security e contracts
e2e/                  Playwright: fluxos críticos
supabase/
  migrations/         Migrações 001–050
  tests/              Testes SQL para staging
scripts/              Validação portável e test:db
docs/                 Documentação (índice em docs/README.md)
```

## Rotas principais

```txt
/                 Painel interno (dono ou barbeiro) ou entrada pública
/book/:slug       Agendamento público da barbearia
/book             Agendamento público sem slug explícito
/agendar          Alias público
/onboarding       Criação inicial da barbearia do dono
/auth/reset-password  Redefinição de senha
```

## Documentação

O índice completo, organizado por tema, está em [docs/README.md](./docs/README.md). Comece por:

- [Arquitetura](./docs/ARCHITECTURE.md) — camadas, rotas, persistência e limites.
- [Cobrança Asaas](./docs/billing-asaas.md) — planos, sandbox, webhook e ativação.
- [Modelo de segurança](./docs/security-model.md) — isolamento por tenant e proteções.
- [Booking público](./docs/public-booking-vercel-proxy.md) — proxy, Turnstile e rate limit.
- [Deploy](./docs/deployment.md) — Vercel, variáveis e sequência de migrações.
- [Roadmap](./docs/ROADMAP.md) e [Changelog](./CHANGELOG.md).

## Roadmap

Próximos passos, em ordem de impacto:

1. Concluir o teste da cobrança no Asaas sandbox (assinar, pagar e cancelar em barbearia de teste) e só depois ativar a cobrança em produção.
2. Validar o piloto controlado com uma barbearia real no uso diário.
3. Criar o projeto Supabase de staging para ativar o `test:db` de verdade na CI.
4. Capturar screenshots públicas atualizadas, com dados fictícios.
5. Aplicar as migrações 046–050 e liberar o piloto seguindo o [checklist de produção](./docs/checklist-producao.md) (Super Admin, suporte, convite por e-mail, fila de mensagens assistidas e fechamento mensal já entregues nas fases 3–6).

Itens já entregues e critérios de priorização: [docs/ROADMAP.md](./docs/ROADMAP.md).

## Licença

Software proprietário — todos os direitos reservados. Este repositório não é open source: nenhum uso, cópia, modificação ou distribuição é permitido sem autorização prévia e por escrito do titular. Consulte o arquivo [LICENSE](./LICENSE).

## Autor

Desenvolvido por **Leandro Jessé** — barbeiro e desenvolvedor, Recife/PE.

GitHub: https://github.com/leorecoa
