# Job e Comissoes

SaaS multi-tenant para operação de barbearias, com foco em agenda, booking público, catálogo por tenant, barbeiros, serviços, controle operacional e cobrança por assinatura.

O projeto nasceu como uma ferramenta de controle interno e hoje opera como uma aplicacao React + Supabase com autenticacao, isolamento por `barbershop_id`, RLS tenant-aware e fluxos separados para owner, barber e cliente final.

<p align="left">
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=111827" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img src="https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white" />
  <img src="https://img.shields.io/badge/TailwindCSS-38B2AC?style=for-the-badge&logo=tailwind-css&logoColor=white" />
  <img src="https://img.shields.io/badge/Supabase-3FCF8E?style=for-the-badge&logo=supabase&logoColor=111827" />
  <img src="https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" />
  <img src="https://img.shields.io/badge/Playwright-2EAD33?style=for-the-badge&logo=playwright&logoColor=white" />
</p>

---

## Visao geral

O **Job e Comissoes** e uma SPA para gestao de barbearias com modelo SaaS multi-tenant.

O produto cobre tres frentes principais:

- operação interna da barbearia;
- booking público por slug em `/book/:slug`;
- isolamento de tenant por `barbershop_id`;
- cobrança por assinatura via Asaas (planos Essencial e Equipe).

Hoje o app já suporta agenda interna, catálogo por tenant, onboarding de owner, vinculação de barbeiro a usuário, painel próprio do barbeiro, configuração operacional da barbearia e assinatura recorrente via Asaas.

Classificacao atual:

```txt
MVP tecnico: concluido
Baseline piloto: concluida
Piloto controlado: pronto
SaaS comercial escalavel: ainda em evolucao
```

---

## Problema que resolve

Barbearias pequenas e medias costumam operar agenda, comissao, servicos e fechamento por planilha, caderno ou mensagens.

Esse fluxo tende a gerar:

- perda de historico operacional;
- calculo manual de comissao;
- agenda misturada entre profissionais;
- dificuldade para abrir booking publico sem expor dados internos;
- dependencia de ajustes manuais no banco para colocar uma nova barbearia em operacao;
- risco de mistura de dados entre tenants em uma evolucao SaaS mal isolada.

O Job e Comissoes centraliza essa operacao em uma unica aplicacao, com tenant isolation e fluxos separados por papel.

---

## Funcionalidades principais

- agenda interna com status de agendamento;
- booking publico por slug;
- catalogo de barbeiros por tenant;
- catalogo de servicos por tenant;
- configuracao de business hours e `slot_step_minutes` por barbearia;
- onboarding de owner e checklist operacional;
- empty states operacionais para tenants sem dados;
- branding publico da barbearia;
- convite de acesso ao barbeiro com aceite explicito;
- UX de convites com mensagens amigaveis;
- painel do barbeiro com agenda propria;
- criacao manual de agendamento pelo barbeiro usando a sessao autenticada;
- controle de faturamento bruto, comissao calculada, saldo estimado, vales e relatorios;
- mensagens operacionais para erros conhecidos;
- logs tecnicos contextualizados e sanitizados;
- persistencia em Supabase com fallback local apenas para dev/demo;
- autenticacao com roles `owner` e `barber`;
- isolamento multi-tenant por `barbershop_id`;
- assinatura via Asaas: Essencial R$ 49,90/mês (1–2 barbeiros) e Equipe R$ 79,90/mês (3–5 barbeiros), com 14 dias grátis, tolerância de 3 dias e bloqueio suave de novos agendamentos.

---

## Estado atual do produto

O Job e Comissoes esta em baseline piloto multi-tenant. O MVP tecnico esta concluido e o app esta pronto para piloto controlado, desde que o ambiente Supabase real esteja configurado e validado. A cobrança por assinatura via Asaas já está implementada (código e migrações 043–045 aplicadas; ativação em produção depende das chaves e do teste em sandbox). A evolução para SaaS comercial escalável ainda depende de convite formal de equipe, admin global e observabilidade externa.

Estado resumido:

```txt
MVP tecnico: concluido
Baseline piloto: concluida
Piloto controlado: pronto
SaaS comercial escalavel: ainda em evolucao
```

Estado funcional atual:

