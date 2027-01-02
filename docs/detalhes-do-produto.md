# Detalhes do produto

Detalhe de comportamento que não cabe na vitrine do [README](../README.md): o que cada fluxo faz, quais limites valem e onde conferir o desenho técnico completo.

## Agendamento público e presença da barbearia

- Disponibilidade por funções dedicadas, sem leitura direta da tabela de agendamentos, com proteção anti-robô fail-closed: sem a chave de verificação no servidor, o agendamento público pausa com mensagem clara em vez de aceitar envio sem verificação. Respostas de horários e catálogo são validadas antes de qualquer cache público; erro e resposta malformada nunca são cacheados.
- Cada barbearia tem página própria com nome, logo, capa e cores; a prévia do link compartilhado mostra a identidade dela, não a da plataforma, inclusive com símbolos como `$` no nome.
- O cadastro pede logo, capa e cores em passo opcional com prévia ao vivo e entrega o link com QR code. A primeira página abre com a capa como cabeçalho e a logo sobreposta; a tela final de confirmação repete capa, logo e nome da barbearia no topo, com a plataforma citada só em rodapé discreto. A capa recebe véu escuro verde em degradê sutil com moldura fina, no modelo das artes da marca, e a logo sobreposta tem fundo claro próprio para ler sobre qualquer foto; cartões do fluxo têm moldura fina em tom sage sobre a superfície clara plana, sem tema escuro nem brilho decorativo. Sem capa, faixa editorial verde-garrafa com o mesmo véu sustenta a identidade; sem logo, inicial e nome da loja na cor ajustada.
- A cor da barbearia tinge destaques, seleções e botões primários do fluxo público em tom ajustado para contraste AA (4,5:1) sobre a superfície clara e sobre o sage da seleção; cor clara demais escurece preservando o matiz e cor quase branca cai para o verde-garrafa. A cor crua nunca pinta texto. Serviço, profissional, data e horário selecionados usam o mesmo padrão: fundo sage, borda no tom ajustado e selo de check legível. No resumo confirmado, data/hora e preço seguem legíveis em qualquer cor de loja e preço inexistente omite a linha.
- Logo quadrada (512 × 512 px) ou larga (até 1024 × 512 px) aparece inteira e legível no cabeçalho, sem corte; capa em 8:3 (1600 × 600 px) tem zona segura na prévia e recorte guiado no upload.
- Na Gestão, cada imagem tem botão e estado próprios (Publicada ou Falta salvar), o salvar fica junto aos quadros de logo e capa e imagem substituída ganha endereço novo, aparecendo na hora na prévia e na página pública.
- O WhatsApp da barbearia é gravado com o código do Brasil (55); o botão de contato corrige na leitura número antigo salvo sem o código, sem duplicar em número já internacional.
- O Instagram aceita `@usuario`, `usuario` ou o link e é gravado normalizado, com erro claro para formato inválido. Valor antigo fora do formato não trava salvar outro dado nem é apagado em silêncio.
- Recarregar os dados da presença pública não apaga edição não salva (com aviso na tela) e os controles de edição só aparecem para o dono confirmado.
- No celular, as opções do agendamento (serviços, profissionais, dias e horários) rolam dentro da própria área, com resumo e botões sempre visíveis e sem deslocamento lateral da página.

Desenho técnico: [public-booking-branding.md](public-booking-branding.md), [public-booking-vercel-proxy.md](public-booking-vercel-proxy.md) e [public-booking-abuse-protection.md](public-booking-abuse-protection.md).

## Comissão, vale e fechamento

