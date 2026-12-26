# Auditoria comercial final — 2026-12-26

Registro da verificação final das correções comerciais e de segurança
publicadas em 2026-12-26, do estado real de produção ao fim do dia e
dos riscos que continuam abertos. Este documento não contém segredo
nem dado pessoal; valores de credenciais vivem somente nos painéis dos
serviços.

## Estado ao fim da auditoria

- Migrações **001–061 aplicadas em produção**, cada uma das últimas com
  backup lógico prévio registrado fora do repositório. Não reaplicar.
- Produção com 3 barbearias, todas registradas explicitamente como
  parceiras fundadoras ativas (`founding_partner`), sem cobrança e sem
  limite de barbeiros por decisão comercial. Nenhuma barbearia sem
  linha de assinatura (`unassigned` = 0).
- Planos: Essencial R$ 49,90/mês (1–2 barbeiros, teste de 14 dias),
  Equipe R$ 79,90/mês (3–5 barbeiros), fundadora sem preço e sem
  limite.
- Cobrança real **não ativada para clientes**: nenhuma cobrança real
  foi criada durante a auditoria e nenhum dado real foi alterado. A
  validação com pagamento real segue o
  [plano de homologação comercial](plano-homologacao-comercial.md).
- Site de produção respondendo e deployment de produção `READY` no
  commit da `main` após cada merge do dia.

## O que foi auditado e corrigido no dia

| PR | Correção |
| --- | --- |
| #407 | Teste de 14 dias no Essencial nasce no cadastro da barbearia (migração 056); barbearias do piloto registradas como parceiras fundadoras explícitas, em vez de uso gratuito por ausência de assinatura. |
| #408 | Página pública apresenta o teste gratuito e os estados de assinatura. |
| #410 | Chave de servidor fora do pacote do cliente: o build lê somente variáveis públicas `VITE_`, com teste de contrato barrando o retorno do padrão. |
| #411 | Teste gratuito vale somente no Essencial: assinar ou trocar para o Equipe durante o teste é recusado no servidor. |
| #412 | Webhook confere o valor antes de ativar: pagamento abaixo do preço do plano não ativa nem renova, fica no livro de cobranças com alerta para reconciliação. |
| #413 | Senha nova com mínimo de 8 caracteres no cadastro e na troca; runbook de rollback e revogação. |
| #414 | Assinar reserva a barbearia no banco antes do provedor (migração 057); sem assinatura não há acesso livre nem teto ilimitado; fundadora protegida na gravação; webhook confere o preço cheio do plano da assinatura. |
| #415 | Bloqueio suave fecha a escrita operacional no banco (migração 058), não só o agendamento novo. |
| #416 | Troca de plano proporcional/agendada e cancelamento no fim do período pago ou do teste (migração 059). |
| #417 | Objeto novo do banco nasce sem concessão ampla (migração 060). |
| #418 | Reserva atômica também ao desfazer o cancelamento e ao gerar a diferença proporcional do upgrade (migração 061) — correção encontrada pela própria verificação final, descrita abaixo. |

## Método da verificação final

Cada ponto corrigido foi atacado de novo, tentando furar a correção:

- **SQL em transação com rollback contra o esquema real de produção**,
  com barbearias de fixture criadas e descartadas na mesma transação.
  Ao fim, conferência de que nenhuma fixture ficou no banco (0
  barbearias, assinaturas, eventos, usuários e objetos de prova).
- **Sessão autenticada simulada** (role e claims do dono) para os
  testes de escrita, porque a manutenção direta do banco é exceção
  deliberada do gatilho de bloqueio.
- **Leitura do código da API de cobrança** para os fluxos que falam
  com o provedor, cruzada com a suíte automatizada existente
  (`tests/security/billing-asaas.test.ts`, verde na CI de cada PR).
- Nenhuma cobrança real, nenhuma chamada real ao provedor e nenhum
  dado real alterado.