- multi-tenant por `barbershop_id`;
- booking publico por `/book/:slug`;
- onboarding guiado do owner para criar a propria barbearia;
- checklist operacional de readiness do booking;
- catalogo de barbeiros e servicos por tenant;
- business hours e `slot_step_minutes` por barbearia;
- branding publico por tenant;
- empty states para barbearias sem barbeiros, servicos, agenda ou dados financeiros;
- Vinculo comercial de barber exige convite e aceite explicito por `accept_team_invitation`; veja `docs/team-invitations.md`.
- UX de convites sem exposicao de detalhes internos;
- painel do barbeiro restrito a propria agenda;
- criacao manual de agendamento pelo barbeiro usando `authSession.barbershopId` e `authSession.barberId`;
- bloqueio de slug invalido no booking publico;
- validacao de payload no booking publico;
- bloqueio de horarios duplicados ativos por `barbershop_id`, `barber_id` e `start_at`;
- relatorios com nomenclatura explicita: faturamento bruto, comissao calculada e saldo estimado;
- mensagens humanas para erros operacionais conhecidos;
- logs tecnicos contextualizados e sanitizados para diagnostico;
- fail-closed em producao sem Supabase configurado;
- cobertura automatizada com Vitest e Playwright;
- otimizações de bundle inicial, splash/loading e render inicial;
- cobrança Asaas com tela de planos do dono, webhook idempotente, tolerância de 3 dias, bloqueio suave e limite de barbeiros por plano (barbearias existentes sem assinatura seguem no grandfather).

O fallback local existe para desenvolvimento e demonstracao. Em producao, o app nao deve operar dados reais sem Supabase configurado.

---

## Demonstracao

Deploy atual:

```txt
https://job-e-comiss-es.vercel.app
```

Rotas principais:

```txt
/                 painel interno ou fluxo publico conforme contexto
/book/:slug       booking publico da barbearia
/book             rota publica sem slug explicito
/agendar          alias publico
/onboarding       criacao inicial da barbearia do owner
```

Fluxo publico:

```txt
Cliente acessa /book/:slug
-> escolhe barbeiro
-> escolhe servico
-> escolhe data e horario
-> informa nome e telefone
-> confirma agendamento
```

Fluxo owner:

```txt
Owner entra no painel
-> configura barbearia
-> define dias/horarios
-> cria barbeiros
-> cria servicos
-> verifica checklist
-> usa o link /book/:slug
```

Fluxo barber:

```txt
Barber entra com conta vinculada
-> ve apenas a propria agenda
-> cria agendamento manual apenas para si
-> atualiza status do proprio fluxo operacional
```

---

## Arquitetura

A aplicacao separa interface, regras de negocio e persistencia por repositories.

```txt
Frontend React
|- rotas publicas
|  \- booking publico por slug
|
|- painel interno
|  |- owner
|  \- barber
|
|- camada de dominio
|  |- appointments
|  |- barbers
|  |- services
|  |- barbershops
|  \- finance
|
|- repositories
|  |- Supabase
|  \- fallback local para dev/demo
|
\- infraestrutura
   |- Supabase Auth
   |- Supabase Database
   |- Supabase RLS
   \- Vercel
```

Decisoes importantes:

- React + TypeScript no frontend;
- Supabase como backend gerenciado;
- repositories para separar UI e persistencia;
- fallback local apenas fora de producao;
- booking publico desacoplado de `appointments` completos;
- tenant isolation por `barbershop_id`.

---

## Stack

### Frontend

- React 19
- TypeScript
- Vite
- TailwindCSS
- Framer Motion
- jsPDF

### Backend as a Service

- Supabase Auth
- Supabase Database
- Supabase Row Level Security
- Supabase Storage para branding

### Qualidade

- Vitest
- Playwright
- TypeScript typecheck
- GitHub Actions

### Deploy

- Vercel

---

## Seguranca e multi-tenant

O app usa `barbershop_id` como chave principal de isolamento de tenant.

Modelo base:

```txt
barbershops
|- profiles
|- barbers
|- services
|- appointments
\- financial records
```

Pontos principais do modelo atual:

- RLS tenant-aware no Supabase;
- owner opera a propria barbearia;
- barber opera apenas o proprio escopo autenticado;
- booking publico nao faz `SELECT` publico em `appointments`;
- disponibilidade publica usa `public.get_public_appointment_slots(uuid)`;
- payload publico e validado antes de chegar ao Supabase;
- conflitos ativos de slot sao bloqueados no app e por indice unico parcial no banco;
- RPCs dedicadas para emissao, revogacao e aceite de convites;
- regressao automatizada para mutations sensiveis entre tenants;
- logs tecnicos sao sanitizados para evitar tokens, sessoes, headers e credenciais;
- fallback/localStorage nao deve ser tratado como auth de producao.