- Comissão calculada por profissional a partir dos atendimentos registrados, com percentual por serviço.
- Vale registrado, vinculado ao profissional e abatido do saldo, com estorno auditado.
- Fechar o mês é a conferência dos valores; o pagamento efetivo é registrado à parte, com valor, data, forma, responsável, pagamento parcial e estorno que preserva o histórico. Mês fechado exibe e exporta o retrato gravado no fechamento, mesmo que os dados mudem depois; concluir atendimento, lançar ou estornar vale em mês fechado exige reabrir o mês antes, com a reabertura registrada. Mês futuro e mês sem movimento não são fecháveis.
- Sem fuso horário financeiro configurado, vale America/Sao_Paulo na tela e no banco, para o dia/mês de cada lançamento não depender do aparelho. Na Gestão, os fusos financeiro e operacional são escolhidos em seletor com os fusos brasileiros em nome amigável (Recife, São Paulo, Manaus etc.); valor salvo fora da lista continua como opção atual, sem troca automática. Relatórios em carregamento ou com erro de carga bloqueiam fechar e exportar: valor zerado de carga nunca vira fechamento nem arquivo.
- O teto do pagamento é recalculado no servidor a partir dos registros oficiais; valor manipulado no navegador não autoriza pagamento acima do saldo real.

## Assinatura e cobrança

- Período de teste de 14 dias no plano Essencial, sem cartão; durante o teste, assinar ou trocar para o Equipe é recusado e a troca fica para depois da ativação.
- Ao fim do teste há 3 dias de tolerância; depois, novos agendamentos e registros pausam até assinar, com agenda, financeiro e cadastros sempre visíveis para consulta.
- A confirmação automática só ativa ou renova a assinatura quando o valor bruto pago alcança o preço do plano; pagamento abaixo do preço ou sem valor fica registrado com pendência de reconciliação, sem liberar o plano. Estorno e chargeback voltam a assinatura a inadimplente com tolerância e pendência registrada.
- Assinar, desfazer o cancelamento e gerar a diferença proporcional do upgrade reservam a barbearia no banco antes de falar com o provedor de pagamento: clique duplo ou repetição simultânea é recusado sem criar segunda assinatura ou cobrança.
- Subir de plano em ciclo pago cobra só a diferença proporcional ao tempo restante e libera o plano maior após o pagamento; descer vale na renovação, sem crédito e sem perder o limite atual no ciclo pago; cancelar mantém o acesso até o fim do teste ou do período pago, com tolerância de 3 dias depois.
- As barbearias parceiras fundadoras do piloto seguem sem cobrança por decisão comercial explícita.

Desenho técnico: [billing-asaas.md](billing-asaas.md) e [commercial-access-policy.md](commercial-access-policy.md).

## Convite de equipe

- Quem recebe o link vê nome da barbearia, profissional e validade antes de entrar ou aceitar; token inválido, expirado, revogado ou já aceito mostra o mesmo aviso genérico, sem revelar dado de outra barbearia.
- Sair, trocar de aplicativo ou recarregar a aba retoma o convite guardado na sessão da aba, sem reabrir o link e sem guardar token em armazenamento persistente ou na URL.
- Erro de entrada, cadastro ou aceite diz o próximo passo: conferir o e-mail destinatário, tentar de novo ou pedir um novo convite.

Desenho técnico: [team-invitations.md](team-invitations.md).

## Mensagens assistidas

Confirmações, lembretes, cancelamentos e recuperação de clientes inativos aparecem em fila com texto pronto para o dono conferir e enviar com um toque no próprio WhatsApp, sem envio automático. A fila só aparece depois de carregar o que já foi enviado e quem pediu para não receber; agendamento sem barbearia nunca entra na fila de outra; marcar "não quer receber" tem desfazer e modelo de texto vazio volta ao texto padrão.

## Página pública, aplicativo e conta

- Visitante sem sessão conhece produto e planos na raiz e testa a demonstração fictícia do agendamento no hero e em `/book` (dados fictícios, sem reserva real; o link de cada barbearia segue em `/book/:slug`). Quem já tem sessão segue para o painel e o aplicativo Android abre direto no acesso da equipe.
- Aplicativo instalável com ícones na identidade editorial, abertura em tela cheia e vínculo de domínio do Android (`assetlinks.json` em `/.well-known/`, pacote `br.com.jobecomissoes.app`).
- Na sessão aberta pelo aplicativo Android, plano e histórico são apenas para consulta; assinatura e pagamento não são conduzidos dentro do aplicativo.
- Exclusão da própria conta dentro do sistema, com confirmação por senha com freio de tentativas e cancelamento da recorrência no provedor antes de apagar; página pública de pedido de exclusão em `/excluir-conta` e política de privacidade em `/privacidade`, apagando ou anonimizando dados pessoais e retendo valores financeiros sem identificação.
- Senha nova com mínimo de 8 caracteres no cadastro e na troca; quem já tem senha menor continua entrando normalmente.

