# Produto

## Proposta

Job e Comissões ajuda barbearias pequenas a organizar agenda, atendimentos, comissões calculadas e relatórios sem precisar de um sistema pesado. Vales (adiantamentos) são persistidos no banco com desconto no saldo do profissional (migração 051 aplicada em produção em 2026-12-19). O pagamento efetivo de comissão é registrado por profissional e período, separado da conferência do fechamento mensal, com pago × pendente e estorno auditado (migração 052 aplicada em produção em 2026-12-20).

## Usuários

- Dono da barbearia.
- Barbeiro da equipe.
- Cliente que agenda pelo link público.

## Fluxos Principais

- Visitante sem sessão conhece o produto na página pública da raiz e pode começar o cadastro ou ver o agendamento público de demonstração.
- Equipe entra por `/entrar`; nova barbearia começa por `/cadastro`. Quem já tem sessão e abre a raiz segue para o painel.

- Cliente cria agendamento em `/book` ou `/agendar`.
- Dono/barbeiro visualiza e gerencia agenda interna.
- Atendimento concluído gera registro financeiro.
- Painel mostra faturamento, comissões calculadas e vales registrados descontados do saldo.
- Usuário exporta PDF/CSV e pode fazer backup local.

## Não objetivos atuais

- WhatsApp Business API.
- SMS.
- Pagamento online.
- Google Calendar.
- App mobile nativo.
