# Job & Comissões

**O sistema para barbearias que fecha o mês sem briga: agenda, agendamento online e comissão de cada barbeiro calculada, conferida e paga com registro.**

[![CI](https://github.com/leorecoa/Job-e-Comiss-es/actions/workflows/ci.yml/badge.svg)](https://github.com/leorecoa/Job-e-Comiss-es/actions/workflows/ci.yml)
[![Licença proprietária](https://img.shields.io/badge/licen%C3%A7a-propriet%C3%A1ria-171512?style=flat-square)](./LICENSE)

**Produto:** [www.jobecomissoes.com.br](https://www.jobecomissoes.com.br) · **Agendamento de demonstração:** [www.jobecomissoes.com.br/book](https://www.jobecomissoes.com.br/book)

![Painel de comissões com dados de demonstração](./docs/assets/painel-comissoes.svg)

## Para quem é

Para o dono de barbearia que hoje controla agenda no WhatsApp, comissão no caderno ou na planilha e fecha o mês sem saber ao certo quanto deve para cada barbeiro. O Job & Comissões nasceu dentro de uma barbearia real e organiza a operação inteira em um painel só: dono, barbeiros e cliente final, cada um no seu fluxo.

## O que resolve

- **Cliente marcando sozinho, a qualquer hora** — link público próprio de cada barbearia, em 4 passos no celular, sem login e sem conflito de horário; no celular as opções (serviços, profissionais, dias e horários) rolam dentro da própria área, com resumo e botões sempre visíveis e sem deslocamento lateral da página.
- **Comissão sem conta de cabeça** — calculada por profissional a partir dos atendimentos registrados, com percentual por serviço.
- **Vale descontado do saldo** — adiantamento registrado, vinculado ao profissional e abatido automaticamente, com estorno auditado.
- **Fechamento que não finge pagamento** — fechar o mês é a conferência dos valores; o pagamento efetivo é registrado à parte, com valor, data, forma, responsável, pagamento parcial e estorno que preserva o histórico.
- **Saldo provado pelo banco** — o teto do pagamento é recalculado no servidor a partir dos registros oficiais; valor manipulado no navegador não autoriza pagamento acima do saldo real.
- **Pagamento conferido pelo valor** — a confirmação automática só ativa ou renova a assinatura quando o valor bruto pago alcança o preço do plano; pagamento abaixo do preço ou sem valor fica registrado com pendência de reconciliação no banco, sem liberar o plano. Estorno e chargeback voltam a assinatura a inadimplente com tolerância e pendência registrada.
- **Assinatura sem duplicidade** — assinar, desfazer o cancelamento e gerar a diferença proporcional do upgrade reservam a barbearia no banco antes de falar com o provedor de pagamento: clique duplo ou repetição simultânea é recusado sem criar uma segunda assinatura ou cobrança.
- **Cobrança que não sequestra a agenda** — assinatura com período de teste, tolerância após o vencimento e bloqueio suave no banco: novos agendamentos e registros pausam, mas agenda, financeiro e cadastros continuam visíveis para consulta.
- **Troca de plano e cancelamento sem perder o já pago** — subir de plano em ciclo pago cobra só a diferença proporcional ao tempo restante e libera o plano maior após o pagamento; descer vale na renovação, sem crédito e sem perder o limite atual no ciclo pago; cancelar mantém o acesso até o fim do teste ou do período pago, com tolerância de 3 dias depois.

![Agendamento público com dados de demonstração](./docs/assets/agendamento-publico.svg)

## Planos

| Plano | Para quem | Preço |
| --- | --- | --- |
| **Essencial** | Barbearias com 1–2 barbeiros | R$ 49,90/mês |
| **Equipe** | Barbearias com 3–5 barbeiros | R$ 79,90/mês |

**14 dias grátis no plano Essencial** ao criar a barbearia, sem cartão e sem pagamento no cadastro; durante o teste, assinar ou trocar para o Equipe é recusado e a troca fica para depois da ativação. Ao fim do teste há 3 dias de tolerância; depois, novos agendamentos pausam até assinar, com a agenda e o histórico sempre visíveis. As barbearias parceiras fundadoras do piloto seguem sem cobrança por decisão comercial explícita. Equipes com 6+ barbeiros falam com a gente pelo e-mail suporte@jobecomissoes.com.br.

## Como começar

1. Acesse [www.jobecomissoes.com.br](https://www.jobecomissoes.com.br), conheça o produto na página pública e crie a conta da barbearia em **Começar agora**.
2. Cadastre serviços, preços, percentuais de comissão e barbeiros no onboarding guiado.
3. Publique o link de agendamento da sua barbearia e compartilhe com os clientes.
4. Acompanhe agenda, vendas e comissões no painel — e feche o mês com os valores conferidos.

## Por dentro

- **Multi-tenant de verdade** — cada barbearia isolada no banco por Row Level Security; dono opera a própria barbearia, barbeiro opera só o próprio escopo.
- **Agendamento público protegido** — disponibilidade por funções dedicadas, sem leitura direta da tabela de agendamentos, com proteção anti-robô fail-closed (sem a chave de verificação no servidor, o agendamento público pausa com mensagem clara em vez de aceitar envio sem verificação) e respostas de horários e catálogo validadas antes de qualquer cache público. Cada barbearia tem página própria com nome, logo, capa e cores, e a prévia do link compartilhado no WhatsApp mostra a identidade dela, não a da plataforma. O cadastro já pede logo, capa e cores em passo opcional com prévia ao vivo e entrega o link com QR code para imprimir. As cores escolhidas tingem a página pública inteira (cabeçalho, seleções e destaques) com contraste de texto garantido. Logo quadrada (512 × 512 px) ou larga (até 1024 × 512 px) aparece inteira e legível no cabeçalho, sem corte; capa em 8:3 (1600 × 600 px) tem zona segura na prévia e recorte guiado no upload. Na Gestão, cada imagem tem botão e estado próprios (Publicada ou Falta salvar), o salvar fica junto aos quadros de logo e capa e imagem substituída ganha endereço novo, aparecendo na hora na prévia e na página pública. O WhatsApp da barbearia é gravado com o código do Brasil (55) e o botão de contato da página pública corrige na leitura número antigo salvo sem o código, sem duplicar em número já internacional. O Instagram aceita @usuario, usuario ou o link e é gravado normalizado, com erro claro para formato inválido. Na presença pública, recarregar os dados não apaga edição não salva (com aviso na tela) e os controles de edição só aparecem para o dono confirmado.
- **Convite de equipe com prévia e retomada** — quem recebe o link vê de qual barbearia é o convite, para qual profissional e até quando vale, antes de entrar ou aceitar; token inválido, expirado, revogado ou já aceito mostra o mesmo aviso genérico, sem revelar dado de outra barbearia. Sair, trocar de aplicativo ou recarregar a aba retoma o convite guardado na sessão da aba, sem reabrir o link e sem guardar token em armazenamento persistente ou na URL. Erro de entrada ou de aceite diz o próximo passo: conferir o e-mail destinatário, tentar de novo ou pedir um novo convite.
- **Mensagens assistidas sem envio automático** — confirmações, lembretes, cancelamentos e recuperação de clientes inativos aparecem em fila com texto pronto para o dono conferir e enviar com um toque no próprio WhatsApp. A fila só aparece depois de carregar o que já foi enviado e quem pediu para não receber, agendamento sem barbearia nunca entra na fila de outra barbearia, marcar "não quer receber" tem desfazer e modelo de texto vazio volta ao texto padrão.
- **Financeiro auditável** — comissão, vale, fechamento e pagamento são registros separados, com histórico e trilha de auditoria.
- **Página pública na raiz** — visitante sem sessão conhece produto e planos, testa a demonstração fictícia do agendamento público no próprio hero — montada na carga, em etapas dentro do celular (serviço, profissional, data e hora e confirmação), cada etapa cabendo na tela do aparelho, sem rolagem — e em `/book` (dados fictícios, sem reserva real; o link de cada barbearia segue em `/book/:slug`); quem já tem sessão segue para o painel e o aplicativo Android abre direto no acesso da equipe.
- **Aplicativo instalável** — manifesto com ícones PNG 192/512 e maskable na identidade editorial de fundo claro neutro e verde garrafa, abertura em tela cheia e cores coerentes com a interface.
- **Vínculo de domínio do aplicativo Android** — arquivo `assetlinks.json` publicado em `/.well-known/` para o pacote `br.com.jobecomissoes.app`, permitindo a abertura em tela cheia sem barra do navegador (Trusted Web Activity).
- **Aplicativo Android sem condução a pagamento** — na sessão aberta pelo aplicativo, plano e histórico são apenas para consulta; assinatura e pagamento não são conduzidos dentro do aplicativo.
- **Exclusão de conta e privacidade** — exclusão da própria conta dentro do sistema com confirmação por senha com freio de tentativas e cancelamento da recorrência no provedor antes de apagar, sem cobrança órfã; página pública de pedido de exclusão em [`/excluir-conta`](https://www.jobecomissoes.com.br/excluir-conta) e política de privacidade em [`/privacidade`](https://www.jobecomissoes.com.br/privacidade), apagando ou anonimizando dados pessoais e retendo valores financeiros sem identificação.
- **Senha nova com mínimo de 8 caracteres** — vale no cadastro e na troca de senha; quem já tem senha menor continua entrando normalmente.
- **Objeto novo do banco fechado por padrão** — tabela, sequência ou função nova no schema público nasce sem concessão ampla para visitante ou usuário autenticado; cada migração concede explicitamente só o necessário, sem alterar os objetos existentes.
- **Segredo fora do navegador** — o build do cliente lê somente variáveis públicas com prefixo `VITE_`; chave de servidor nunca é embutida no pacote entregue ao navegador, com teste de contrato barrando o retorno do padrão antigo.
- **Operação da plataforma** — painel administrativo e suporte com papéis separados, monitoramento de erros e documentação técnica completa em [`docs/`](./docs/README.md).

**Stack:** React 19 · TypeScript · Vite · Tailwind CSS · Supabase (Auth, PostgreSQL, RLS) · Vercel · Asaas · Resend · Sentry · Vitest · Playwright

## Estado atual

Produto em **piloto controlado** com barbearias reais, cobrança por assinatura implementada e validada em ambiente de teste, com ativação em produção em andamento e verificação comercial final registrada. O detalhe técnico e operacional — arquitetura, segurança, cobrança, deploy, auditoria, homologação e histórico de versões — vive na [documentação](./docs/README.md) e no [changelog](./CHANGELOG.md), que dizem o mesmo estado que a produção.

## Desenvolvimento

Pré-requisitos: Node.js 22 e npm.

```bash
git clone https://github.com/leorecoa/Job-e-Comiss-es.git
cd Job-e-Comiss-es
npm install
cp .env.example .env
npm run dev
```

Validação completa (testes, typecheck e build): `npm run check`. Nenhum merge entra na `main` com a CI vermelha ou pendente. Variáveis de ambiente, sequência de migrações e deploy estão em [docs/deployment.md](./docs/deployment.md).

## Licença

Software proprietário — todos os direitos reservados. Este repositório não é open source: nenhum uso, cópia, modificação ou distribuição é permitido sem autorização prévia e por escrito do titular. Consulte o arquivo [LICENSE](./LICENSE).

## Autor

Desenvolvido por **Leandro Jessé** — barbeiro e desenvolvedor, Recife/PE.

GitHub: https://github.com/leorecoa

