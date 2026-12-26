# Plano de homologação comercial

Roteiro para validar a cobrança de verdade, com um pagamento real de
baixo valor, antes de anunciar a cobrança paga para barbearias
clientes. Nenhum valor de segredo é registrado neste documento: chaves
e tokens são digitados somente nos painéis do Asaas e da Vercel.

Estado de partida (2026-12-26): migrações 001–061 aplicadas, conta de
produção do provedor aprovada, chave e webhook de produção criados,
variáveis de produção configuradas e deployment `READY`. A auditoria
comercial final está em
[auditoria-comercial-final.md](auditoria-comercial-final.md). O que
falta provar é o caminho real completo: assinar → pagar → webhook
confirmar → livro registrar → cancelar/estornar, sem tela fingindo o
resultado.

## Regras da homologação

- **Um clique por vez.** Cada ação na tela de planos é executada uma
  única vez e aguardada até a resposta; clique duplo é recusado pela
  reserva no banco, mas a homologação não deve depender disso.
- **Barbearia de homologação dedicada**, nunca uma parceira fundadora
  e nunca uma barbearia de cliente. O pagamento é real e sai do bolso
  da operação; o valor é o menor possível do fluxo (ver etapa 3).
- **Nada de conferir só pela tela.** Cada etapa confere o estado no
  banco e no painel do provedor. Status pago na tela sem evento de
  webhook aplicado não conta como prova.
- **Parar no primeiro desvio.** Se qualquer conferência divergir, a
  homologação para, o ocorrido é registrado e a correção entra por
  pull request próprio antes de repetir. Não repetir pagamento para
  "ver se agora vai".

## Etapa 0 — Pré-condições

1. Backup lógico novo do banco, guardado fora do Supabase, com
   data/hora anotadas fora do repositório.
2. Produção no commit esperado da `main`, deployment `READY` e site
   respondendo no domínio oficial.
3. Gestão → Plano sem alerta de configuração da cobrança (saúde da
   cobrança pronta, ambiente de produção). Se houver alerta, corrigir
   a configuração antes de qualquer pagamento.
4. No painel do provedor (produção): webhook ativo apontando para
   `https://www.jobecomissoes.com.br/api/billing/webhook`, com os
   eventos de pagamento confirmado/recebido/vencido/excluído e de
   assinatura inativada/excluída, fila sequencial ligada.
5. Barbearia de homologação criada com conta própria, fora do teste
   gratuito ou com o teste já vencido, para a primeira cobrança ser
   imediata. Anotar plano, valor esperado e data antes de assinar.
6. Janela combinada sem atendimento real na barbearia de homologação
   e meio de pagamento da operação em mãos (Pix é o caminho mais
   rápido de confirmar).

## Etapa 1 — Assinar com um clique único

1. Entrar como dono da barbearia de homologação e abrir Gestão →
   Plano.
2. Escolher o plano Essencial e a forma de pagamento Pix, informar o
   documento pedido e confirmar **uma única vez**. Aguardar a resposta
   sem clicar de novo, mesmo se demorar.
3. Conferir na tela: status aguardando pagamento, plano Essencial,
   valor R$ 49,90 e link da fatura.
4. Conferir no painel do provedor: um único cliente e uma única
   assinatura mensal de R$ 49,90, com referência externa da barbearia
   e primeira cobrança vencendo no dia.
5. Conferir no banco: uma linha de assinatura `pending` com os
   identificadores do provedor gravados e nenhuma reserva pendurada.
6. Se a resposta for erro ou tempo esgotado, **não clicar de novo**:
   primeiro conferir no provedor e no banco se a assinatura nasceu.
   Só repetir depois de confirmar que nada foi criado.

Critério de avanço: exatamente uma assinatura no provedor, uma linha
no banco, valores iguais nos três lugares (tela, provedor, banco).

## Etapa 2 — Pagar e provar o webhook

1. Abrir a fatura pelo link e pagar o valor integral via Pix.
2. Aguardar a confirmação no provedor e conferir o evento no painel
   de webhooks: entrega com resposta de sucesso (200) e resultado
   processado.
3. Conferir no banco:
   - evento registrado uma única vez, com resultado processado;
   - assinatura `active`, período atual começando no vencimento e
     terminando um mês depois;
   - livro de cobranças com a cobrança registrada: valor bruto
     R$ 49,90, líquido e taxa somente como o provedor informou,
     vencimento e data de pagamento preenchidos.
4. Conferir na tela: plano ativo com próximo vencimento coerente e
   histórico de cobranças mostrando o pagamento.
5. Conferir os logs do servidor: nenhum alerta de evento não casado,
   de valor divergente ou de valor ausente para este pagamento.
6. Reenviar o mesmo evento pelo painel do provedor (se a opção
   existir) e conferir que nada muda: resultado duplicado, período e
   livro intactos, sem segunda ativação.

Critério de avanço: ativação provada pelo evento aplicado no banco,
não pela tela; livro e provedor com o mesmo valor.

## Etapa 3 — Valor baixo de verdade

