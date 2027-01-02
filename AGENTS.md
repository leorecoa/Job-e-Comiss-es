# AGENTS.md - Job & Comissões

## Contexto

Este repositório é uma SPA React 19 + TypeScript + Vite para barbearias,
publicada em https://www.jobecomissoes.com.br com deploy na Vercel.

O app inclui:

- Agenda interna de atendimentos e agendamento público em `/book` e
  `/agendar`, protegido por Cloudflare Turnstile.
- Dashboard financeiro, comissões, vales persistidos, fechamento mensal
  (conferência, não é registro de pagamento), registro de pagamento efetivo
  de comissões e relatórios PDF/CSV.
- Supabase (PostgreSQL com RLS) como fonte confiável dos dados;
  `localStorage` não é persistência de dado financeiro. Migrações 001–081
  aplicadas em produção (001–079 em 2026-12-31 e 080–081 em 2027-01-02,
  com backup antes), não reaplicar (068: avaliações do Google, colunas novas com
  exibição desligada por padrão; 069: fidelidade por selos, programa
  desligado por padrão; 070: selos restritos à equipe ativa; 071–072:
  validação de cobrança real concluída e plano interno removido; 073:
  conferência de valor do webhook pendente, estorno de ciclo antigo
  sem rebaixar período pago e livro da cobrança proporcional; 074:
  encerramento confirmado no provedor sem duplicar recorrência,
  pendência de órfão e fatura de renovação já emitida na troca de
  valor; 075: preço contratado por assinatura, sem reajuste
  automático ao mudar o preço público; 076: upgrade com diferença
  proporcional abaixo de R$ 5,00, mínimo do provedor, agendado para
  a renovação sem cobrança extra; 077: escrita direta da credencial
  de servidor (`service_role`) revogada em todas as tabelas, mantendo
  leitura direta e RPCs; 078: histórico de passes aposentados da
  Google Wallet para inativar o passe antigo ao gerar link novo de
  selos; 079: exclusão da conta apaga a fidelidade do proprietário
  no banco; 080: endereço público editável pelo dono, com o endereço
  anterior como apelido permanente que redireciona para o atual e
  identidade estável dos passes da Google Wallet; 081: validação
  completa do retrato do fechamento mensal, com forma exata,
  coerência interna, linhas por profissional, todos os totais e
  históricos de pagamentos e vales contra os registros oficiais).
  Migração 082 (precificação por ciclo, preço de fundador e recursos
  por plano) preparada e ainda não aplicada em produção: código
  publicado antes dela degrada assinar/trocar pela nova tabela com
  indisponível claro, sem tocar no provedor. Migração nova em
  produção somente com backup antes e aprovação explícita.
- Supabase Auth com papéis `owner`, `barber` e Super Admin, suporte
  administrativo e fila assistida de mensagens de WhatsApp.
- Cobrança recorrente com Asaas validada em produção em 2026-12-31
  (pagamento real de R$ 5,00 via Pix, líquido de R$ 4,01, webhook
  processado uma vez e assinatura ativada; plano interno de validação
  removido na migração 072, histórico preservado). Abrir a cobrança
  para novos clientes é decisão comercial do piloto controlado, com
  aprovação explícita do responsável.
- E-mails transacionais via Resend, monitoramento com Sentry, testes com
  Vitest e Playwright, CI no GitHub Actions.

## Regra Principal

Estabilidade primeiro.

Faça mudanças pequenas, focadas e revisáveis. Não faça refatorações grandes
sem pedido explícito. Nenhum arquivo de tela, componente, hook ou serviço
passa de 400 linhas sem justificativa registrada no PR; o `App.tsx` é só
composição (roteamento, provedores e montagem das telas). Confira com
`npm run check:sizes`.

## Antes de Alterar

1. Verifique a branch e o status:

```bash
git status --short --branch
```

2. Leia os arquivos relevantes antes de editar.
3. Preserve alterações existentes do usuário.
4. Não toque em financeiro, comissão, PDF/CSV, dashboard ou schema Supabase
   sem relação direta com a tarefa.

## Validação Padrão

Antes de finalizar, rode:

```bash
npm run check
npm run build
npm audit --audit-level=moderate
```

Se algum comando não puder ser executado, explique o motivo.

## Supabase e Migrações

- Nunca commite `.env`. Use `.env.example` para documentar variáveis.
- Segredo nunca é pedido nem colado em chat, issue ou PR; o valor é
  digitado direto no painel do serviço correspondente.
- Booking público não deve ler dados sensíveis de `appointments`.
- Em fluxo público, use `public.get_public_appointment_slots(uuid)` para
  disponibilidade ocupada por tenant. Não consulte `public.appointments`
  nem `public_appointment_slots` diretamente no frontend público.
- Leitura completa de `appointments` deve ser restrita ao painel interno
  autenticado.
- Não resolva bugs de Supabase desativando RLS, concedendo SELECT público
  em `appointments` ou criando fallback global de tenant.
- Migração em produção só é aplicada com backup feito antes e aprovação
  explícita do responsável. O código publicado antes da migração degrada
  com segurança: recurso indisponível com aviso claro, nunca sucesso falso.

## SaaS Security

- Preserve tenant isolation.
- Public flows must be scoped by `barbershop_id` or slug-resolved tenant.
- Do not add global tenant fallback.
- Do not grant public SELECT on `appointments`.
- Prefer small review-only SQL files for schema/RLS/security changes.
- Security PRs must be small, focused and auditable, with validation
  commands and rollout notes.

## Cobrança

- Sandbox e produção são ambientes separados; nunca use chave de produção
  para teste nem chave de sandbox para cobrar.
- A validação da cobrança real foi concluída em 2026-12-31 (sandbox,
  webhook com evento real, teste de baixo valor em produção e caminho de
  volta executado). Abrir a cobrança para novos clientes exige aprovação
  explícita do responsável.

## Git, PR e Merge

- Nomes e descrições sempre profissionais e técnicos, de acordo com o
  projeto: branch, commit e PR descrevem o que mudou, por quê e como foi
  testado, sem referência pessoal, apelido, linguagem de conversa ou
  rótulo interno de fase/etapa.
- Commits pequenos e com escopo claro; branch curta e descritiva
  (`fix/`, `feat/`, `docs/`, `test/`).
- README e documentação afetada são atualizados no mesmo PR da
  implementação, dizendo o mesmo estado da produção. Toda entrega que
  muda fato público atualiza o README no mesmo PR, conferindo a lista:
  preços dos planos, estado do piloto, estado da cobrança, selos de
  fidelidade e Google Wallet, migrações vigentes e identidade visual.
  O contrato `tests/contracts/readme-fatos-publicos.test.ts` barra
  frase desatualizada e exige os fatos vigentes; ao mudar um fato,
  atualize README e contrato juntos, nunca só um dos dois.
- Merge somente com CI totalmente verde, em squash com título e mensagem
  explícitos. Depois do merge, confira também os checks de push da `main`
  e a produção antes de considerar a entrega pronta.
- Não inclua `node_modules`, `dist`, `.env` ou arquivos temporários.
