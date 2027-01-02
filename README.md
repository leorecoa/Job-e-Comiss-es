# Job & Comissões

**O sistema para barbearias que fecha o mês sem briga: agenda, agendamento online e comissão de cada barbeiro calculada, conferida e paga com registro.**

[![CI](https://github.com/leorecoa/Job-e-Comiss-es/actions/workflows/ci.yml/badge.svg)](https://github.com/leorecoa/Job-e-Comiss-es/actions/workflows/ci.yml)
[![Licença proprietária](https://img.shields.io/badge/licen%C3%A7a-propriet%C3%A1ria-171512?style=flat-square)](./LICENSE)

**Produto:** [www.jobecomissoes.com.br](https://www.jobecomissoes.com.br) · **Agendamento de demonstração:** [www.jobecomissoes.com.br/book](https://www.jobecomissoes.com.br/book)

![Painel de comissões com dados de demonstração](./docs/assets/painel-comissoes.svg)

## Para quem é

Para o dono de barbearia que hoje controla agenda no WhatsApp, comissão no caderno ou na planilha e fecha o mês sem saber ao certo quanto deve para cada barbeiro. O Job & Comissões nasceu dentro de uma barbearia real e organiza a operação inteira em um painel só: dono, barbeiros e cliente final, cada um no seu fluxo.

## O que resolve

- **Cliente marcando sozinho, a qualquer hora** — link público próprio de cada barbearia, em 4 passos no celular, sem login e sem conflito de horário; o dono pode editar o endereço do link e o endereço anterior continua abrindo, redirecionando para o atual.
- **Página com a cara da barbearia** — nome, logo, capa e cores próprios, com QR code para imprimir e compartilhar; a prévia do link de agendamento e do cartão de selos compartilhados também veste a barbearia, nunca a plataforma.
- **Comissão sem conta de cabeça** — calculada por profissional a partir dos atendimentos registrados, com percentual por serviço.
- **Vale descontado do saldo** — adiantamento registrado, vinculado ao profissional e abatido automaticamente.
- **Fechamento que não finge pagamento** — fechar o mês confere os valores; o pagamento é registrado à parte, com valor, data e forma, inclusive parcial.
- **Avaliações do Google na página** — o dono cola o link oficial, liga a exibição e o cliente vê e avalia sem sair do fluxo de agendamento.
- **Selos de fidelidade sem custo** — cartão do cliente claro, com logo discreta, nome e capa da barbearia como faixa fotográfica, link próprio para acompanhar e salvar na Google Wallet no Android (no iPhone, o cliente acompanha pelo link), com saldo e identidade atualizados a cada lançamento, passe antigo inativado ao gerar link novo e passes inativados ao excluir a conta do proprietário; o proprietário envia recado manual para todos os cartões salvos na carteira ou só para um cliente escolhido e, com coordenadas exatas no link completo do Google Maps, o passe pode lembrar o cliente perto da barbearia — aviso sem entrega garantida, pois depende das notificações e da localização do celular; a equipe lança selo, indicação e resgate na Gestão.
- **Confirmação no e-mail do cliente** — quem informa o e-mail ao agendar recebe o horário confirmado na hora, com logo, nome e cor da barbearia no topo da mensagem, e fica no canal de retorno e fidelidade da barbearia, sem custo extra.
- **Mensagens prontas no seu WhatsApp** — confirmações, lembretes e recuperação de clientes em fila, para conferir e enviar com um toque, sem envio automático.
- **Painel volta onde você estava** — atualizar a página mantém aberta a aba em que você estava (Hoje, Agenda, Mensagens, Clientes, Vales, Vendas, Comissões ou Gestão), pelo endereço da página.

![Agendamento público com dados de demonstração](./docs/assets/agendamento-publico.svg)

## Planos

| Plano | Para quem | Preço |
| --- | --- | --- |
| **Essencial** | Barbearias com 1–2 barbeiros, sem fidelidade, Google Wallet e avaliações do Google | R$ 59,90/mês ou R$ 599,00/ano |
| **Equipe** | Barbearias com 3–5 barbeiros, com fidelidade, Google Wallet e avaliações do Google | R$ 89,90/mês ou R$ 899,00/ano |
| **Rede** | Barbearias com 6+ barbeiros, com todos os recursos, contratação por contato | R$ 129,90/mês ou R$ 1.299,00/ano |

**14 dias grátis no plano Essencial** ao criar a barbearia, sem cartão, sem pagamento no cadastro e sem os recursos pagos durante o teste. Quem assina mantém o preço contratado na assinatura: mudar o preço público vale para novos contratos, sem reajuste automático de quem já assina. Durante a oferta de fundador, Essencial sai por R$ 49,90/mês ou R$ 499,00/ano e Equipe por R$ 79,90/mês ou R$ 799,00/ano, com o preço travado no contrato enquanto a assinatura seguir ativa; cancelar perde o preço de fundador. As barbearias parceiras fundadoras do piloto seguem sem cobrança. Equipes com 6+ barbeiros falam com a gente pelo e-mail suporte@jobecomissoes.com.br.

## Como começar

1. Acesse [www.jobecomissoes.com.br](https://www.jobecomissoes.com.br) e crie a conta da barbearia em **Começar agora**.
2. Cadastre serviços, preços, percentuais de comissão e barbeiros no onboarding guiado.
3. Publique o link de agendamento da sua barbearia e compartilhe com os clientes.
4. Acompanhe agenda, vendas e comissões no painel — e feche o mês com os valores conferidos.

## Confiança

- **Cada barbearia isolada** — dono opera a própria barbearia; barbeiro opera só o próprio escopo.
- **Financeiro auditável** — comissão, vale, fechamento e pagamento são registros separados, com histórico.
- **Equipe entra por convite** — quem recebe vê de qual barbearia é o convite antes de aceitar.
- **Privacidade** — política pública e exclusão da própria conta dentro do sistema.

O detalhe de cada comportamento — cobrança, presença pública, convite, aplicativo e segurança — está em [docs/detalhes-do-produto.md](./docs/detalhes-do-produto.md) e na [documentação completa](./docs/README.md).

**Stack:** React 19 · TypeScript · Vite · Tailwind CSS · Supabase · Vercel · Asaas · Resend · Sentry · Vitest · Playwright

## Estado atual

Produto em **piloto controlado** com barbearias reais, na identidade editorial clara com verde-garrafa e migrações 001–081 aplicadas em produção, com backup antes das últimas e sem reaplicar, e a migração 082 (precificação por ciclo, preço de fundador e recursos por plano) preparada e ainda não aplicada em produção — a nova tabela de planos ativa somente após a aplicação com backup e aprovação explícita: 077 (credencial de servidor somente leitura nas tabelas do banco), 078 (histórico de passes aposentados da Google Wallet, para inativar o passe antigo ao gerar link novo de selos) e 079 (exclusão da conta apaga a fidelidade do proprietário no banco) em 31 de dezembro de 2026, e 080 (endereço público editável pelo dono, com o endereço anterior como apelido permanente que redireciona para o atual e identidade estável dos passes da Google Wallet) e 081 (validação completa do retrato do fechamento mensal: linhas por profissional, todos os totais e históricos de pagamentos e vales conferidos contra os registros oficiais) em 2 de janeiro de 2027, com backup antes de cada aplicação e contagens conferidas antes e depois. A cobrança por assinatura foi validada de ponta a ponta em produção em 31 de dezembro de 2026, com pagamento real de baixo valor via Pix (R$ 5,00 brutos, R$ 4,01 líquidos após a taxa do provedor), webhook processado uma única vez e assinatura ativada; o plano interno usado na validação foi removido em seguida e o histórico da cobrança, preservado. Abrir a cobrança para novos clientes é decisão comercial do piloto, não etapa técnica pendente. A abertura do aplicativo é um gesto só, sem texto: o monograma da tesoura surge, fecha uma vez e a cortina de duas metades abre somente com o aplicativo pronto (cerca de 550ms quando ele já está pronto); as rotas públicas (`/`, selos e agendamento da barbearia) pintam de imediato, sem abertura. O histórico de versões está no [changelog](./CHANGELOG.md).

## Desenvolvimento

Pré-requisitos: Node.js 22 e npm.

```bash
git clone https://github.com/leorecoa/Job-e-Comiss-es.git
cd Job-e-Comiss-es
npm install
cp .env.example .env
npm run dev
```

Validação completa (testes, typecheck e build): `npm run check`. A CI também aplica todas as migrações e roda os testes SQL (pgTAP) em PostgreSQL descartável a cada PR, então migração ou teste de banco quebrado não mergeia. Nenhum merge entra na `main` com a CI vermelha ou pendente. Arquitetura, variáveis de ambiente, migrações e deploy estão na [documentação](./docs/README.md).

## Licença

Software proprietário — todos os direitos reservados. Este repositório não é open source: nenhum uso, cópia, modificação ou distribuição é permitido sem autorização prévia e por escrito do titular. Consulte o arquivo [LICENSE](./LICENSE).

## Autor

Desenvolvido por **Leandro Jessé** — desenvolvedor de produtos com IA, sistemas de gestão para barbearias, Recife/PE.

GitHub: https://github.com/leorecoa