Limites importantes:

- isso nao significa seguranca absoluta;
- persistencia de sessao em SPA ainda merece hardening continuo contra XSS;
- CAPTCHA, rate limiting externo e observabilidade ainda podem evoluir.

Mais detalhes:

- [docs/security-model.md](./docs/security-model.md)
- [docs/team-invitations.md](./docs/team-invitations.md)
- [docs/production-error-visibility.md](./docs/production-error-visibility.md)
- [docs/deployment.md](./docs/deployment.md)

---

## Booking publico

O booking publico e tenant-aware e opera por slug.

Comportamento atual:

- carrega a barbearia por `/book/:slug`;
- lista apenas barbeiros ativos da barbearia;
- lista apenas servicos ativos da barbearia;
- usa business hours e `slot_step_minutes` da barbearia do slug;
- valida `barbershop_id`, `barber_id`, `service_id`, `start_at` e `end_at`;
- cria appointment sem exigir `SELECT` publico em `appointments`;
- bloqueia conflito de horario ativo para o mesmo barbeiro.
- exibe mensagens especificas para slug invalido, tenant incompleto, conflito de horario e falha tecnica.

O booking publico nao deve assumir tenant padrao silencioso em producao.

---

## Painel interno

O painel interno hoje ja diferencia claramente owner e barber.

### Owner

- cria e configura a propria barbearia;
- edita branding publico;
- define dias e horarios de funcionamento;
- define `slot_step_minutes`;
- cria, edita, remove ou desativa barbeiros e servicos;
- usa checklist operacional para readiness do booking;
- convida o barbeiro, que aceita explicitamente para vincular sua conta.
- recebe mensagens especificas para falhas de catalogo, configuracao, upload, agendamento e vinculo de barbeiro.

### Barber

- entra apenas com profile coerente;
- ve somente a propria agenda;
- cria agendamento manual apenas para o proprio `barberId`;
- usa `barbershopId` e `barberId` da sessao, nao do formulario.
- recebe orientacao clara quando o profile esta incompleto ou a sessao precisa ser renovada.

Fluxo operacional completo:

- [docs/owner-barber-operational-flow.md](./docs/owner-barber-operational-flow.md)

---

## Como rodar localmente

Clone o repositorio:

```bash
git clone https://github.com/leorecoa/Job-e-Comiss-es.git
cd Job-e-Comiss-es
```

Instale as dependencias:

```bash
npm install
```

Crie o arquivo de ambiente:

```bash
cp .env.example .env
```

Configure:

