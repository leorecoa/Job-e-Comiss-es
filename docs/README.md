# Documentação — Job e Comissões

Índice da documentação do projeto. Comece pelo [README principal](../README.md) para visão geral, stack e comandos.

## Produto e operação

- [product.md](product.md) — definição do produto.
- [detalhes-do-produto.md](detalhes-do-produto.md) — detalhe de comportamento de agendamento, presença pública, cobrança, convite, aplicativo e segurança, fora da vitrine do README.
- [ROADMAP.md](ROADMAP.md) — entregas recentes e próximos passos.
- [owner-barber-operational-flow.md](owner-barber-operational-flow.md) — fluxo operacional de dono e barbeiro.
- [owner-barbershop-onboarding.md](owner-barbershop-onboarding.md) — onboarding da barbearia do dono.
- [owner-catalog-management.md](owner-catalog-management.md) — catálogo de barbeiros e serviços.
- [owner-operational-settings.md](owner-operational-settings.md) — configurações operacionais.
- [team-invitations.md](team-invitations.md) — convite de barbeiro com aceite explícito.
- [onboarding.md](onboarding.md) — fluxo de entrada/ativação (fase 5): cadastro, plano, teste de 14 dias, equipe, serviços, horários, publicação do link, assinatura, convite por e-mail e Redirect URLs.
- [BACKUP_RESTORE.md](BACKUP_RESTORE.md) — backup manual gratuito, validação e ensaio de restauração.
- [pilot-release-checklist.md](pilot-release-checklist.md) — checklist do piloto controlado.
- [checklist-producao.md](checklist-producao.md) — ordem final de liberação (fase 7): backup, super admin, sandbox e cobrança real.
- [checklist-operacao-producao.md](checklist-operacao-producao.md) — operação contínua de produção: backup antes de migração, merge só com CI verde, Sentry, segredos só em painel e o que nunca fazer.
- [auditoria-comercial-final.md](auditoria-comercial-final.md) — verificação final das correções comerciais de 2026-12-26, resultado teste a teste e riscos restantes (migrações 001–061 aplicadas em produção).

## Cobrança e assinatura (Asaas)

- [billing-asaas.md](billing-asaas.md) — integração Asaas, tela de planos do dono, webhook, sandbox e ativação em produção (planos Essencial R$ 49,90/mês e Equipe R$ 79,90/mês, 14 dias grátis, tolerância de 3 dias, bloqueio suave).
- [billing-foundation.md](billing-foundation.md) — modelo de dados e estados da assinatura (`commercial_plans`, `tenant_subscriptions`).
- [commercial-access-policy.md](commercial-access-policy.md) — política de acesso comercial e estados da assinatura.
- [plano-homologacao-comercial.md](plano-homologacao-comercial.md) — validação da cobrança real com pagamento de baixo valor: clique único, conferência de webhook e livro, cancelamento, estorno, rollback e critérios para anunciar pago.
- [tenant-plan-foundation.md](tenant-plan-foundation.md) — fundação de planos por tenant.
- [super-admin.md](super-admin.md) — painel global do dono do SaaS (fase 3): permissão, MRR, auditoria e como ativar.
- [suporte.md](suporte.md) — módulo de suporte (fase 4): papéis distintos, permissões limitadas, diagnóstico de acesso, reenvio de convite, desbloqueio operacional, auditoria e como ativar.

## Arquitetura, segurança e deploy

