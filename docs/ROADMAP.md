# Roadmap

Este roadmap organiza o que já foi entregue e as melhorias futuras por impacto e complexidade. Índice geral: [README.md](README.md).

## Já entregue

- Booking público por slug (`/book/:slug`) com proteção contra abuso e disponibilidade por RPC tenant-aware.
- Painel do dono e do barbeiro, agenda, catálogo por tenant, comissões, vales e relatórios PDF/CSV.
- Convite de barbeiro com aceite explícito e isolamento multi-tenant por `barbershop_id` com RLS.
- Cobrança por assinatura via Asaas: planos Essencial (R$ 49,90/mês, 1–2 barbeiros) e Equipe (R$ 79,90/mês, 3–5 barbeiros), 14 dias grátis, tolerância de 3 dias, bloqueio suave de novos agendamentos, limite de barbeiros por plano, webhook idempotente e tela de planos do dono — ver [billing-asaas.md](billing-asaas.md). Migrações 043–045 aplicadas, dentro da sequência completa 001–050; barbearias existentes sem assinatura seguem no grandfather.
- Redesign visual do painel (grafite/dourado), tela Hoje, Agenda com faixa da semana, Clientes com busca e histórico, Comissões dentro de Relatórios e componentes padronizados.
- Super Admin global (fase 3), módulo de suporte auditado (fase 4) e convite de equipe por e-mail via Resend opcional (fase 5) — ver [super-admin.md](super-admin.md), [suporte.md](suporte.md) e [onboarding.md](onboarding.md). Migrações 047–049 aplicadas em produção em 2026-12-18.
- Auditoria final de segurança e produção (fase 7): testes negativos consolidados de isolamento/RBAC e [checklist de produção](checklist-producao.md) com a ordem de liberação do piloto e da cobrança.
- Automação sem custo e fechamento financeiro (fase 6): fila de mensagens assistidas wa.me (confirmação, lembrete, cancelamento, inativos, opt-out, modelos editáveis), fechamento mensal por barbeiro com histórico pago/pendente e auditoria financeira — ver [automacao-financeiro.md](automacao-financeiro.md). Migração 050 aplicada em produção em 2026-12-18 (sequência completa 001–050 aplicada).

## Curto prazo

- Concluir a liberação em produção: redeploy, concessão do Super Admin, Redirect URLs e conferência das telas novas, seguindo o [checklist de produção](checklist-producao.md).
- Concluir o teste da cobrança Asaas em sandbox (assinar, pagar, cancelar em barbearia de teste) e só depois ativar a cobrança em produção.
- Validar o piloto controlado com uma barbearia real e coletar o retorno do uso diário.
- Capturar screenshots públicas atualizadas com dados fictícios.
- Documentar exemplos de relatório PDF e CSV.

## Médio prazo

- Envio automático de lembretes pela API oficial do WhatsApp (paga por conversa; hoje o envio é manual assistido e gratuito).
- Exportação de backup versionado com migrações.

## Longo prazo

- Controle de estoque de produtos.
- Dashboard de indicadores comerciais.
- Deploy com domínio próprio e monitoramento/observabilidade externa.
- Rate limit externo e CAPTCHA adicionais para o booking público, se o abuso justificar.

## Critérios de priorização

1. Protege dados financeiros ou reduz risco operacional.
2. Melhora fluxo diário de cadastro e fechamento.
3. Aumenta confiabilidade via testes e automação.
4. Melhora apresentação pública do projeto.