```txt
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Rode em desenvolvimento:

```bash
npm run dev
```

Acesse:

```txt
http://localhost:5173
```

Sem Supabase configurado, o app pode usar fallback local apenas em dev/demo. Em producao, o comportamento esperado e fail-closed.

Para configurar um ambiente Supabase novo, revise e aplique manualmente a sequencia documentada em [docs/deployment.md](./docs/deployment.md):

```txt
supabase/migrations (sequência completa 001–045; revisão e aplicação remota manuais)
```

Nao aplique apenas o schema base em producao; RLS tenant-aware, RPC publica de disponibilidade, indice de conflito e RPCs de convites fazem parte do estado operacional atual.

---

## Testes e qualidade

Cobertura atual:

- Vitest para regras de dominio, repositories e regressao de seguranca;
- Vitest para readiness, booking publico, RBAC, catalogo owner, vinculo de barbeiro, relatorios e visibilidade de erros;
- Playwright E2E para booking publico;
- Playwright E2E para painel do barbeiro;
- Playwright E2E para fluxo operacional do owner;
- testes de regressao para tenant isolation e mutations sensiveis;
- validacao de fail-closed sem Supabase em producao.
- validacao de mensagens amigaveis e logs sanitizados em erros operacionais.

Comandos principais:

```bash
npm run test
npm run typecheck
npm run build
npm run validate
npm run check
npm audit --audit-level=moderate
npx playwright test
```

Documentação relacionada:

- [Índice da documentação](./docs/README.md)
- [Cobrança Asaas](./docs/billing-asaas.md)
- [docs/security-model.md](./docs/security-model.md)
- [docs/dependency-audit.md](./docs/dependency-audit.md)
- [docs/owner-barber-operational-flow.md](./docs/owner-barber-operational-flow.md)
- [docs/team-invitations.md](./docs/team-invitations.md)
- [docs/performance-notes.md](./docs/performance-notes.md)
- [docs/production-error-visibility.md](./docs/production-error-visibility.md)

---

## Performance

Apos a baseline `v0.9.0-pilot`, o app recebeu um passe de performance focado no carregamento inicial:

- bundle inicial reduzido de aproximadamente 738 kB para 491 kB;
- gzip do chunk principal reduzido de aproximadamente 203 kB para 138 kB;
- warning do Vite sobre chunk maior que 500 kB deixou de aparecer;
- lazy loading aplicado em dashboards, modais e superficies internas;
- booking publico preservado como entrada direta para `/book/:slug`;
- splash e loading inicial foram reduzidos para nao dominar a primeira renderizacao;
- imagens do booking usam `decoding="async"` e a capa above-the-fold usa prioridade alta quando aplicavel.

Ultima medicao registrada em Lighthouse mobile simulation:

```txt
FCP         ~2.1s
LCP         ~3.3s
Speed Index ~2.1s
```

Esses numeros variam conforme rede, dispositivo, cache e dados carregados no tenant. As mudancas nao alteraram booking publico, dashboard owner, dashboard barber ou isolamento por tenant.

---

## Cobrança e assinatura (Asaas)

A assinatura recorrente via Asaas (Pix ou cartão) já está implementada:

- **Essencial:** R$ 49,90/mês, para 1–2 barbeiros;
- **Equipe:** R$ 79,90/mês, para 3–5 barbeiros;
- **14 dias grátis** na primeira assinatura, sem cartão;
- **tolerância de 3 dias** após o vencimento, com a agenda funcionando normalmente;
- **bloqueio suave** depois da tolerância: novos agendamentos pausam (booking público e agendamento interno), mas a agenda continua visível e agendamentos existentes podem ser editados, concluídos ou cancelados;
- barbearias que já usavam o sistema sem assinatura seguem no grandfather, sem cobrança nem bloqueio.

Endpoints somente de servidor em `api/billing/*` (`POST /api/billing/subscription` para assinar/trocar plano/cancelar e `POST /api/billing/webhook` para os eventos do Asaas, com token validado e processamento idempotente). Planos e assinaturas ficam em `commercial_plans` e `tenant_subscriptions`; as migrações de cobrança são a 043 (fundação), a 044 (integração Asaas) e a 045 (bloqueio suave), dentro da sequência completa 001–045.

Sem as chaves do Asaas configuradas na Vercel, os endpoints respondem indisponível e nenhuma barbearia é cobrada. Passo a passo de sandbox, webhook, variáveis e ativação em produção: [docs/billing-asaas.md](./docs/billing-asaas.md). Modelo de dados e estados: [docs/billing-foundation.md](./docs/billing-foundation.md).

---

## Limites atuais

O projeto ainda não implementa:

- convite formal por e-mail;
- admin global ou suporte operacional multi-tenant;
- observabilidade externa ou coleta centralizada de logs;
- rate limit externo e CAPTCHA;
- fluxo comercial completo para escala SaaS;
- hardening adicional de sessao e superficie de XSS.

---

## Roadmap

Proximos passos mais relevantes:

- validar piloto controlado com uma barbearia real;
- evoluir onboarding comercial da barbearia;
- concluir o teste da cobrança Asaas em sandbox e ativar a cobrança em produção;
- criar convite de equipe mais formal;
- criar admin global/suporte operacional;
- ampliar observabilidade e auditoria operacional fora do console;
- avaliar rate limiting e CAPTCHA para booking publico;
- endurecer ainda mais sessao e superficie de XSS;
- continuar polindo UX de onboarding, owner e barber.

---

## Screenshots

Screenshots reais podem ser adicionados em `docs/screenshots/` quando houver material atualizado do piloto. Os caminhos abaixo ficam reservados para imagens do produto, sem representar dados demo obrigatorios.

### Dashboard

![Dashboard](./docs/screenshots/dashboard.png)

### Agenda

![Agenda](./docs/screenshots/agenda.png)

### Booking publico

![Booking publico](./docs/screenshots/booking.png)

### Gestao de servicos

![Servicos](./docs/screenshots/services.png)

### Branding da barbearia

![Branding](./docs/screenshots/branding.png)

---

## Licença

Software proprietário — todos os direitos reservados. Este repositório não é open source: nenhum uso, cópia, modificação ou distribuição é permitido sem autorização prévia e por escrito do titular. Consulte o arquivo [LICENSE](./LICENSE).

---

## Autor

Desenvolvido por Leandro Jesse.

GitHub:

https://github.com/leorecoa