- [ARCHITECTURE.md](ARCHITECTURE.md) — camadas, rotas, persistência, cobrança e limites atuais.
- [security-model.md](security-model.md) — modelo de segurança e isolamento por tenant.
- [deployment.md](deployment.md) — deploy na Vercel, variáveis e sequência de migrações 001–061.
- [rollback-e-revogacao.md](rollback-e-revogacao.md) — voltar deploy, trocar variáveis e revogar chaves (Asaas, webhook, Supabase, Stripe fora do lugar e Turnstile) sem registrar valor de segredo.
- [decisions.md](decisions.md) — decisões registradas.
- [dependency-audit.md](dependency-audit.md) — auditoria de dependências.
- [performance-notes.md](performance-notes.md) — notas de performance.
- [production-error-visibility.md](production-error-visibility.md) — visibilidade de erros em produção.
- [privacy-safe-production-observability.md](privacy-safe-production-observability.md) — observabilidade com privacidade.
- [branded-design-system.md](branded-design-system.md) — sistema visual grafite/dourado.
- [play-store.md](play-store.md) — empacotamento Android (Trusted Web Activity), pacote, URL inicial, vínculo de domínio (`assetlinks.json`) e endereços públicos de privacidade e exclusão de conta.
- [exclusao-de-conta.md](exclusao-de-conta.md) — exclusão da própria conta, confirmação forte, página pública de pedido, desenho de apagamento/anonimização/retenção e estado da migração 055.

## Booking público

- [public-booking-tenant-contract.md](public-booking-tenant-contract.md) — contrato do booking por tenant.
- [public-booking-abuse-protection.md](public-booking-abuse-protection.md) — proteção contra abuso no booking público.
- [public-booking-branding.md](public-booking-branding.md) — branding público da barbearia.
- [public-booking-vercel-proxy.md](public-booking-vercel-proxy.md) — proxy do booking na Vercel.
- [public-appointment-creation-rpc-rollout.md](public-appointment-creation-rpc-rollout.md) — RPC de criação pública de agendamento.
- [public-appointment-entity-id-hardening.md](public-appointment-entity-id-hardening.md) — endurecimento de IDs no fluxo público.
- [internal-appointment-access.md](internal-appointment-access.md) — acesso interno a agendamentos.

## Supabase e dados

- [supabase-local-development.md](supabase-local-development.md) — desenvolvimento local com Supabase.
- [supabase-security-advisors.md](supabase-security-advisors.md) — advisors de segurança do Supabase.
- [supabase-tenant-isolation-validation.md](supabase-tenant-isolation-validation.md) — validação do isolamento por tenant.
- [service-role-hardening.md](service-role-hardening.md) — plano de endurecimento da credencial de serviço.
- [atomic-owner-onboarding.md](atomic-owner-onboarding.md) — onboarding atômico do dono.
- [profile-mutation-security.md](profile-mutation-security.md) — segurança de mutação de perfis.
- [supabase-backup-recovery-runbook.md](supabase-backup-recovery-runbook.md) — runbook de backup e recuperação: rotina manual gratuita, ensaio em PostgreSQL descartável pelo contrato na CI e portões de Auth/Storage.
- [barbershop-business-hours.md](barbershop-business-hours.md) — horários de funcionamento por barbearia.
- [barbershop-financial-timezone-rollout.md](barbershop-financial-timezone-rollout.md) — fuso horário financeiro.
- [transactional-financial-completion.md](transactional-financial-completion.md) — conclusão financeira transacional.
- [white-label-barbershop-settings.md](white-label-barbershop-settings.md) e [white-label-storage-upload.md](white-label-storage-upload.md) — white-label e upload de branding.

Os arquivos `supabase-*-applied.md`, `supabase-*-plan.*` e os `.sql` desta pasta são registros históricos/de referência da aplicação manual das migrações (sequência completa 001–050 em `supabase/migrations/`); servem para auditoria e não substituem a revisão antes de aplicar SQL em outro projeto.

## Processo

- [auditoria-fase1-2026-12-18.md](auditoria-fase1-2026-12-18.md) — diagnóstico e plano das fases 2–8 da finalização comercial.

- [RELEASE_PROCESS.md](RELEASE_PROCESS.md) — processo de release.
- [ISSUE_LABELS.md](ISSUE_LABELS.md) — labels de issues e pull requests.
- [../CHANGELOG.md](../CHANGELOG.md) — histórico de entregas.