Resultado: **125 verificações SQL aprovadas** (55 de estado comercial,
reserva, troca, cancelamento e fundadora; 38 de cadastro e bloqueio de
escrita; 14 de privilégios padrão e estado de produção; 18 da
correção da migração 061), mais a suíte automatizada da CI.

## Resultado teste a teste

### Plano grátis para sempre sem assinar

- Barbearia nova nasce em teste de 14 dias no Essencial, com data de
  início e fim gravadas — **fechado**.
- Segunda barbearia na mesma conta é recusada
  (`OWNER_ONBOARDING_ALREADY_CONFIGURED`), inclusive depois de o teste
  vencer — **fechado**.
- Barbearia sem linha de assinatura (`unassigned`) não cria
  agendamento interno, não aceita agendamento público, tem teto de 2
  barbeiros e a escrita operacional pausa — **fechado**. Em produção
  não existe barbearia nesse estado.
- Assinar a partir de `unassigned` é o único caminho que ainda concede
  um teste novo, somente no Essencial e por 14 dias; é estado de
  anomalia (o cadastro sempre cria a linha), não acesso permanente.

### Teste repetido ou novo após o vencimento

- Teste vencido além da tolerância fica bloqueado e assina com
  cobrança imediata e status `pending`, sem janela nova — **fechado**.
- Reassinar após cancelar não ganha teste: `pending`, sem datas de
  teste — **fechado**.
- Converter o teste em andamento preserva a janela original do
  cadastro, sem renovar — **fechado** (suíte automatizada).

### Clique duplo e repetição simultânea

- Assinar: primeira reserva concedida, segunda simultânea recusada
  com `BILLING_SUBSCRIPTION_IN_PROGRESS` antes do provedor; liberação
  e expiração de 15 minutos permitem tentar de novo; quem já assina
  não reserva de novo — **fechado**.
