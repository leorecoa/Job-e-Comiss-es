# Roadmap

Este roadmap organiza o que já foi entregue e as melhorias futuras por impacto e complexidade. Índice geral: [README.md](README.md).

## Já entregue

- Booking público por slug (`/book/:slug`) com proteção contra abuso e disponibilidade por RPC tenant-aware.
- Painel do dono e do barbeiro, agenda, catálogo por tenant, comissões, vales e relatórios PDF/CSV.
- Convite de barbeiro com aceite explícito e isolamento multi-tenant por `barbershop_id` com RLS.
- Cobrança por assinatura via Asaas: planos Essencial (R$ 49,90/mês, 1–2 barbeiros) e Equipe (R$ 79,90/mês, 3–5 barbeiros), 14 dias grátis, tolerância de 3 dias, bloqueio suave de novos agendamentos, limite de barbeiros por plano, webhook idempotente e tela de planos do dono — ver [billing-asaas.md](billing-asaas.md). Migrações 043–045 aplicadas, dentro da sequência completa 001–045; barbearias existentes sem assinatura seguem no grandfather.
- Redesign visual do painel (grafite/dourado), tela Hoje, Agenda com faixa da semana, Clientes com busca e histórico, Comissões dentro de Relatórios e componentes padronizados.

## Curto prazo

- Concluir o teste da cobrança Asaas em sandbox (assinar, pagar, cancelar em barbearia de teste) e só depois ativar a cobrança em produção.
- Validar o piloto controlado com uma barbearia real e coletar o retorno do uso diário.
- Capturar screenshots públicas atualizadas com dados fictícios.
- Documentar exemplos de relatório PDF e CSV.

## Médio prazo

- Convite formal de equipe por e-mail.
- Admin global e suporte operacional multi-tenant.
- Lembretes automáticos para agendamentos confirmados.
- Fechamento mensal por barbeiro e histórico de pagamentos e status de comissão.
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
