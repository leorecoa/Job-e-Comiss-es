# Contribuindo

Obrigado por considerar contribuir com o Job e Comissões.

Este projeto usa um fluxo simples: criar uma issue, abrir uma branch
pequena, validar localmente e enviar um pull request.

## Ambiente local

```bash
npm install
npm run dev
```

## Antes de abrir PR

Rode o gate completo:

```bash
npm run check
npm audit --audit-level=moderate
```

## Padrão de branch

Use nomes curtos, descritivos e profissionais, de acordo com o projeto,
sem referência pessoal, apelido, linguagem de conversa ou rótulo interno
de fase/etapa:

- `fix/descricao-curta`
- `feat/descricao-curta`
- `docs/descricao-curta`
- `test/descricao-curta`

## Padrão de commit

Prefira commits pequenos com prefixos claros e descrição profissional e
técnica do que mudou:

- `fix: corrige cálculo de comissão`
- `feat: adiciona filtro por barbeiro`
- `docs: atualiza guia de instalação`
- `test: cobre regras de relatório`

## Checklist do PR

- A mudança resolve uma issue ou melhoria clara.
- Título e descrição do PR são profissionais e técnicos: o que mudou, por
  quê e como foi testado, sem referência pessoal ou linguagem de conversa.
- README e documentação afetada foram atualizados no mesmo PR, dizendo o
  mesmo estado da produção.
- `npm run check` passa localmente.
- `npm audit --audit-level=moderate` não reporta vulnerabilidades.

## Merge

- Merge somente com CI totalmente verde, em squash com título e mensagem
  explícitos.
- Depois do merge, confira também os checks de push da `main` e a produção
  antes de considerar a entrega pronta.

## Fechando issues

Quando o PR resolver uma issue, inclua no corpo do PR:

```text
Closes #NUMERO_DA_ISSUE
```

## Tamanho de arquivo

Nenhum arquivo de tela, componente, hook ou serviço deve passar de 400
linhas sem justificativa registrada no PR. Arquivo que se aproxima do
teto é quebrado em componentes ou hooks próprios, em PRs pequenos e sem
mudança de comportamento, antes de receber funcionalidade nova. O
`App.tsx` é só composição: roteamento, provedores e montagem das telas.

Confira com:

```bash
npm run check:sizes
```

O comando roda em modo de aviso: lista os arquivos acima do teto sem
travar a entrega, para a quebra ser planejada em frentes pequenas.
