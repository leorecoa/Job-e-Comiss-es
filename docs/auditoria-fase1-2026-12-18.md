# Auditoria — Fase 1 da finalização comercial (2026-12-18)

Diagnóstico técnico do Job & Comissões antes das fases 2–8 do plano de
finalização comercial. Método: leitura do repositório (código, migrações,
testes e documentação) e conferência do site publicado. Nenhuma migração
remota foi alterada, nenhuma dependência instalada e nenhum segredo exposto.

Estado conferido em 2026-12-18: página principal e `/book` respondendo 200,
CSP em modo enforcing ativa, Turnstile ativado em produção, migrações
001–045 sem lacunas, cobrança Asaas em sandbox aguardando o teste completo
(assinar, pagar, cancelar em barbearia descartável).

## Diagnóstico por módulo

| Módulo | Estado | Evidência |
|---|---|---|
| Super Admin global | Pendente | Não há papel de plataforma nem painel cross-tenant; só administração por barbearia (`components/Owner*.tsx`). |
| Suporte | Parcial (documental) | `SUPPORT.md` e menções no README/roadmap; sem tela, tabela ou histórico de atendimento no produto. |
| Cobrança Asaas | Implementado no código, parcial na ativação | `api/billing/*` (assinar/trocar/cancelar, webhook idempotente com token em tempo constante, health só com booleanos), migrações 043–045, planos Essencial R$ 49,90 (1–2 barbeiros) e Equipe R$ 79,90 (3–5), trial de 14 dias, tolerância de 3 dias, bloqueio suave, grandfather. Falta concluir o teste em sandbox e só depois ativar produção. |
| Segurança e isolamento | Implementado, hardening parcial | RLS por `barbershop_id`, RPCs `security definer`, booking público só pelo proxy, honeypot/tempo mínimo/telefone BR, Turnstile ativo, CSP enforcing, testes negativos de isolamento (pgTAP de tenant com 274 asserções). Residual: `service_role` ainda com grant amplo (plano em `service-role-hardening.md`, nada aplicado) e testes SQL fora da CI. |
| Onboarding e convites | Implementado | Onboarding do dono, checklist de configuração, convite de equipe com aceite explícito (migrações 032–034), recuperação de senha. Pendente operacional: Redirect URLs de recuperação no Supabase. |
| Automações | Pendente | Sem lembretes, confirmações ou notificações automáticas; hoje só links manuais de WhatsApp/calendário. |
| Financeiro e relatórios | Núcleo implementado, fechamento parcial | Comissões, vales, resumo mensal, exportação PDF/CSV. Sem fechamento mensal com trava de período, sem trilha de auditoria financeira (`audit_log`) e sem conciliação com o Asaas. |
| Monitoramento e backup | Parcial | Sentry de frontend desenhado com privacidade (opcional por DSN, sem alerta versionado); backup manual com runbook, sem automação nem PITR no plano atual; ensaio de restauração apenas parcial. |
| Testes | Implementado, gate incompleto | Vitest (unit/integration/security/contracts), typecheck, build, `npm audit` e 6 fluxos Playwright críticos na CI. Fora da CI: 3 e2e (inclui aceite de convite) e os testes SQL pgTAP (`test:db` opcional, depende de staging). |

## Riscos principais

1. Webhook ignorado consome o evento para sempre: se chegar antes de a
   assinatura ser gravada, o reenvio vira duplicado e o pagante pode ficar
   bloqueado até intervenção manual. Não há alerta nem reconciliação.
2. Ordem de eventos sem guarda de tempo: um vencimento antigo pode rebaixar
   uma assinatura já paga; excluir uma cobrança cancela a assinatura inteira.
3. Troca de plano/cancelamento atualizam o Asaas antes do banco, sem
   compensação — falha no meio gera divergência silenciosa.
4. Grandfather sem prazo: barbearias sem assinatura nunca são cobradas.
5. `service_role` com grant amplo: vazamento da chave ignora RLS.
6. Backup manual sem alerta de falha: a meta de recuperação não é garantia.
7. Documentação com estados contraditórios (corrigidos nesta fase os do
   Turnstile; restam `security-model.md`, `supabase-security-advisors.md`,
   `BACKUP_RESTORE.md` e `AGENTS.md` para atualizar).

## Plano das fases 2–8

| Fase | Entrega | Esforço | Custo |
|---|---|---|---|
| 2 — Cobrança sandbox | Teste completo guiado (assinar/pagar/webhook/cancelar), correções de webhook ignorado/ordem de eventos, alerta de eventos ignorados | Pequeno | Grátis (sandbox); produção só taxa por pagamento recebido |
| 3 — Super Admin | Papel de plataforma com RLS própria, lista de barbearias, assinaturas, MRR, busca, limites, auditoria administrativa | Médio | Grátis (código) |
| 4 — Suporte | Consulta de barbearias/assinaturas, reenvio de convite, desbloqueio autorizado, observações internas, tudo auditado | Médio | Grátis (código) |
| 5 — Onboarding | Fechar Redirect URLs, convites por e-mail com reenvio, métricas de ativação | Pequeno | Grátis no início (e-mail transacional em plano gratuito) |
| 6 — Automação e financeiro | Fechamento mensal com trava, auditoria financeira, lembretes/confirmações | Médio-grande | Lembrete manual grátis; WhatsApp automático cobra por conversa — só com receita |
| 7 — Segurança e produção | pgTAP na CI (staging), fase A do hardening de `service_role`, Sentry com alerta, backup agendado, ensaio de restauração completo | Médio | Staging/Supabase Pro ~US$ 25/mês quando houver pagantes; antes, grátis |
| 8 — Piloto comercial | 1 barbearia real + primeiros 5 pagantes, domínio próprio | Operacional | Domínio ~R$ 40/ano; Vercel Pro só se o tráfego pedir |

## Checklist de produção (antes de cobrar de verdade)

- [ ] Teste sandbox completo aprovado (fase 2)
- [ ] Chaves de produção do Asaas na Vercel + teste real de valor baixo
- [ ] Redirect URLs de recuperação de senha no Supabase
- [ ] Alerta de webhook ignorado/falhando
- [ ] Sentry ativo em produção com uma regra de alerta
- [ ] Backup agendado com alerta de falha e restauração ensaiada
- [ ] pgTAP rodando na CI contra staging
- [ ] Prazo definido para o fim do grandfather
