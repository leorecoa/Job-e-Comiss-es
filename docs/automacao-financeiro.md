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
dedicadas, estorno sem exclusão física e auditoria), aplicada em
produção em 2026-12-19 com backup prévio: os vales estão ativos e são
descontados do saldo do profissional.
resumo mensal, relatórios PDF/CSV e o registro financeiro transacional
ao concluir atendimento.

Fechou nesta fase (Relatórios → Comissões → Fechamento do mês):

- **Fechamento mensal por barbeiro** com retrato íntegro dos valores
  (atendimentos, base, comissão, vales e saldo por profissional).
- **Histórico de fechamentos**: mês fechado = conferido, aguardando
  pagamento (fechar não confirma pagamento de comissão); mês aberto
  segue em aberto.
- **Pagamento efetivo de comissão** (migrações 052 e 053, aplicadas em
  produção em 2026-12-20 com backup prévio): registro
  separado do fechamento, por profissional e período, com valor
  efetivamente pago, data, forma, responsável, observação e retrato dos
  valores. Pagamento parcial é permitido e a soma dos pagamentos ativos
  nunca passa do saldo do período; estorno preserva o histórico e entra
  na auditoria. A tela de Comissões e os CSVs mostram pago × pendente.
  Em ambiente sem a migração, o painel sinaliza o recurso como não
  ativado e nenhum lançamento é aceito. A migração 053, aplicada em
  produção em 2026-12-20 com backup prévio, faz o banco recalcular
  comissão, vales e saldo a partir dos registros
  oficiais (atendimentos concluídos e vales ativos, no fuso financeiro
  da barbearia), ignorando os valores enviados pelo cliente; fechar o
  mês não trava o pagamento, e ajustes retroativos não reescrevem o
  retrato de pagamentos já registrados.
- **Histórico de vales do mês** dentro do fechamento e no CSV exportado
  (registros persistidos pela migração 051, aplicada em produção;
  os vales registrados são descontados do saldo).
- **Exportação do fechamento em CSV** (retrato + vales + pagamentos, com pago e pendente), além do CSV de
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

## Migração 065: integridade do fechamento

`supabase/migrations/20260809006500_financial_closing_integrity.sql`
fecha o retrato do fechamento: fechar e reabrir passam por funções do
banco que derivam barbearia e autor da sessão, gravam
`closed_by`/`closed_at` e `reopened_by`/`reopened_at` no servidor,
recusam mês futuro, mês vazio e retrato divergente dos registros
oficiais do mês, e tratam reabertura sem fechamento vigente como erro.
A escrita direta do cliente em `financial_month_closings` é revogada
(inclusive exclusão) e a auditoria passa a registrar também exclusão.
Vale, pagamento de comissão, fechamento/reabertura e conclusão de
atendimento serializam pela mesma trava consultiva do mês financeiro;
concluir atendimento em mês fechado é recusado no banco até a
reabertura registrada. Barbearia sem fuso financeiro configurado
recebe `America/Sao_Paulo`, o padrão que tela e banco já usavam.
Erro remoto de fechamento nunca vira sucesso salvo só no aparelho; o
modo local sem banco continua identificado como local. Antes da
migração, o aplicativo publicado fecha e reabre pelo caminho direto
anterior, com aviso, sem sucesso falso.

## Estado do fechamento no histórico

Fechar o mês confere os valores; não paga. O histórico deriva o estado de
cada mês fechado do pago atual dos registros de pagamento daquele período:
aguardando pagamento, parcialmente pago ou pago, com pago e pendente atuais
em cada linha. Pagamento ou estorno lançado depois do fechamento atualiza
histórico, seção do retrato e a seção ao vivo do CSV sem reescrever o
retrato gravado no fechamento.

## Migração 081: validação completa do retrato (preparada, não aplicada)

`supabase/migrations/20260809008100_validacao_completa_retrato_fechamento.sql`
está preparada no repositório e **ainda não aplicada em produção**
(migrações 001–080 aplicadas, sem reaplicar). Ela só entra com backup
antes e aprovação explícita; até lá, vale a conferência da migração
065 descrita acima.

A conferência atual compara apenas quatro totais do retrato
(comissão, vales, saldo e pago, com tolerância de cinco centavos).
A 081 substitui somente `close_financial_month` e passa a conferir o
retrato inteiro antes de gravar:

- **Forma exata**: conjunto fechado de campos no nível superior, em
  cada linha, nos totais e em cada item dos históricos; tipos sem
  conversão de texto para número; período do retrato igual ao mês
  fechado; atendimentos inteiros; valores monetários em centavos
  (artefato de ponto flutuante do cliente abaixo de um milésimo é
  aceito e comparado pelo centavo). Forma inválida recusa com
  `FINANCIAL_CLOSING_INVALID_SNAPSHOT`, que a tela traduz como
  retrato incompleto ou inválido, sem gravar nada.
- **Coerência interna**: saldo de cada linha é comissão menos vales,
  pendente de cada linha é saldo menos pago sem ficar negativo e
  cada total é a soma das linhas.
- **Igualdade com os registros oficiais do mês**, no fuso financeiro
  da barbearia: atendimentos e base de `financial_records`, comissão,
  vales ativos, pago e pendente; linhas por profissional reagrupadas
  pelo nome exibido no retrato (o retrato não guarda o identificador
  do profissional), com a mesma quantidade de linhas do agrupamento
  oficial; históricos de pagamentos do período (pagos e estornados,
  com nome, valor, forma, instante, situação e observação) e de vales
  ativos (nome, valor, descrição e instante) como multiconjuntos —
  item faltante, excedente, duplicado ou alterado recusa.
  Divergência de valor recusa com `FINANCIAL_CLOSING_STALE_TOTALS`, o
  código que a tela já traduz como orientação para atualizar a página.

Trava comum do mês, mês futuro, mês vazio, mês já fechado devolvendo
o retrato gravado, autor e instante do servidor, reabertura, escrita
direta revogada e auditoria seguem como na migração 065. Nenhum
fechamento já gravado é alterado.

Degradação segura: o aplicativo publicado já envia o retrato completo
neste formato, então antes da migração ele fecha pela conferência da
065 e depois dela o mesmo retrato atual continua fechando; retrato
desatualizado ou malformado é recusado com aviso claro e nada é
gravado, nunca sucesso falso. Cliente antigo que receba o código novo
de forma inválida cai na mensagem genérica de falha do fechamento,
também sem gravar. Rollback: restaurar a definição de
`close_financial_month` da migração 065 e remover a função auxiliar
de forma; nenhum dado precisa ser desfeito.
