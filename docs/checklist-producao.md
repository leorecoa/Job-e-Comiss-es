# Checklist de produção final (fase 7)

Estado atual: código completo e mergeado com CI verde; migrações
**001–061 aplicadas em produção**, com backup prévio nas últimas;
Turnstile e CSP ativos; cobrança validada em sandbox e conta de
produção do provedor configurada, ainda sem anúncio de cobrança paga
para clientes. Este documento é o registro da ordem de liberação; a
operação contínua está em
[checklist-operacao-producao.md](checklist-operacao-producao.md), a
verificação comercial final em
[auditoria-comercial-final.md](auditoria-comercial-final.md) e a
validação com pagamento real em
[plano-homologacao-comercial.md](plano-homologacao-comercial.md).

> Nunca cole chave, token ou senha no chat, no GitHub ou em print. Valores
> são digitados só nos painéis do Supabase, da Vercel, do Asaas e do Resend.

## Recomendação de liberação

- **Piloto (1 barbearia real, sem cobrar): liberar** depois dos passos
  1, 3 e 4 abaixo (backup, super admin, Redirect URLs) e das
  conferências de tela do passo 7.
- **Cobrança real: não liberar** antes do teste sandbox completo do
  passo 5 (assinar → pagar → webhook → cancelar em barbearia descartável)
  e do teste de valor baixo do passo 6. Cobrar antes disso arrisca cliente
  pagante bloqueado sem reconciliação provada.
- **Venda aberta (vários pagantes):** só depois do piloto rodar alguns dias
  sem incidente e com o backup do passo 1 virando rotina (ver
  Monitoramento e backup).

## Passo 1 — Backup antes de qualquer mudança

1. Faça o backup lógico do banco seguindo
   [supabase-backup-recovery-runbook.md](supabase-backup-recovery-runbook.md)
   (seção "Create a logical backup") e guarde o arquivo fora do Supabase.
2. Anote data/hora do backup. Se algo der errado em mudanças futuras, a volta é
   esse arquivo — não existe PITR no plano atual.
3. Repita o backup antes de cada passo que mexe em produção (novas
   migrações e ativação da cobrança).

## Passo 2 — Migrações 046–055 aplicadas em produção (concluído)

As migrações 046–050 foram aplicadas em produção em 2026-12-18, a 051
em 2026-12-19, a 052 e a 053 em 2026-12-20 e a 054 e a 055 em
2026-12-21, nesta ordem, e constam no histórico de migrações do
Supabase (55 migrações registradas, 001–055). **Não reaplique** estes arquivos em
produção. Em um ambiente novo, aplique a sequência completa na ordem, um
arquivo por vez, conferindo que a última consulta de cada um retorna só
`true`:

1. `20260809004600_billing_webhook_robustness.sql` — webhook que não perde
   evento fora de ordem.
2. `20260809004700_platform_super_admin.sql` — Super Admin global.
3. `20260809004800_platform_support.sql` — módulo de suporte.
4. `20260809004900_invitation_email_context.sql` — convite por e-mail.
5. `20260809005000_message_queue_and_financial_closing.sql` — fila de
   mensagens, fechamento mensal e auditoria financeira.
6. `20260809005100_barber_advances.sql` — vales persistidos por
   profissional, com estorno auditado e desconto no saldo (aplicada em
   2026-12-19, com backup prévio e verificação retornando só `true`).
7. `20260809005200_commission_payments.sql` — pagamento efetivo de
   comissão por profissional e período, separado do fechamento, com
   pago × pendente e estorno auditado (aplicada em 2026-12-20, com
   backup prévio e verificação de RLS e permissões).
8. `20260809005300_commission_payment_balance_integrity.sql` —
   integridade do saldo do pagamento de comissão recalculado no banco a
   partir dos registros oficiais e idempotência reforçada (aplicada em
   2026-12-20, com backup prévio e verificação de permissões).
9. `20260809005400_billing_charges_ledger.sql` — livro de cobranças da
   assinatura com reconciliação com o provedor, escrita somente do
   servidor e resumo restrito ao Super Admin (aplicada em 2026-12-21,
   com backup prévio e verificação de RLS e permissões).

Sem uma migração, o recurso correspondente degrada sem quebrar o app
(painéis somem, convite segue pelo link manual, marcações de mensagem
ficam no aparelho). Em produção, as nove já estão aplicadas; não
reaplique nenhum destes arquivos.

### Migração 051 — vales persistidos (aplicada em 2026-12-19)

A migração `20260809005100_barber_advances.sql` foi aplicada em produção
em 2026-12-19, com backup prévio, verificação retornando só `true` e
histórico em 51 migrações. Os vales persistidos estão ativos, com
desconto no saldo do profissional. **Não reaplique** o arquivo.

Conferência pendente no app: registrar um vale de teste para um
profissional, ver o desconto no saldo e nas comissões, estornar o vale
e confirmar que ele sai do saldo preservando o histórico.

