# Roadmap

Este roadmap organiza o que já foi entregue e as melhorias futuras por impacto e complexidade. Índice geral: [README.md](README.md).

## Já entregue

- Booking público por slug (`/book/:slug`) com proteção contra abuso e disponibilidade por RPC tenant-aware.
- Painel do dono e do barbeiro, agenda, catálogo por tenant, comissões calculadas, vales persistidos por profissional com desconto no saldo (migração 051 aplicada em produção em 2026-12-19, com backup prévio) e relatórios PDF/CSV.
- Convite de barbeiro com aceite explícito e isolamento multi-tenant por `barbershop_id` com RLS.
- Cobrança por assinatura via Asaas: planos Essencial (R$ 49,90/mês, 1–2 barbeiros) e Equipe (R$ 79,90/mês, 3–5 barbeiros), 14 dias grátis, tolerância de 3 dias, bloqueio suave de novos agendamentos, limite de barbeiros por plano, webhook idempotente e tela de planos do dono — ver [billing-asaas.md](billing-asaas.md). Migrações 043–045 aplicadas; barbearias parceiras fundadoras seguem sem cobrança e sem limite de barbeiros.
- Identidade visual editorial clara com verde-garrafa em todo o produto, tela Hoje, Agenda com faixa da semana, Clientes com busca e histórico, Comissões dentro de Relatórios e componentes padronizados, com testes de contrato contra regressão visual.
- Super Admin global, módulo de suporte auditado e convite de equipe por e-mail via Resend opcional — ver [super-admin.md](super-admin.md), [suporte.md](suporte.md) e [onboarding.md](onboarding.md). Migrações 047–049 aplicadas em produção em 2026-12-18. O painel administrativo exibe MRR contratado, que não é receita recebida nem lucro.
- Auditoria de segurança e produção: testes negativos consolidados de isolamento/RBAC e [checklist de produção](checklist-producao.md) com a ordem de liberação do piloto e da cobrança.
- Automação sem custo e fechamento financeiro: fila de mensagens assistidas wa.me (confirmação, lembrete, cancelamento, inativos, opt-out, modelos editáveis), fechamento mensal por barbeiro para conferência e auditoria financeira — ver [automacao-financeiro.md](automacao-financeiro.md). Fechar o mês é conferência, separada do pagamento. Migração 050 aplicada em produção em 2026-12-18, migração 051 (vales persistidos) em 2026-12-19 e migração 052 (pagamento efetivo de comissão por profissional e período, com pago × pendente e estorno auditado) e migração 053 (integridade do saldo recalculado no banco e idempotência do pagamento) em 2026-12-20, com backup prévio (sequência 001–080 aplicada em produção — 001–079 em 2026-12-31 e 080, endereço público editável com apelido permanente e identidade estável da Google Wallet, em 2027-01-02 — com backup antes das últimas; não reaplicar). Migração 081 (validação completa do retrato do fechamento mensal) preparada, ainda não aplicada em produção.

- README público como vitrine comercial do produto, com imagens de demonstração com dados fictícios em `docs/assets/` e detalhe operacional concentrado na documentação e no changelog.
- Avaliações do Google na página de agendamento (migração 068): o dono cola o link oficial do perfil, liga a exibição e o cliente vê e avalia sem sair do fluxo, sem nota inventada e sem custo de API.
- Fidelidade por selos (migrações 069–070): programa configurável na Gestão, cartão do cliente por link próprio com a cara da barbearia, lançamento e resgate pela equipe, desfazer do último lançamento, lista manual de retorno e cartão salvo na Google Wallet no Android com saldo e identidade sincronizados a cada lançamento passe antigo inativado ao gerar link novo e passes inativados com a fidelidade apagada ao excluir a conta do proprietário (migrações 078–079 aplicadas em produção em 2026-12-31). Publicação do emissor Google Wallet aprovada pelo Google em 31 de dezembro de 2026; proprietário envia recado manual para todos os cartões salvos ou só para um cliente escolhido e localização exata já cadastrada pode lembrar o cliente perto da barbearia, sem entrega garantida; falta confirmar salvamento, recado e proximidade em aparelho real.
- Confirmação de agendamento por e-mail em produção, com logo, nome e cor da barbearia do horário; prévias de compartilhamento do agendamento e do cartão de selos também vestem a barbearia, nunca a plataforma.
- Cobrança real validada em produção em 2026-12-31 (migrações 071–072): pagamento de R$ 5,00 via Pix pelo próprio sistema, líquido de R$ 4,01, webhook processado uma vez, assinatura ativada e, após a prova, plano interno de validação removido com histórico preservado e barbearia restaurada como parceira fundadora — ver [billing-asaas.md](billing-asaas.md).

## Curto prazo

- Confirmar o salvamento do cartão da Google Wallet por cliente real, com a publicação do emissor já aprovada.
- Decidir comercialmente a abertura da cobrança para novos clientes do piloto controlado, já validada tecnicamente em produção.
- Validar o piloto controlado com barbearias reais e coletar o retorno do uso diário.
- Backup com restauração comprovada em ambiente separado.
- Documentar exemplos de relatório PDF e CSV.

## Médio prazo

- Envio automático de lembretes pela API oficial do WhatsApp (paga por conversa; hoje o envio é manual assistido e gratuito).
- Exportação de backup versionado com migrações.

## Longo prazo

- Controle de estoque de produtos.
- Dashboard de indicadores comerciais.
- Monitoramento e observabilidade externa ampliados (domínio próprio já em produção).
- Rate limit externo e CAPTCHA adicionais para o booking público, se o abuso justificar.

## Critérios de priorização

1. Protege dados financeiros ou reduz risco operacional.
2. Melhora fluxo diário de cadastro e fechamento.
3. Aumenta confiabilidade via testes e automação.
4. Melhora apresentação pública do projeto.