## Segurança e operação

- Cada barbearia isolada no banco por Row Level Security; dono opera a própria barbearia, barbeiro opera só o próprio escopo.
- Tabela, sequência ou função nova no schema público nasce sem concessão ampla para visitante ou usuário autenticado; cada migração concede explicitamente só o necessário.
- O build do cliente lê somente variáveis públicas com prefixo `VITE_`; chave de servidor nunca é embutida no pacote entregue ao navegador.
- Painel administrativo e suporte com papéis separados, monitoramento de erros e documentação técnica completa em [docs/README.md](README.md).
- Leitura completa das listas da barbearia: agenda interna, registros financeiros, vales, pagamentos de comissão, marcações de mensagem, fechamentos mensais, profissionais, serviços, convites e vínculos são lidos em lotes de 1000 com ordenação estável e desempate por identificador, porque a API do banco devolve no máximo 1000 linhas por resposta. Sem os lotes, uma barbearia com mais de 1000 agendamentos perdia os horários futuros da agenda interna (ordenada do mais antigo para o mais novo) e os totais de comissão, clientes e contagens por profissional/serviço ficavam truncados em silêncio. Os horários futuros ocupados e o catálogo da página pública seguem a mesma leitura em lotes no servidor. Erro em qualquer lote interrompe a leitura com aviso; lista parcial nunca é apresentada como completa. Nenhuma migração foi necessária: a paginação usa ordenação e faixa sobre as consultas e funções existentes.


## Confirmação de agendamento por e-mail

- Campo opcional `clientEmail` na etapa de confirmação do agendamento público; vazio mantém o fluxo atual, preenchido exige formato de e-mail válido no navegador e no servidor.
- O envio acontece no servidor (`api/public-booking/_confirmation-email.ts`) depois que a RPC confirma a reserva, reutilizando `RESEND_API_KEY` e o remetente verificado (`INVITATION_EMAIL_FROM` quando definido, senão `nao-responda@jobecomissoes.com.br`). Sem a chave, o envio é pulado em silêncio.
- Barbearia, profissional e serviço são lidos do banco com filtro de tenant; o navegador não escolhe nomes nem destinatário de outra barbearia. Dados são escapados no HTML e o e-mail do cliente não é persistido.
- A mensagem veste a barbearia do agendamento: logo discreta, nome e cor dela abrem o HTML sobre superfície clara editorial declarada como esquema claro (sem logo, inicial e nome na cor dela; cor ajustada para contraste legível, logo/cor inválida cai para o padrão sem quebrar). Assunto e texto puro abrem com a barbearia, o remetente mostra o nome dela no domínio verificado do sistema e a plataforma aparece só no rodapé discreto de quem enviou.
- A resposta da criação informa `emailConfirmation` (`sent`, `failed` ou `skipped`); falha de envio nunca desfaz a reserva. A tela de sucesso mostra o resultado quando o cliente informou e-mail: confirmação enviada ou reserva confirmada sem o e-mail.
- Aviso visível já na primeira página do agendamento, junto ao campo de e-mail e no rodapé da confirmação: o cliente recebe a confirmação do horário e pode receber avisos de retorno e fidelidade da barbearia; o texto não promete lembrete programado.
- Lembrete antes do horário: próximo passo, depende de fila/cron de envio programado, ainda não configurado.

## Agenda, clientes e catálogo (migração 066)