### Migração 052 — pagamento de comissão (aplicada em 2026-12-20)

A migração `20260809005200_commission_payments.sql` foi aplicada em
produção em 2026-12-20, com backup prévio, verificação de RLS ativa,
acesso anônimo negado, escrita direta do cliente negada e funções de
registro e estorno executáveis apenas por usuário autenticado, com
histórico em 52 migrações. O registro de pagamento efetivo de comissão
está ativo, separado da conferência do fechamento mensal. **Não
reaplique** o arquivo.

Conferência pendente no app: registrar um pagamento de comissão,
conferir pago × pendente na tabela e nos CSVs, estornar e confirmar
que o histórico permanece.

### Migração 053 — integridade do saldo do pagamento (aplicada em 2026-12-20)

A migração `20260809005300_commission_payment_balance_integrity.sql` foi
aplicada em produção em 2026-12-20, com backup prévio, substituindo
apenas a função de registro de pagamento: o banco recalcula comissão,
vales e saldo a partir dos registros oficiais e usa esse saldo como teto
e retrato, ignorando os valores enviados pelo cliente. A idempotência
preserva a chave entre tentativas da mesma intenção e recusa payload
diferente com a mesma chave. Verificação de RLS e permissões retornando
só `true`, dados intactos e histórico em 53 migrações. **Não reaplique**
o arquivo.

Conferência pendente no app: registrar pagamento parcial e integral,
tentar acima do saldo, conferir pago × pendente, estornar e registrar
pagamento após o estorno.

### Migração 054 — livro de cobranças (aplicada em 2026-12-21)

A migração `20260809005400_billing_charges_ledger.sql` foi aplicada em
produção em 2026-12-21, com backup prévio, criando `billing_charges`
com RLS ativa sem políticas de cliente, leitura direta negada, gravação
somente do servidor e resumo restrito ao Super Admin. Dados existentes
intactos e histórico em 54 migrações. O livro de cobranças está ativo;
cobranças anteriores entram pela reconciliação com o provedor. **Não
reaplique** o arquivo.

Conferência pendente no app: abrir `/admin` e conferir a seção de
receita das assinaturas separada do MRR contratado.

A migração `20260809005500_account_deletion.sql` foi aplicada em
produção em 2026-12-21, com backup prévio, criando a função
transacional `delete_own_account_data`, executável apenas pelo
servidor. Dados existentes intactos e histórico em 55 migrações. A
exclusão da própria conta dentro do sistema está ativa, com página
pública de pedido em `/excluir-conta` e política de privacidade em
`/privacidade`. **Não reaplique** o arquivo.

## Passo 3 — Tornar-se super admin

Siga [super-admin.md](super-admin.md), seção "Passo a passo": `insert` em
`platform_admins` com o e-mail da sua conta do app, confira a listagem e
abra `/admin`. Para dar papel de suporte a outra pessoa depois, ver
[suporte.md](suporte.md).

## Passo 4 — Redirect URLs e e-mail de convite (opcional)

1. **Redirect URLs:** [onboarding.md](onboarding.md), passo 1 — Site URL de
   produção e `…/auth/reset-password` + `…/auth/callback` liberadas; teste
   "Esqueci minha senha" de ponta a ponta.
2. **Resend (opcional, plano gratuito):** [onboarding.md](onboarding.md),
   passo 3 — `RESEND_API_KEY` e `INVITATION_EMAIL_FROM` na Vercel
   (Production, sem prefixo `VITE_`), redeploy e teste real de envio e
   reenvio. Sem isso, o convite continua pelo link manual.

## Passo 5 — Teste sandbox completo do Asaas

Em barbearia **descartável** (nunca na sua real), com `ASAAS_ENV=sandbox`:

1. Assinar um plano pela tela de planos do dono.
2. Pagar a cobrança de teste no Asaas sandbox.
3. Conferir: webhook chegou, assinatura ficou ativa, painel sem alerta de
   cobrança (o health da cobrança responde `ready`).
4. Cancelar e conferir o estado final.
5. Conferir os logs da Vercel: nenhum `BILLING_WEBHOOK_UNMATCHED` sem
   explicação (evento não casado fica pendente no banco e reprocessa —
   ver [billing-asaas.md](billing-asaas.md)).

Só avance com os cinco itens verdes.

## Passo 6 — Chaves de produção e teste de valor baixo

1. Backup novo (passo 1).
2. Na Vercel (Production): chave e token de **produção** do Asaas e
   `ASAAS_ENV=production`; redeploy. Webhook de produção apontando para
   `/api/billing/webhook` com o mesmo token.
3. Assine com uma barbearia sua de teste, pague de verdade o menor valor
   possível, confira ativação pelo webhook e cancele/estorne.
4. Só então abra a cobrança para clientes.

## Passo 7 — Conferências de tela (antes do piloto)

- [ ] Site e `/book` da barbearia piloto abrindo; agendamento de teste
      completo (com Turnstile) cai na agenda certa.