O menor valor real do fluxo é a primeira mensalidade do Essencial
(R$ 49,90), porque o preço vem do banco e não pode ser reduzido pela
tela. Não criar plano promocional só para a homologação: preço
diferente do vendido não prova a conferência de valor do webhook.

Se a operação preferir gastar menos no primeiro teste, a alternativa
honesta é o upgrade proporcional: barbearia já ativa no Essencial,
perto do fim do ciclo, sobe para o Equipe e paga só a diferença
proporcional aos dias restantes, que pode ser de poucos reais. Esse
caminho prova a cobrança avulsa e a liberação do plano maior, mas não
substitui a prova da assinatura nova da etapa 1.

## Etapa 4 — Troca de plano (opcional, recomendada)

1. Com a barbearia ativa no Essencial, pedir o upgrade para o Equipe
   com um clique único e conferir: cobrança avulsa criada no valor
   proporcional calculado, plano e teto continuando do Essencial.
2. Pagar a diferença e conferir o webhook: plano vira Equipe, teto de
   5 barbeiros vale e o valor da recorrência no provedor passa a
   R$ 79,90 para a renovação.
3. Pedir o downgrade para o Essencial e conferir: agendado para a
   renovação, teto do Equipe mantido no ciclo pago e valor da
   recorrência baixado para a renovação, sem crédito gerado.
4. Desfazer o downgrade escolhendo o Equipe de novo e conferir o
   valor da recorrência restaurado.

## Etapa 5 — Cancelamento e estorno

1. Cancelar a assinatura pela tela, um clique único, e conferir:
   cancelamento agendado para o fim do período pago, acesso mantido,
   recorrência encerrada no provedor e evento de assinatura excluída
   sem antecipar o fim do acesso.
2. Desfazer o cancelamento e conferir: nova recorrência criada com
   próxima cobrança na data que era o fim do período, sem cobrança
   duplicada e sem reserva pendurada.
3. Cancelar de novo e, no painel do provedor, estornar a cobrança
   paga da homologação.
4. Conferir no banco e na tela: estorno registrado no livro de
   cobranças e no histórico, sem apagar o registro original do
   pagamento.
5. Conferir o estado final da barbearia de homologação e decidir o
   destino dela (manter cancelada para a próxima homologação ou
   excluir a conta pelo fluxo do sistema).

Critério de avanço: nenhum acesso perdido antes do fim do período
pago, nenhum acesso mantido além do período mais a tolerância, e o
estorno visível no livro.

## Etapa 6 — Rollback se algo divergir

- **Assinatura criada no provedor sem registro no banco:** cancelar a
  assinatura no painel do provedor antes de qualquer nova tentativa e
  registrar o ocorrido; não assinar de novo por cima.
- **Pagamento confirmado sem ativação:** não pagar de novo. Conferir o
  evento no painel do provedor, o log estruturado do servidor e o
  resultado gravado do evento; reenviar o evento uma vez e, se não
  aplicar, tratar como defeito com pull request próprio.
- **Valor divergente:** o pagamento fica no livro com alerta e não
  ativa. Estornar pelo provedor e investigar antes de repetir.
- **Cobrança duplicada:** cancelar/estornar a duplicada no provedor,
  conferir o livro e só então retomar. A reserva no banco deve ter
  impedido; se não impediu, é defeito bloqueante para anunciar pago.
- **Voltar o deploy** segue
  [rollback-e-revogacao.md](rollback-e-revogacao.md); rollback de
  código não desfaz assinatura nem cobrança no provedor.

## Critérios de pronto para anunciar pago

Todos verdadeiros, com evidência conferida fora da tela:

- [ ] Assinatura nova criada uma única vez, com um clique, valor do
      banco e referência da barbearia no provedor.
- [ ] Pagamento real confirmado pelo webhook aplicado no banco, com
      período correto e evento único; reenvio sem efeito duplicado.
- [ ] Livro de cobranças com bruto, líquido, taxa, vencimento,
      pagamento e estorno batendo com o provedor.
- [ ] Cancelamento mantendo o período pago, desfazer recriando a
      recorrência uma única vez e estorno registrado sem apagar
      histórico.
- [ ] Nenhum alerta de evento não casado, valor divergente ou valor
      ausente sem explicação nos logs da homologação.
- [ ] Gestão → Plano sem alerta de configuração e saúde da cobrança
      pronta em produção.
- [ ] Termos de uso e página de suporte publicados, canal de suporte
      recebendo mensagens e enquadramento fiscal definido para emitir
      a cobrança em nome da operação.
- [ ] Preço, teste de 14 dias, tolerância de 3 dias e bloqueio suave
      descritos na página pública iguais ao comportamento provado.
- [ ] Rotina de conferência dos primeiros pagamentos reais combinada:
      olhar webhook, livro e logs a cada pagamento nos primeiros dias.

Com todos os critérios verdes, a cobrança pode ser anunciada para as
barbearias do piloto. Qualquer critério vermelho mantém o piloto
gratuito e a correção entra por pull request próprio, com nova
homologação do trecho afetado.
