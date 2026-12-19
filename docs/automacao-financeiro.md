# Automação e financeiro (fase 6)

Automação sem custo e fechamento financeiro, sem contratar API paga de
WhatsApp. O princípio: o sistema prepara, a pessoa envia/confere.

## Mensagens assistidas (botão Mensagens na tela Hoje do dono)

A fila é montada a partir da agenda e do histórico financeiro já
carregados, sempre escopada pela barbearia logada:

| Aviso | Quando entra na fila |
|---|---|
| Lembrete | Horário agendado/confirmado nas próximas 48 horas |
| Confirmação | Horário agendado entre 48 horas e 7 dias (nunca junto com o lembrete do mesmo horário) |
| Cancelamento | Horário cancelado nos últimos 7 dias, com convite para remarcar |
| Cliente inativo | Última visita há 30+ dias, com telefone e sem horário futuro |

- Cada item traz o texto pronto de um **modelo editável** pela barbearia
  (marcadores `{nome}`, `{barbearia}`, `{servico}`, `{barbeiro}`,
  `{data}`, `{hora}`, `{link}`) e o link `wa.me` pré-preenchido: o dono
  ou o barbeiro confere e envia com um toque no próprio WhatsApp.
- **Sem envio automático e sem spam**: nada sai sozinho; cada aviso tem
  chave única de envio, marcar como enviado tira da fila e não repete.
- **Opt-out**: "Não quer receber" tira o telefone da fila de vez
  (consentimento registrado), até o dono remover o bloqueio no banco.
- Telefone inválido é ignorado; agendamento de outra barbearia nunca
  entra na fila (isolamento de tenant).

Limite honesto: como o envio é manual assistido, ele depende de alguém
abrir a fila e tocar em enviar. Envio automático de verdade exige a API
oficial do WhatsApp, que cobra por conversa — fica para quando houver
receita que pague isso, sem mudar a fila nem os modelos.

## Avisos de vencimento da assinatura

Já existiam e foram mantidos: banner no painel para teste acabando,
tolerância de 3 dias, bloqueio, cancelamento e pagamento pendente
(`SubscriptionNoticeBanner`), com ação direta para a tela de planos. O
e-mail transacional gratuito estruturado na fase 5 (convites) é o canal
opcional para avisos futuros; nenhum e-mail novo é disparado nesta fase.

## Financeiro: o que já existia e o que fechou

Já existia: comissões calculadas por profissional e vales no modo local.
A persistência remota de vales foi implementada na migração 051
(`barber_advances`, com isolamento por barbearia, escrita por funções
dedicadas, estorno sem exclusão física e auditoria); enquanto ela não
for aplicada no ambiente, a tela sinaliza saldos sem desconto e nenhum
lançamento online é aceito.
resumo mensal, relatórios PDF/CSV e o registro financeiro transacional
ao concluir atendimento.

Fechou nesta fase (Relatórios → Comissões → Fechamento do mês):

- **Fechamento mensal por barbeiro** com retrato íntegro dos valores
  (atendimentos, base, comissão, vales e saldo por profissional).
- **Histórico de fechamentos**: mês fechado = conferido, aguardando
  pagamento (fechar não confirma pagamento de comissão); mês aberto
  segue em aberto.
- **Histórico de vales do mês** dentro do fechamento e no CSV exportado
  (registros persistidos após a migração 051; antes da aplicação, os
  vales online estão
  indisponíveis e o saldo não desconta adiantamentos).
- **Exportação do fechamento em CSV** (retrato + vales), além do CSV de
  comissões e do PDF de relatórios que já existiam.
- **Reabertura registrada**: reabrir um mês fechado não apaga o
  fechamento; fica marcado, e no banco entra na trilha de auditoria.
- **Auditoria de alterações financeiras** (migração 050): gatilhos
  gravam fechamento/reabertura e qualquer criação/alteração/exclusão em
  `financial_records`, com tenant e autor; o cliente não escreve nem
  apaga a trilha, e só o dono da barbearia lê.

## Migração 050 e degradação

`supabase/migrations/20260809005000_message_queue_and_financial_closing.sql`
cria `message_dispatches`, `message_opt_outs`,
`financial_month_closings` e `financial_audit_log`, todas com RLS por
`barbershop_id` (dono gerencia; barbeiro só registra envio/opt-out da
própria barbearia; fechamento e auditoria só do dono).

Ela é **indispensável** para as marcações valerem entre aparelhos e para
a equipe, e para a auditoria existir, e foi aplicada em produção em
2026-12-18. Em um ambiente novo, enquanto ela não for aplicada (manual,
no SQL Editor, depois das migrações 046–049), o app degrada:
enviado/opt-out/fechamento ficam no aparelho (localStorage escopado por
barbearia) e a tela avisa isso. Nenhuma tela quebra sem a migração.
