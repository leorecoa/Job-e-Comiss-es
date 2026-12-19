# Produto

## Proposta

Job e Comissões ajuda barbearias pequenas a organizar agenda, atendimentos, comissões calculadas e relatórios sem precisar de um sistema pesado. Vales (adiantamentos) são persistidos no banco com desconto no saldo após a aplicação da migração 051 em produção; até lá, a interface sinaliza saldos sem desconto. O pagamento de comissão ainda não é registrado pelo sistema.

## Usuários

- Dono da barbearia.
- Barbeiro da equipe.
- Cliente que agenda pelo link público.

## Fluxos Principais

- Cliente cria agendamento em `/book` ou `/agendar`.
- Dono/barbeiro visualiza e gerencia agenda interna.
- Atendimento concluído gera registro financeiro.
- Painel mostra faturamento, comissões calculadas e vales registrados descontados do saldo (após a migração 051).
- Usuário exporta PDF/CSV e pode fazer backup local.

## Não objetivos atuais

- WhatsApp Business API.
- SMS.
- Pagamento online.
- Google Calendar.
- App mobile nativo.