- [ ] Dono entra, vê Hoje/Agenda/Clientes/Comissões; barbeiro convidado
      entra e vê só a própria agenda.
- [ ] `/admin` mostra as barbearias e números batendo com o conhecido.
- [ ] Suporte (se houver segundo usuário) abre a barbearia sem ver
      financeiro/comissões.
- [ ] Mensagens: fila aparece, botão abre o WhatsApp com texto pronto,
      "Já enviei" tira da fila; opt-out respeitado.
- [ ] Fechamento mensal: fechar e reabrir um mês de teste registra na
      auditoria; a tela deixa claro que fechar não confirma pagamento de
      comissão; os vales registrados (migração 051 aplicada) são
      descontados do saldo.
- [ ] Vales: lançar um vale de teste, ver o desconto no saldo do
      profissional e estornar, confirmando que o histórico é preservado.
- [ ] "Esqueci minha senha" chega e abre a tela de nova senha.

## Monitoramento e backup (sem custo novo)

- **Erros do frontend — Sentry opcional:** já implementado com privacidade
  (sem PII, sem replay, sem corpo de requisição); liga só com
  `VITE_SENTRY_DSN` na Vercel. Passo a passo e validação em
  [privacy-safe-production-observability.md](privacy-safe-production-observability.md).
  Ao ligar, crie **uma regra de alerta** no Sentry (e-mail para erro novo
  em produção) — sem alerta, o monitoramento não avisa ninguém.
- **Falha de cobrança:** três sinais já existentes — alerta na tela de
  planos quando o health não está `ready`, log estruturado
  `BILLING_WEBHOOK_UNMATCHED` na Vercel (só metadados, sem payload/token/
  dado pessoal) e eventos pendentes gravados no banco pela migração 046
  para reprocessamento. Rotina: olhar os logs da Vercel após cada
  pagamento real nos primeiros dias.
- **Disponibilidade:** sem custo, confira manualmente site e `/book`
  após cada deploy; um monitor externo gratuito (ping HTTP) pode ser
  ligado quando houver pagantes — não é pré-requisito do piloto.
- **Backup:** manual pelo runbook
  ([supabase-backup-recovery-runbook.md](supabase-backup-recovery-runbook.md)),
  incluindo o ensaio de restauração local já documentado. Limite honesto:
  sem automação nem alerta de falha no plano atual — a rotina (ex.: toda
  segunda-feira e antes de mudança em produção) é o que protege. Backup
  agendado/PITR entra com o Supabase Pro (~US$ 25/mês) quando houver
  pagantes que justifiquem.
- **Exportação por barbearia:** relatórios PDF/CSV e o CSV do fechamento
  mensal já servem como cópia dos números do mês para o dono.

## Riscos restantes (documentados, sem correção nesta fase)

1. **`service_role` com grant amplo** em tabelas antigas: quem vazar a
   chave ignora RLS. Plano de redução em
   [service-role-hardening.md](service-role-hardening.md) (fase A proposta,
   não aplicada). Mitigação atual: chave só no servidor da Vercel, nunca
   no navegador nem no repositório.
2. **Testes SQL (pgTAP) fora da CI:** o isolamento em tempo de execução é
   provado por `npm run test:db` contra staging/local; na CI rodam Vitest
   (inclui os testes negativos consolidados da fase 7), typecheck, build,
   `npm audit` e Playwright crítico. Ativar staging é o passo 3 do
   roadmap.
3. **Rate limiting só no booking público** (honeypot + Turnstile + limite
   no banco). Endpoints autenticados (admin/suporte/cobrança/convite)
   dependem de sessão válida e dos limites do Supabase/Vercel; reenvio de
   convite por e-mail é ação do dono sobre o próprio tenant. Revisar se
   houver abuso.
4. **Parceiras fundadoras sem prazo:** as barbearias do piloto estão
   registradas explicitamente como fundadoras sem cobrança nem limite
   (migração 056); encerrar esse benefício é decisão comercial com ato
   administrativo explícito, não efeito colateral de fluxo do dono.
5. **Backup manual sem alerta:** ver acima; risco aceito até haver receita
   para o plano pago.
6. **Preview da Vercel falhando** nos PRs recentes (deploy de preview,
   não a CI do GitHub nem produção): investigar no painel da Vercel antes
   de depender de preview para validar tela.

## Variáveis de ambiente (nomes, sem valores)

Referência comentada em [`.env.example`](../.env.example). Servidor
(somente Vercel, nunca com prefixo `VITE_`): `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`, `TURNSTILE_SECRET_KEY`, `ASAAS_API_KEY`,
`ASAAS_WEBHOOK_TOKEN`, `ASAAS_ENV`, `RESEND_API_KEY`,
`INVITATION_EMAIL_FROM`. Frontend (públicas): `VITE_SUPABASE_URL`,
`VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITE_KEY`, `VITE_SENTRY_DSN`,
`VITE_APP_ENVIRONMENT`.
