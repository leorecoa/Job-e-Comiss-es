# Roadmap

Este roadmap organiza o que já foi entregue e as melhorias futuras por impacto e complexidade. Índice geral: [README.md](README.md).

## Já entregue

- Booking público por slug (`/book/:slug`) com proteção contra abuso e disponibilidade por RPC tenant-aware.
- Painel do dono e do barbeiro, agenda, catálogo por tenant, comissões calculadas, vales persistidos por profissional com desconto no saldo (migração 051 aplicada em produção em 2026-12-19, com backup prévio) e relatórios PDF/CSV.
- Convite de barbeiro com aceite explícito e isolamento multi-tenant por `barbershop_id` com RLS.
- Cobrança por assinatura via Asaas: planos Essencial (R$ 49,90/mês, 1–2 barbeiros) e Equipe (R$ 79,90/mês, 3–5 barbeiros), 14 dias grátis, tolerância de 3 dias, bloqueio suave de novos agendamentos, limite de barbeiros por plano, webhook idempotente e tela de planos do dono — ver [billing-asaas.md](billing-asaas.md). Migrações 043–045 aplicadas, dentro da sequência completa 001–053; barbearias existentes sem assinatura seguem no grandfather.
- Redesign visual do painel (grafite/dourado), tela Hoje, Agenda com faixa da semana, Clientes com busca e histórico, Comissões dentro de Relatórios e componentes padronizados.
- Super Admin global, módulo de suporte auditado e convite de equipe por e-mail via Resend opcional — ver [super-admin.md](super-admin.md), [suporte.md](suporte.md) e [onboarding.md](onboarding.md). Migrações 047–049 aplicadas em produção em 2026-12-18. O painel administrativo exibe MRR contratado, que não é receita recebida nem lucro.
- Auditoria de segurança e produção: testes negativos consolidados de isolamento/RBAC e [checklist de produção](checklist-producao.md) com a ordem de liberação do piloto e da cobrança.
- Automação sem custo e fechamento financeiro: fila de mensagens assistidas wa.me (confirmação, lembrete, cancelamento, inativos, opt-out, modelos editáveis), fechamento mensal por barbeiro para conferência e auditoria financeira — ver [automacao-financeiro.md](automacao-financeiro.md). Fechar o mês é conferência, separada do pagamento. Migração 050 aplicada em produção em 2026-12-18, migração 051 (vales persistidos) em 2026-12-19 e migração 052 (pagamento efetivo de comissão por profissional e período, com pago × pendente e estorno auditado) e migração 053 (integridade do saldo recalculado no banco e idempotência do pagamento) em 2026-12-20, com backup prévio (sequência completa 001–053 aplicada; não reaplicar).

- README público como vitrine comercial do produto, com imagens de demonstração com dados fictícios em `docs/assets/` e detalhe operacional concentrado na documentação e no changelog.

## Curto prazo

- Concluir a liberação em produção: concessão do Super Admin, Redirect URLs e conferência das telas, seguindo o [checklist de produção](checklist-producao.md).
- Conferir os vales persistidos no app após a aplicação da migração 051: lançamento de teste, desconto no saldo do profissional e estorno preservando o histórico.
- Conferir o registro de pagamento de comissão no app (migrações 052 e 053 aplicadas): registrar um pagamento, ver pago × pendente e estornar preservando o histórico.
- Remover o retorno silencioso do fechamento para armazenamento local: erro remoto deve significar operação não concluída.
- Concluir o teste da cobrança Asaas em sandbox (assinar, pagar, cancelar em barbearia de teste), com livro de cobranças, reconciliação e indicadores de receita recebida e lucro efetivo, e só depois ativar a cobrança em produção.
- Validar o piloto controlado com uma barbearia real e coletar o retorno do uso diário.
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
