# Checklist de operação de produção

Rotina contínua para operar o Job & Comissões em produção sem
regressão: código, banco, cobrança, segredos e monitoramento. Este
documento cita somente nomes de variáveis e telas; nenhum valor de
segredo é registrado aqui, em chat, em print ou em pull request.

Estado de referência (2026-12-26): migrações 001–061 aplicadas,
produção no domínio oficial, cobrança real ainda não anunciada para
clientes. O histórico de liberação está em
[checklist-producao.md](checklist-producao.md) e a auditoria comercial
em [auditoria-comercial-final.md](auditoria-comercial-final.md).

## Antes de qualquer mudança em produção

- [ ] Backup lógico novo do banco, guardado fora do Supabase, com
      data/hora anotadas fora do repositório, seguindo
      [supabase-backup-recovery-runbook.md](supabase-backup-recovery-runbook.md).
      Obrigatório antes de migração, de troca de variável de cobrança
      e de qualquer correção direta em dado.
- [ ] Escopo fechado e pequeno: uma frente por vez, sem aproveitar a
      mudança para incluir outra coisa.
- [ ] Se a mudança toca cobrança, banco ou autenticação, o plano de
      volta está escrito antes de começar (ver
      [rollback-e-revogacao.md](rollback-e-revogacao.md)).

## Código: pull request e merge

- [ ] Branch, título e descrição profissionais e técnicos: título no
      formato `tipo(escopo):` com verbo no infinitivo e escopo em
      português; descrição com **O que mudou**, **Por quê** e **Como
      foi testado**, testes como resultados.
- [ ] Mudança em pedaços pequenos, sem sobrecarregar arquivo existente
      e sem crescer o arquivo principal da aplicação.
- [ ] README e documentação atualizados no mesmo pull request quando a
      mudança altera o que eles descrevem.
- [ ] Testar localmente antes do push sempre que o ambiente permitir;
      commit consolidado, sem série de correções de CI.
- [ ] **Merge somente com a CI totalmente verde**: testes, verificação
      de tipos, build, auditoria de dependências, fluxos críticos e
      preview. CI vermelha ou pendente não mergeia, sem exceção.
- [ ] Merge squash com título e mensagem explícitos e profissionais.
- [ ] Depois do merge, conferir os checks de push da `main`. Quando o
      conector usado não lê esses checks, registrar isso em vez de
      afirmar que a `main` está verde.
- [ ] Conferir o deployment de produção `READY` no commit mergeado e o
      site respondendo no domínio oficial antes de reportar pronto.
- [ ] Mudança visual: passada de coerência nas telas e superfícies
      vizinhas (modais, estados vazio e de erro, celular) e proteção
      contra regressão do padrão corrigido; o que já foi aprovado não
      volta atrás em pull request seguinte.

## Banco: migrações

- [ ] Backup prévio feito e conferido por contagem de registros.
- [ ] Código publicado antes da migração degrada com segurança: sem a
      migração, o recurso novo responde indisponível sem tocar no
      provedor e sem sucesso falso.
- [ ] Migração aplicada uma única vez, na ordem, e conferida no
      histórico de migrações do Supabase. **Nunca reaplicar** migração
      já aplicada porque um documento diz que está pendente.
- [ ] Depois de aplicar: conferir permissões dos objetos novos,
      advisors de segurança e que nenhuma barbearia real foi bloqueada
      ou alterada sem intenção.
- [ ] Objeto novo concede explicitamente só o necessário; objeto
      criado manualmente por outra role exige revogação explícita,
      porque os padrões dessa role continuam amplos.
- [ ] Teste de banco em transação com rollback contra o esquema real,
      sem deixar fixture, ou contra banco descartável com a sequência
      completa de migrações.
- [ ] Correção direta em dado de produção só com backup, escopo
      nomeado e conferência do resultado registro a registro.

## Cobrança

- [ ] Ambiente sempre nomeado: sandbox e produção são contas, chaves
      e webhooks separados; nunca tratar aprovação de sandbox como
      cobrança real pronta.