- Concluir ou marcar falta só a partir do horário agendado (`start_at <= agora`), na tela e no banco; atendimento futuro não libera o horário nem gera financeiro cedo.
- Editar agendamento mantendo o horário corrige cliente, telefone, barbeiro e serviço sem forçar remarcação, inclusive em agendamento passado ou cancelado; remarcar é ação explícita. Cancelar com barbeiro/serviço inativo continua possível; reativar cancelado valida disponibilidade quando o horário é futuro e explica o motivo quando não é seguro.
- Snapshots de barbeiro/serviço na edição são derivados no servidor a partir do catálogo; manter o mesmo serviço preserva preço e comissão históricos.
- Desativar/excluir barbeiro ou serviço com agendamentos futuros é recusado com a contagem e a orientação de cancelar ou remarcar antes. Exclusão no catálogo pede confirmação e confere a linha removida; item com histórico é desativado.
- Catálogo: preço aceita vírgula brasileira e rejeita vazio/negativo com erro claro; duração inteira de 5 a 480 minutos; nome duplicado na barbearia tem mensagem própria; comissão vazia é ausência de taxa (não zero) e só o dono lê `commission_rate`, via RPC interna `get_internal_services`.
- Clientes: busca sobre todos os registros carregados, exibição paginada, etiqueta Novidade na primeira visita e Da Casa a partir da segunda, chave nome + telefone normalizado (sem código do país) e busca por dígitos. Carregando e erro têm estados próprios, diferentes de lista vazia.
- Telefone do agendamento manual é obrigatório e marcado, com validação de DDD e celular com 9 no campo; o link de WhatsApp da agenda formata data e hora no fuso operacional da barbearia.
- Agendamento público: antecedência mínima de 30 minutos e horizonte máximo de 60 dias na disponibilidade e na criação (API e banco); horários ocupados expõem apenas profissional e intervalo dentro do horizonte; horário expirado durante o preenchimento volta para a etapa de data e hora; dia fechado é rotulado a partir dos horários de funcionamento configurados.
- Encaixe manual fora da jornada ou sobreposto não faz parte da regra atual: agendamento manual e público seguem a disponibilidade configurada (jornada, folgas e conflitos). Liberar encaixe exige decisão de regra própria, fora desta correção.

## Cadastro e agendamento público (migração 067)

- Endereço do link da barbearia entre 3 e 80 caracteres no cadastro, no repositório e nas funções do banco, com limites de nome (120), endereço (300), descrição (1000) e senha nova (8 a 72), sem palavra reservada de rota. Com a migração 080 aplicada em produção em 2 de janeiro de 2027 (com backup antes), o dono troca o endereço em Gestão → Presença pública pela função `change_barbershop_slug`: o endereço anterior fica como apelido permanente da mesma barbearia, link antigo redireciona para o atual e nenhuma outra loja pode tomar endereço atual ou apelido alheio. Antes da migração, a tentativa de troca voltava com aviso claro de indisponibilidade, sem sucesso falso. A identidade dos passes da Google Wallet é estável (`wallet_slug`) e não muda com o endereço público.
- Confirmação de e-mail com reenvio na tela de cadastro e na entrada quando o e-mail ainda não foi confirmado, com espera entre tentativas. Erros de autenticação são traduzidos para português (limite de tentativas, senha fraca ou longa, conta já existente, rede, sessão expirada). Conta desativada ou papel desconhecido é recusada com mensagem própria e sessão encerrada; papel desconhecido nunca vira dono.
- A configuração inicial mostra o e-mail conectado e permite sair da conta. Tokens e erros dos links de confirmação/recuperação são removidos da barra de endereço após a leitura da sessão, e mudanças de sessão em outra aba (saída ou troca de conta) refletem no painel.
- Visitante não lê `barbershops` nem `barbers` direto: políticas e concessões de leitura do visitante foram revogadas na migração 067, aplicada somente depois do código que lê barbeiros pela rota `GET /api/public-booking/barbers?slug=...`. Barbearia, catálogo, barbeiros, horários e criação pública passam pelas rotas do servidor, sempre resolvidos pelo endereço do link de uma barbearia só.
- Falha de carga do catálogo público é estado de erro com tentar de novo, diferente de barbearia sem configuração; carregando também é estado próprio. Barbearia pausada comercialmente recusa a reserva com código próprio e a tela direciona ao WhatsApp sem revelar motivo, plano ou assinatura. Verificação anti-robô não configurada (chave do navegador ou do servidor) pausa com mensagem clara e direção ao WhatsApp.
- Criação pública idempotente por chave da intenção de reserva: repetir o mesmo envio devolve a mesma reserva sem duplicar; mesma chave com dados diferentes é recusada. Antes da migração, a rota cria pela assinatura antiga e o agendamento não quebra.
- Link público com endereço inválido (curto, longo ou escape quebrado) mostra estado de link inválido; endereço escapado válido é decodificado. Textos de cadastro e público sem jargão interno nem inglês visível além de nomes próprios.
- Fora desta correção, registrado como pendência própria: página `/termos` e caixa `suporte@jobecomissoes.com.br` recebendo mensagens.