- **Furo encontrado e corrigido (PR #418, migração 061):** desfazer o
  cancelamento e gerar a diferença proporcional do upgrade criavam
  cobrança no provedor sem reserva. Duas tentativas simultâneas
  recriavam duas recorrências (a primeira cobrando sem registro) ou
  duas cobranças avulsas (a ligação da segunda sobrescrevia a
  primeira, que paga não liberaria o plano maior). Os dois fluxos
  agora reservam a barbearia no banco antes do provedor, a tentativa
  simultânea é recusada, e ligar uma segunda cobrança não sobrescreve
  a já ligada — **fechado e retestado** (18 verificações em rollback
  antes da aplicação e conferência da função em produção depois).
- Cancelar repetido é idempotente no banco e no provedor; repetir o
  upgrade já agendado devolve a mesma fatura — **fechado**.
- Limite do método: a concorrência de duas transações reais ao mesmo
  tempo é garantida pela chave primária da reserva e pelas travas de
  linha, e foi exercitada em sequência; o conector de banco usado na
  auditoria não abre duas sessões simultâneas para a prova literal.

### Bloqueio furável pela escrita

Com assinatura cancelada, teste vencido além da tolerância ou
`unassigned`, em sessão autenticada do dono, todas recusadas com
`BILLING_WRITE_PAUSED` (ou sem concessão de tabela, no caso da
inserção direta de agendamento):

- editar, reagendar e reativar agendamento cancelado;
- concluir atendimento gerando financeiro;
- lançar e estornar vale; registrar e estornar pagamento de comissão;
- fechar e reabrir o mês;
- criar, editar e excluir barbeiro e serviço; criar jornada e folga;
  mudar horários e passo da agenda da barbearia.

Leitura continua liberada; cancelar agendamento sem outra alteração e
salvar aparência sem mudar horários continuam permitidos por desenho.
Fundadora, teste válido e tolerância de 3 dias escrevem normalmente.
**Fechado.**

### Valor errado ou menor no webhook

- Preço esperado lido do banco pelo plano da assinatura: Equipe espera
  R$ 79,90, não o piso do menor plano; assinatura desconhecida não
  tem preço — **fechado**.
- Diferença proporcional abaixo do calculado ou sem valor não libera
  o plano maior (`ignored_value_mismatch`); no valor calculado
  libera, e o evento repetido é duplicado sem efeito — **fechado**.
- Pagamento de assinatura abaixo do preço não ativa nem renova, fica
  no livro com alerta; multa e juros sobre o preço ativam — **fechado**
  (suíte automatizada do webhook).
- Ressalvas honestas nos riscos restantes: payload sem valor e leitura
  do preço indisponível degradam de forma deliberada.

### Equipe grátis durante o teste

- Teto de 2 barbeiros vale durante o teste do Essencial — **fechado**.
- Assinar ou trocar para o Equipe com o teste em andamento é recusado
  no servidor sem chamar o provedor; agendar troca fora de ciclo pago
  vigente é recusado no banco — **fechado**.
- Teste já vencido assina o Equipe com cobrança imediata e status
  `pending`, sem janela gratuita e sem escrita até pagar — **fechado**.

### Parceira fundadora

Recusada em todos os fluxos do dono, sem conversão e sem cobrança:
reservar assinatura, gravar assinatura, trocar de plano, cancelar
(fluxo novo e antigo), desfazer cancelamento, limpar pendência,
reservar operação no provedor e assinar o próprio plano fundadora
(não vendável). Acesso e ausência de limite intactos. **Fechado.**
Converter uma fundadora continua sendo ato administrativo explícito
fora do fluxo do dono.

### Troca de plano e teto de barbeiros

- Upgrade pendente mantém plano e teto do Essencial até o pagamento
  da diferença; depois de paga, o teto do Equipe vale — **fechado**.
- Downgrade agendado mantém plano e teto do Equipe até a renovação; a
  cobrança do ciclo atual espera o preço cheio e a da renovação
  espera o preço do Essencial; na virada, o plano menor vale e o teto
  menor passa a recusar cadastro acima dele — **fechado**.
- Agendar downgrade exige equipe dentro do teto do plano menor, para a
  virada não deixar barbeiro ativo acima do limite.

### Cancelamento e período pago

- Cancelar em teste ou com período pago agenda para o fim do
  teste/período e mantém o acesso até lá; o evento de assinatura
  excluída do provedor não antecipa o fim e o vencimento posterior não
  rebaixa o período pago — **fechado**.
- Depois da data efetiva valem 3 dias de tolerância e então o
  bloqueio suave; não mantém acesso além do pago mais a tolerância —
  **fechado**.
- Cancelamento agendado vigente não troca de plano nem reassina por
  cima; desfazer limpa o agendamento e mantém o teste/período;
  reassinar depois de efetivar segue sem teste novo — **fechado**.

### Objeto novo do banco

Tabela, sequência e função novas criadas pela role das migrações no
schema `public` nascem sem concessão para `anon`, `authenticated` e
`PUBLIC`, mantendo a concessão do servidor; as RPCs de cobrança não
são executáveis por visitante nem por usuário autenticado, só pelo
servidor. Objetos existentes não perderam permissões. **Fechado**,
com a ressalva da role `supabase_admin` abaixo.

## Riscos restantes

1. **Teste repetido com conta nova.** Uma pessoa pode criar outra
   conta com outro e-mail e ganhar outro teste de 14 dias. Não há
   trava por documento, telefone ou barbearia nesta fase; é risco
   comercial aceito do piloto, a revisar se houver abuso.
2. **Privilégios padrão da role `supabase_admin`.** A migração 060
   restringe a role das migrações (`postgres`), que é o caminho
   normal. Objeto criado manualmente por outra role continua nascendo
   com concessão ampla e exige revogação explícita na própria
   migração. Conferido em produção: os padrões de `supabase_admin`
   seguem amplos e não podem ser alterados pela role das migrações.
3. **Proteção de senha vazada exige plano pago.** O advisor do
   Supabase aponta `auth_leaked_password_protection` desligada; é
   recurso do plano Pro. A senha mínima de 8 caracteres já vale.
4. **Backup sem restauração provada.** Os backups lógicos prévios às
   migrações existem e são conferidos por contagem, mas a restauração
   completa em ambiente descartável ainda não foi ensaiada de ponta a
   ponta, e não há backup automático nem PITR no plano atual.
5. **Webhook com payload sem valor.** Evento de pagamento confirmado
   sem o campo de valor mantém o comportamento anterior (ativa) com
   alerta estruturado, porque o provedor autenticado por token sempre
   envia o valor no formato real. Se o formato mudar, a ativação sem
   conferência de valor precisa ser revista.
6. **Leitura do preço indisponível degrada para o piso.** Se as RPCs
   de preço falharem, o webhook confere contra o menor plano vendável
   e alerta, para não travar pagamento legítimo. Nesse modo degradado,
   uma assinatura do Equipe paga pelo preço do Essencial ativaria;
   o alerta `BILLING_WEBHOOK_VALUE_CHECK_UNAVAILABLE` exige
   reconciliação manual.
7. **Atualização do valor da recorrência após o upgrade.** Se a
   chamada ao provedor falhar depois de o plano maior ser liberado no
   banco, a renovação seguinte pode nascer no valor antigo até o
   evento ser reenviado; o log `BILLING_PRORATION_PROVIDER_UPDATE_FAILED`
   marca o caso para reenvio manual do evento.
8. **Reassinar dentro da tolerância pausa a escrita até pagar.** Ao
   assinar de novo com status `pending`, a tolerância anterior não
   mantém a escrita liberada enquanto o pagamento não confirma. É
   comportamento seguro, mas precisa estar claro para o dono na
   homologação.
9. **Advisors conhecidos.** RLS ativa sem política nas tabelas só do
   servidor (por desenho: leitura do cliente negada) e funções
   `SECURITY DEFINER` executáveis por usuário autenticado nas RPCs do
   dono (por desenho, com validação de papel e tenant dentro da
   função). Nenhum advisor novo surgiu das migrações do dia.
10. **Testes de banco fora da CI.** As suítes SQL versionadas rodam
    contra banco descartável ou em transação com rollback, não na CI
    do PR; a CI cobre testes automatizados, tipos, build, auditoria
    de dependências e fluxos críticos.

## Passos de painel pendentes

Ações manuais nos painéis, fora do repositório e sem registrar valor
de segredo em nenhum documento:

- Revogar a credencial do Stripe que estava gravada na variável
  errada e confirmar que nenhum serviço a utiliza.
- Excluir as variáveis de servidor do ambiente Preview da Vercel,
  mantendo segredo somente em Production, conforme
  [rollback-e-revogacao.md](rollback-e-revogacao.md).
- Rotacionar a chave secreta do Turnstile e conferir os domínios
  autorizados do widget.
- Revogar o token de acesso ao Supabase que já foi exposto em captura
  de tela e confirmar a revogação na lista de tokens da conta.
- Apagar cópias de chave de produção guardadas fora dos painéis
  (por exemplo, em e-mail pessoal) sempre que uma chave for rotacionada.
- Conferir em Gestão → Plano o alerta de saúde da cobrança antes da
  homologação com pagamento real.

## Referências

- [billing-asaas.md](billing-asaas.md) — integração, webhook e estados.
- [commercial-access-policy.md](commercial-access-policy.md) — política
  de acesso comercial.
- [plano-homologacao-comercial.md](plano-homologacao-comercial.md) —
  validação com pagamento real de baixo valor.
- [checklist-operacao-producao.md](checklist-operacao-producao.md) —
  operação contínua de produção.
- [rollback-e-revogacao.md](rollback-e-revogacao.md) — voltar deploy,
  trocar variáveis e revogar credenciais.