- [ ] Saúde da cobrança conferida em Gestão → Plano após qualquer
      troca de variável, com redeploy, porque variável nova só vale no
      deployment seguinte.
- [ ] Webhook de produção ativo, fila sequencial ligada e eventos de
      pagamento e assinatura configurados; token do webhook diferente
      da chave de API.
- [ ] Nos primeiros pagamentos reais, conferir cada um fora da tela:
      evento aplicado no banco, período correto, livro de cobranças
      batendo com o provedor e logs sem alerta sem explicação.
- [ ] Alerta de evento não casado, valor divergente ou valor ausente
      é reconciliado no mesmo dia; pagamento abaixo do preço não ativa
      e não deve ser "corrigido" na mão sem registro.
- [ ] Nunca criar cobrança, assinatura ou estorno real fora do fluxo
      do sistema ou do plano de homologação
      ([plano-homologacao-comercial.md](plano-homologacao-comercial.md)).
- [ ] Parceira fundadora não é convertida, cobrada nem cancelada pelo
      fluxo do dono; qualquer mudança é ato administrativo explícito e
      registrado.

## Segredos e painéis

- [ ] Segredo somente em painel: valor colado direto no serviço de
      destino, nunca em chat, código, documento, print ou pull
      request.
- [ ] Variável de servidor somente no ambiente Production da Vercel,
      marcada como Sensitive, sem prefixo `VITE_`; Preview só com
      variáveis públicas.
- [ ] Gerar a credencial nova antes de revogar a antiga, trocar,
      redeployar, conferir o comportamento e só então revogar.
- [ ] Token exposto em captura de tela é tratado como vazado: revogar
      e gerar outro, sem reutilizar.
- [ ] Cópia de chave guardada fora dos painéis é apagada; se existir
      cópia esquecida, rotacionar a chave.
- [ ] Senha de conta de serviço e chave de assinatura do aplicativo
      ficam somente com a pessoa responsável, nunca compartilhadas
      para "agilizar" uma etapa.

## Monitoramento

- [ ] Sentry: olhar os alertas novos de produção no início do dia;
      erro real é corrigido direto por pull request próprio, ruído
      conhecido é classificado sem esconder erro de servidor ou rede.
- [ ] Logs do servidor após cada deploy e cada pagamento real nos
      primeiros dias, procurando os códigos estruturados de cobrança.
- [ ] Site e página pública de agendamento conferidos após cada
      deployment de produção, no computador e no celular.
- [ ] Advisors do Supabase revisados após cada migração; advisor novo
      é tratado ou registrado como risco aceito com motivo.
- [ ] Backup de rotina em dia combinada, além do backup prévio a
      mudanças; restauração ensaiada em ambiente descartável antes de
      depender dela.
- [ ] Caixa de entrada do e-mail de suporte publicado
      (`suporte@jobecomissoes.com.br`, página pública e README)
      configurada e recebendo de verdade, com teste de envio externo
      conferido. Enquanto não receber, o canal publicado de contato é
      o WhatsApp comercial; não anunciar o e-mail como canal atendido.

## O que nunca fazer

- Nunca mergear com CI vermelha ou pendente, nem reportar pronto sem
  conferir produção.
- Nunca aplicar migração em produção sem backup prévio, nem reaplicar
  migração já aplicada.
- Nunca colar segredo, documento pessoal ou dado bancário em chat,
  código, documento ou captura de tela.
- Nunca criar cobrança real de teste fora do plano de homologação,
  nem cobrar parceira fundadora pelo fluxo do dono.
- Nunca declarar caminho automático provado só pela tela quando o
  banco ou o provedor podem mostrar outra coisa: webhook se prova
  pelo evento aplicado, pagamento pelo livro, backup pela restauração.
- Nunca deixar fixture, barbearia de teste ou objeto de prova em
  produção ao fim de uma verificação.
- Nunca apagar histórico financeiro para "arrumar" um número:
  estorno e correção preservam o registro original.
- Nunca prometer em página pública preço, prazo ou recurso diferente
  do comportamento provado em produção.