## Avaliações do Google (migração 068)

- Na Gestão, em Presença pública, bloco "Avaliações do Google": link oficial da ficha, exibição opt-in e prévia do botão. Ligado com link válido, a primeira página do agendamento mostra "Ver avaliações no Google" e a confirmação mostra "Avaliar no Google"; desligado ou sem link, nada aparece.
- Só domínios oficiais do Google são aceitos na tela e no banco. Nenhuma nota é inventada ou armazenada e não há chamada de API paga: o cliente lê e avalia no próprio Google.

## Fidelidade por selos (migração 069 aplicada em produção)

- Página pública do cartão do cliente em `/selos/<token>`, igual em Android e iPhone, sem aplicativo e sem cadastro: marca da barbearia, selos do ciclo, quanto falta para o corte grátis, histórico resumido, agendamento e WhatsApp da barbearia. A prévia de compartilhamento do link (WhatsApp e redes sociais) também veste a barbearia — nome, capa ou logo e cor dela; sem capa nem logo, nome e cor sem imagem, ícone ou manifesto da plataforma; token inválido ou expirado mostra prévia neutra ("Cartão de selos"), sem marca do sistema e sem dado de cliente — e o token do cliente não entra nas meta tags nem sai do domínio: só o resumo dele consulta o banco. O mesmo vale para o link de agendamento: endereço inexistente mostra prévia neutra de agendamento, nunca a institucional.
- O token do link é aleatório longo e no banco fica só o resumo SHA-256 dele. A leitura pública passa pelo servidor, devolve só o cartão daquele token e não enumera clientes nem barbearias. Token inválido, programa desligado e cartão inexistente têm a mesma resposta de não encontrado.
- Programa por barbearia nasce desligado, com regra configurável de selos para o grátis e selo extra por indicação. Saldo é derivado do livro de eventos; lançamento repetido com a mesma chave não duplica e resgate exige saldo no servidor.
- A migração 069 foi aplicada em produção com backup e aprovação; o programa de cada barbearia nasce desligado até o dono ligar na Gestão. Em ambiente sem a migração, a página responde indisponível com aviso claro e nenhum selo é lançado: nenhum sucesso falso e nenhuma barbearia existente muda de comportamento.
- Painel de fidelidade na Gestão, em Fidelidade: dono liga o programa e configura selos para o grátis e selo extra por indicação; dono e barbeiro criam o cartão pelo nome e telefone, geram o link do cliente, lançam selo do atendimento ou de indicação e resgatam o corte grátis com saldo conferido no servidor. Gerar link novo invalida o anterior. Cada card em "Clientes com selos" tem botão permanente "Compartilhar link": como o banco guarda só o resumo do token e o link anterior não é recuperável, compartilhar pede confirmação e gera um link novo para o mesmo cartão, pela folha nativa do aparelho ou copiando o link com confirmação visível. Cliente sem QR não perde selo, porque o lançamento é pelo nome/telefone dentro do Job.
- Lista de retorno manual: clientes com selos parados há 21 dias ou mais aparecem com texto pronto para o WhatsApp da barbearia conferir e enviar. Nenhum aviso sai sozinho e nenhuma notificação automática é prometida.
- Coerência visual da fidelidade: página pública e painel seguem a identidade editorial clara e plana, hierarquia por tamanho e peso do texto e espaçamento em grade de 8 pontos, sem sombra, brilho, gradiente ou fundo quente para profundidade. Teste de contrato impede o retorno desses padrões nas telas de selos.
