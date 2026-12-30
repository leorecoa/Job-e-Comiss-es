# Changelog

Todas as mudancas relevantes deste projeto serao documentadas aqui.

O formato segue uma versao simples inspirada em Keep a Changelog, com versoes baseadas em tags do GitHub.

## [Não publicado]

### Added

- Página pública apresenta as funções de retorno do cliente: nova seção "Cliente que volta" na landing com selos de fidelidade (cartão com a cara da barbearia, salvo na Google Wallet no Android com saldo atualizado a cada lançamento e link próprio no iPhone), avaliações do Google na página de agendamento (nota do perfil oficial, sem avaliação inventada) e confirmação por e-mail com logo, nome e cor da barbearia, com telas de demonstração e dados fictícios declarados. O plano Essencial passa a listar selos e avaliações, e a demonstração de agendamento deixa de prometer confirmação no WhatsApp (fila manual) e passa a dizer confirmação por e-mail. Somente apresentação da vitrine, sem regra ou fluxo alterado. Testes da landing cobrem a seção e a ausência da promessa de WhatsApp.

- Atualização de saldo do cartão de selos na Google Wallet: ao lançar selo, indicação ou resgatar o corte grátis na Gestão, o servidor atualiza o passe já salvo na carteira do cliente Android (saldo, regra e cara da barbearia) pela API da Google Wallet, com a sessão da equipe e isolamento por barbearia. O selo gravado é a verdade e a carteira é o espelho: falha da carteira nunca bloqueia nem desfaz o lançamento e responde não sincronizado com código claro, sem sucesso falso. Cliente que ainda não salvou o cartão não gera atualização. Testes de unidade e contrato cobrem sincronização, isolamento, degradação sem credencial e lançamento sem dependência da carteira.

- Botão "Adicionar à Google Wallet" na página pública de selos: cliente Android salva o cartão de selos na carteira do celular tocando no botão, com estado de carregando e erro claro com tentar de novo quando a carteira está indisponível, sem quebrar a página de selos. No iPhone o botão não aparece e uma explicação curta orienta guardar o link, que continua valendo como cartão. Só o link oficial de salvar do Google é aberto. Testes de unidade e contrato cobrem Android/iPhone, alvo de toque de 44px e degradação sem sucesso falso.

- Cartão de selos na Google Wallet (servidor): rota pública gera o passe do cartão pelo mesmo token do link de selos, com nome, logo, capa e cor da barbearia dona, saldo e regra atuais, primeiro nome do cliente e QR para a página de selos, assinado com conta de serviço configurada só por variáveis de ambiente no painel. Sem a conta de serviço configurada, a rota responde indisponível claro e a página de selos continua valendo para Android e iPhone. Emissor em modo demo: cliente real só após aprovação de publicação do Google. Sem migração. Testes de unidade e contrato cobrem assinatura, cara da barbearia e degradação sem credencial.

### Changed

- Estrutura interna: catálogo do dono e painel do barbeiro divididos em seções menores abaixo do teto de 400 linhas, sem mudança de comportamento ou visual.

- Estrutura interna: janelas de cliente, configurações e agendamento divididas em seções menores abaixo do teto de 400 linhas, sem mudança de comportamento ou visual.

- Estrutura interna: agendamento público, agenda e catálogo do dono divididos em módulos menores abaixo do teto de 400 linhas, sem mudança de comportamento.

- Estrutura interna: agenda, serviços e barbearia divididos em módulos menores abaixo do teto de 400 linhas, com reexportação de compatibilidade e sem mudança de comportamento.

- Polimento visual do agendamento público no modelo das artes da marca: a capa da barbearia, no cabeçalho da primeira página e no topo da tela final, ganha véu escuro verde em degradê sutil e funcional para a logo ler sobre a foto, com moldura fina, com a logo sobreposta em fundo claro próprio e legível sobre qualquer foto. Sem capa cadastrada, faixa editorial verde-garrafa com o mesmo véu abre as duas telas em vez de vazio neutro. Cartões, painéis, resumo e rodapé do fluxo ganham moldura fina em tom sage sobre a superfície clara plana, sem tema escuro nem brilho decorativo; seleção de serviço, profissional, data e horário mantém o fundo sage, borda e selo no tom ajustado da loja. Somente apresentação: nenhuma regra, etapa ou dado do agendamento muda.

### Fixed

- Fidelidade preparada para equipe ativa e ajuste: migração 070 restringe a leitura de programa, cartões e eventos a membro ativo da barbearia, faz o servidor recusar troca silenciosa de link de cliente existente sem confirmação explícita e cria o desfazer do último lançamento com evento de ajuste, sem apagar histórico. A migração só é aplicada em produção com backup e aprovação explícita; antes dela, o código degrada com segurança. Contrato cobre leitura ativa, confirmação no servidor e ajuste.


- Botão da carteira coerente com o aparelho: depois de salvar o cartão neste aparelho, a página de selos mostra "Ver cartão na carteira" em vez de pedir para adicionar de novo, com saída para adicionar caso o salvamento não tenha concluído; aparelho sem registro mantém "Adicionar à Google Wallet". O registro local guarda só o resumo do token.

- Carteira de selos sem passe desatualizado nem rota sem limite: salvar regra ou identidade reaplica regra, logo, nome e cor em todos os passes salvos, programa desligado marca o passe como pausado e logo removida sai do cartão. Sincronização relê o saldo depois de gravar e converge quando lançamentos simultâneos chegam fora de ordem; link de salvar expira em dez minutos para o passe não nascer com saldo velho. Rotas públicas de selos ganham limite de taxa por origem e o token de acesso ao Google é reaproveitado até perto de expirar. Sem migração. Testes de unidade e contrato cobrem limite, expiração, passe pausado, remoção de logo e os dois estados do botão.


- Painel de selos sem truncamento nem duplicidade: cartões e eventos são lidos em todas as páginas, sem o limite de linhas por resposta esconder saldo com o uso acumulado. Cada intenção de lançamento mantém a mesma chave de idempotência ao repetir depois de erro, e erro ambíguo não afirma que nada gravou. Botão de desfazer o último lançamento registra ajuste no histórico sem apagar eventos; antes da migração que cria a função, responde indisponível claro. Testes de unidade cobrem paginação acima de mil eventos, erro ambíguo e degradação do desfazer.


- Fidelidade sem quebra silenciosa de link e carteira: criar cartão de telefone que já tem cartão mostra o cartão existente e só gera link novo com confirmação explícita de que o link anterior para e o cartão salvo na Google Wallet deixa de atualizar; sem confirmar, nada muda. A confirmação de compartilhar link passa a mencionar a carteira e a necessidade de salvar de novo. Falha de sincronização do saldo deixa de ser silenciosa: há nova tentativa curta, aviso claro à equipe de que o selo está gravado e a página está certa, e botão para sincronizar de novo. Sem migração. Testes de unidade e contrato cobrem confirmação, aviso e nova tentativa.


- Cartão de selos na Google Wallet com a cara da barbearia: logo discreta, nome e cor da barbearia dona passam a ir no objeto do passe genérico, onde a carteira lê a identidade do cartão — antes iam na classe, eram ignorados e o cartão salvo ficava cinza, só com o saldo. A capa não entra no cartão, sem logo cadastrada nome e cor sustentam a identidade e a marca da plataforma não aparece. Ao lançar ou resgatar selo, a sincronização reaplica saldo e identidade no passe já salvo, sem o cliente salvar de novo e sem bloquear o lançamento em caso de falha da carteira. Sem migração. Testes de unidade e contrato barram identidade fora do objeto, capa grande e marca da plataforma no cartão.

- Prévia do link da barbearia sem a cara da plataforma em nenhum caminho: o link de selos (`/selos/<token>`) e o de agendamento (`/book/:slug`) compartilhados mostram nome, capa ou logo e cor da barbearia dona; sem capa nem logo cadastrada, a prévia leva nome e cor dela, sem imagem, ícone ou manifesto da plataforma sobrando para o aplicativo de mensagens usar. Token inválido ou expirado, endereço inexistente e falha de consulta devolvem prévia neutra honesta ("Cartão de selos" ou "Agendamento online"), sem marca do sistema e sem vazar dado de cliente ou de outra barbearia, em vez do HTML institucional. Logo ou capa em endereço relativo vira endereço absoluto na prévia. Somente apresentação da prévia: nenhuma regra, dado ou fluxo muda, sem migração. Testes de unidade e contrato barram imagem/marca da plataforma em prévia de barbearia.

- E-mail de confirmação com a cara da barbearia: a confirmação do agendamento abre com logo discreta, nome e cor da barbearia do horário sobre superfície clara editorial declarada como esquema claro, em vez da marca da plataforma no topo sobre bloco que o cliente de e-mail podia escurecer. Sem logo cadastrada, a inicial e o nome na cor da barbearia sustentam a identidade; cor clara é ajustada para contraste legível e cor ou logo inválida cai para o padrão sem quebrar o envio. O remetente mostra o nome da barbearia e continua no domínio verificado do sistema, o assunto e o texto puro seguem a mesma identidade e a plataforma aparece só no rodapé discreto de quem enviou. Somente apresentação: nenhuma regra, dado ou etapa do agendamento muda, sem migração. Testes de contrato barram fundo escuro/marrom e marca da plataforma dominando a superfície do cliente.

- Seleção de barbeiro da agenda não volta ao primeiro da lista: a inicialização da seleção rodava depois da primeira pintura e podia sobrescrever a escolha feita nesse intervalo, principalmente com barbeiros homônimos. A correção usa atualização funcional e só ajusta seleção vazia ou fora da lista atual. Fluxo crítico de disponibilidade com homônimos repetido localmente sem falha.

- Monitoramento nomeia a tela que falhou: em produção a minificação trocava o nome do componente e o alerta de erro de renderização chegava com nome como "wI", sem localizar a tela. As telas preguiçosas ganham invólucro com nome de exibição estável, as telas de rota direta declaram o nome de exibição e a tag de componente ignora nomes curtos de minificação, usando o nome estável da tela. Nenhuma regra, tela ou dado muda; a pilha validada continua sem props nem dados pessoais. Testes de unidade e contrato cobrem a pilha real de produção e barram tela nova sem nome estável.

- Cartão de selos na Google Wallet: a chave da conta de serviço colada no painel é normalizada no servidor (PEM com quebras reais, com `\n` escapado, entre aspas ou arquivo JSON inteiro), em vez de a assinatura falhar com carteira indisponível quando o valor é copiado do JSON. Falha de assinatura passa a responder código próprio sem detalhe de segredo. Testes de unidade cobrem os formatos de colagem assinando de verdade.

- Barra de filtros da agenda sem sobreposição no celular: a data e o filtro de barbeiros não montam mais um sobre o outro nem espremem o ícone de calendário entre os campos. A barra quebra em linhas em vez de rolar na horizontal, o controle de data tem largura mínima real com o campo encolhível, o filtro ocupa a própria largura e as setas de dia têm alvo de toque de 44px; o mesmo controle de data do painel do barbeiro segue o padrão. Somente apresentação: nenhuma regra ou fluxo muda. Teste de contrato barra o padrão corrigido.

- Compartilhar link de selos a qualquer momento: cada card em "Clientes com selos" na Gestão ganha botão permanente "Compartilhar link", em vez de o compartilhar existir só na criação do cartão. Como o banco guarda só o resumo do token, o link anterior não é recuperável: o botão pede confirmação, gera um link novo para o mesmo cartão (o anterior para de funcionar, os selos continuam) e compartilha pela folha nativa do aparelho ou copia o link com confirmação visível. Teste de contrato barra card sem a ação.

- Prévia de compartilhamento dos selos com a cara da barbearia: o link `/selos/<token>` enviado no WhatsApp mostra nome, capa ou logo da barbearia dona do cartão, igual ao link de agendamento, em vez da prévia genérica da plataforma; sem capa nem logo, nenhuma imagem genérica entra. O token do cliente só vira resumo no servidor, não entra nas meta tags e a página pessoal não usa cache compartilhado. Na Gestão, o botão de subir a foto do barbeiro no catálogo volta a ser um botão explícito ("Subir foto"/"Alterar foto"), no mesmo padrão de Escolher logo/capa, em vez de um campo de arquivo cru que sumia na tela do celular. Testes de contrato barram os dois padrões.

- Confirmação de agendamento por e-mail sem reenvio em repetição: repetir o mesmo envio de reserva devolve a mesma reserva e não manda a confirmação de novo, pois o envio usa chave de idempotência derivada do identificador da reserva (janela de 24 horas do provedor, maior que a validade do formulário público). Sem identificador de reserva, nenhum e-mail é enviado. Falha de envio continua sem desfazer a reserva.
- Cadastro e agendamento público corrigidos (migração 067, aplicada depois da publicação do código): o endereço do link da barbearia passa a exigir de 3 a 80 caracteres no cadastro e no banco — antes o cadastro aceitava endereço curto que a página pública recusava, gerando link que não abria; barbearia antiga fora da faixa corrige o endereço nas configurações, sem apagar cadastro e sem mudar endereço válido já compartilhado. Nome, endereço e descrição ganham limites claros (120, 300 e 1000 caracteres) e a senha nova, teto de 72. Quem não confirmou o e-mail pode pedir novo envio na tela de cadastro e na entrada, com mensagem própria; erros de acesso (limite de tentativas, senha fraca, conta já existente, rede) aparecem em português, sem nome de provedor nem jargão. A configuração inicial mostra a conta conectada e permite sair; conta desativada ou com papel desconhecido não entra nem vira dona. Visitante não enumera mais barbearias nem barbeiros: a página pública lê barbearia, catálogo e barbeiros pelas rotas do servidor, sempre de uma barbearia só, resolvida pelo endereço do link. Falha ao carregar o catálogo público mostra erro com tentar de novo, diferente de barbearia sem configuração; barbearia pausada direciona o cliente ao WhatsApp sem revelar o motivo; verificação de segurança não configurada pausa com mensagem clara. Repetir o mesmo envio de reserva devolve a mesma reserva, sem duplicar. Tokens dos links de confirmação e recuperação saem da barra de endereço depois de lidos, e a sessão acompanha saída ou troca de conta em outra aba.
- Correções de auditoria sem mudança de regra: descrições de fatura do provedor de cobrança, rótulos acessíveis da página pública e rodapé do PDF passam a usar a marca "Job & Comissões"; assinar reutiliza o cliente já criado no provedor em tentativa anterior (busca pelo identificador da barbearia dentro da reserva), sem criar cliente órfão duplicado a cada repetição. Lista de barbearias da administração é paginada no servidor (20 por página, indicadores globais) com Anterior/Próxima na tela, e códigos desconhecidos de evento, resultado, ação e plano aparecem com rótulo em português em vez do código cru. Link de convite reenviado pelo suporte ganha botão de copiar e some da tela após copiar, ao ocultar ou no fim das 48 horas, sem afetar o aceite. Textos visíveis trocam jargão por linguagem da barbearia (endereço da página, dono, barbearia, agendamento, fuso horário). Política de privacidade atualizada (27 de dezembro de 2026): integração de cobrança configurada em produção com cobrança ainda desligada, e-mail de confirmação do agendamento, acesso auditado da equipe de suporte e fila de mensagens assistidas. Arquivos acima do teto de 400 linhas foram divididos em módulos menores com reexportação de compatibilidade, sem mudança de comportamento.

- Agenda, clientes e catálogo corrigidos (migração 066): concluir ou marcar falta em agendamento futuro é bloqueado na tela e no banco, sem liberar o horário nem lançar financeiro antes da hora; editar mantendo o horário corrige barbeiro/serviço em agendamento passado ou cancelado sem forçar remarcação, cancelar com barbeiro/serviço inativo continua possível e agendamento cancelado pode ser reativado quando o horário continua livre e válido. Desativar ou excluir barbeiro/serviço com agendamentos futuros avisa quantos são e pede cancelar ou remarcar antes, sem erro genérico. Busca de clientes cobre todos os registros (não só o dia financeiro), com paginação de exibição, etiqueta de primeira visita, chave por telefone normalizado e busca por dígitos; carregando e erro não aparecem mais como lista vazia. Catálogo valida preço em formato brasileiro (vírgula), duração inteira de 5 a 480 minutos, nome duplicado com mensagem clara e comissão vazia preservada como ausência de taxa; formulário não limpa em falha, rascunho digitado sobrevive à recarga da lista e exclusão pede confirmação. Telefone do agendamento manual é obrigatório marcado, com erro no campo (DDD e celular com 9); link de WhatsApp usa o fuso operacional da barbearia. Agendamento público ganha antecedência mínima de 30 minutos e horizonte máximo de 60 dias na oferta e na criação, horários ocupados expõem só profissional e intervalo dos próximos 60 dias, horário expirado volta para a etapa de data e hora, dia fechado aparece rotulado também no modo remoto e a tela de sucesso informa se a confirmação por e-mail foi enviada ou falhou. Snapshots de edição de agendamento são derivados no servidor e a taxa de comissão dos serviços só é lida pelo dono. Encaixe fora da jornada ou sobreposto continua fora da regra atual da agenda: agendamento manual segue a disponibilidade configurada, sem regra nova inventada nesta correção.
- Catálogo operacional da Gestão volta a mostrar barbeiros e serviços cadastrados e a aceitar cadastro de serviço: a leitura de serviços passa pela função interna da sessão (a taxa de comissão só volta para o dono) e o retorno de cadastro/edição de serviço não pede mais a coluna de comissão direto na tabela, leitura que o banco recusa e que derrubava a carga inteira do catálogo — barbeiro e serviços existentes sumiam da Gestão enquanto o agendamento público continuava mostrando. As duas listas agora carregam de forma independente: a falha de uma não esconde a outra nem vira lista vazia, o erro nomeia a lista que falhou e avisa que nada foi apagado. Assinatura pausada e desativação com agendamentos futuros passam a ter mensagem clara no catálogo, sem erro genérico. Nenhum dado foi apagado ou migrado nesta correção.
- Fechamento mensal como retrato de verdade (migração 065): mês fechado exibe, exporta e entra no histórico pelos valores gravados no fechamento, mesmo que atendimentos, vales ou pagamentos mudem depois. Fechar e reabrir passam pelo servidor, que grava quem fechou/reabriu e quando, recusa mês futuro, mês vazio e retrato desatualizado, e trata reabertura sem fechamento como erro; exclusão direta do fechamento deixou de existir e erro remoto nunca vira sucesso salvo só no aparelho. Concluir atendimento em mês fechado exige reabrir antes, e vale, pagamento, fechamento e conclusão do mesmo mês não correm mais em paralelo. Sem fuso horário financeiro configurado, tela e banco usam America/Sao_Paulo; relatórios em carregamento ou erro bloqueiam fechar e exportar em vez de mostrar zero, pagamento sem linha de comissão entra nos totais e nos arquivos, e os CSV/PDF do período avisam quando vales não estão ativados. Gráficos de faturamento e mix de serviços seguem a identidade: barras verde-garrafa no dia de pico e verde clarinho sage nos demais, sem cor fora da paleta.

- Agendamento público com a cara da barbearia do início ao fim: a primeira página abre com a capa como cabeçalho e a logo sobreposta, e a tela final "Horário reservado com sucesso" repete capa, logo e nome da loja no topo, com a plataforma citada só em rodapé discreto; sem capa ou logo, inicial e nome da loja na cor ajustada sustentam a identidade. A cor da barbearia passa a pintar destaques, seleções e botões primários em tom ajustado para contraste AA sobre a superfície clara e sobre o sage, preservando o matiz (cor quase branca cai para o verde-garrafa) — antes, cor clara como âmbar pintava texto cru e apagava data e preço do resumo confirmado. Serviço, profissional, data e horário selecionados usam o mesmo padrão legível: fundo sage, borda no tom ajustado e selo de check. Preço inexistente omite a linha no resumo confirmado. Sem migração e sem upload novo: reaproveita logo, capa e cor já configurados na personalização.
- Leitura completa das listas da barbearia em lotes de 1000 com ordenação estável: agenda interna, registros financeiros, vales, pagamentos de comissão, marcações de mensagem, fechamentos mensais, profissionais, serviços, convites, vínculos, horários futuros ocupados e catálogo público não são mais truncados no limite de 1000 linhas por resposta da API do banco. Antes, uma barbearia com mais de 1000 agendamentos perdia os horários futuros da agenda e os totais derivados da lista completa ficavam menores sem aviso. Erro em qualquer lote interrompe a leitura; lista parcial nunca é apresentada como completa.

### Added

- Coerência visual das telas de fidelidade: espaçamento em grade de 8 pontos e hierarquia clara na página pública e no painel de selos, mantendo a identidade editorial clara e plana, sem sombra, brilho ou gradiente. Teste de contrato protege o padrão.

- Painel de fidelidade por selos na Gestão e no painel do barbeiro: dono configura a regra, dono e barbeiro criam cartão pelo nome e telefone, geram link do cliente, lançam selo do atendimento ou de indicação e resgatam o corte grátis. Lista de retorno com texto pronto para aviso manual por WhatsApp, sem envio automático. Antes da migração 069 ser aplicada com backup e aprovação, o painel mostra indisponível e nenhum selo é gravado.

- Página pública do cartão de selos do cliente em `/selos/<token>`, igual em Android e iPhone, sem aplicativo: marca da barbearia, selos do ciclo, quanto falta para o corte grátis e histórico resumido. O banco guarda só o resumo do token do link, a leitura pública não enumera clientes nem barbearias e o programa nasce desligado por barbearia. A migração 069 acompanha o código e só é aplicada em produção com backup e aprovação; antes dela, a página responde indisponível sem sucesso falso.

- Avaliações do Google na página pública da barbearia (migração 068): na Gestão, em Presença pública, bloco próprio para colar o link oficial das avaliações, ligar ou desligar a exibição e ver a prévia do botão. Ligado com link válido, a primeira página do agendamento mostra "Ver avaliações no Google" e a tela de confirmação mostra "Avaliar no Google"; desligado ou sem link, nada aparece para o cliente. Só domínios oficiais do Google são aceitos na tela e no banco, nenhuma nota é inventada ou armazenada e não há custo de API: o cliente lê e avalia no próprio Google.

- Aviso de comunicação no agendamento público: já na primeira página do agendamento e junto ao campo opcional de e-mail, texto claro de que o cliente recebe a confirmação do horário e pode receber avisos de retorno e fidelidade da barbearia, repetido no rodapé do e-mail de confirmação.
- Confirmação de agendamento por e-mail: campo opcional de e-mail na etapa de confirmação do agendamento público; com e-mail válido, o cliente recebe a confirmação imediata (barbearia, serviço, profissional, data/hora, endereço e WhatsApp da barbearia) pelo provedor transacional já configurado. Falha de envio nunca desfaz nem bloqueia a reserva, e o e-mail não é salvo no banco. Lembrete antes do horário fica como próximo passo, pois ainda não há fila de envio programado.

## [v1.0.0] - 2026-12-20

Marco do piloto comercial controlado, com o produto publicado no domínio próprio.

### Added

- Painel administrativo passa a separar MRR contratado de receita das assinaturas: recebido líquido, confirmado, pendente e vencido, taxas e estornos vêm do livro de cobranças, com aviso claro enquanto a migração do livro não é aplicada. Lucro efetivo continua sem cálculo enquanto as despesas da plataforma não forem registradas.

- Livro de cobranças da assinatura (migração 054 revisável, ainda não aplicada em produção): cada cobrança do Asaas é registrada com valor bruto, líquido e taxa somente quando o provedor informa, status, vencimento, pagamento e estorno, vinculada à barbearia pela assinatura gravada. A gravação é idempotente por cobrança e evento, tolera eventos fora de ordem sem regredir o estado e é reconciliada com o histórico lido da API do provedor. Escrita somente do servidor e leitura direta do cliente negada. Antes da aplicação da migração, o webhook e o histórico seguem funcionando sem gravar no livro.

- Domínio próprio `www.jobecomissoes.com.br` em produção, com redirecionamento do domínio raiz.
- E-mail transacional de cadastro e convite pelo domínio próprio (Resend com SMTP configurado no provedor de autenticação), validado com cadastro real de teste.
- Vales (adiantamentos) persistidos no banco (migração 051 aplicada em produção), com desconto no saldo do profissional, estorno auditado e isolamento por barbearia.
- Painel de administração da plataforma (`/admin`) e módulo de suporte (`/suporte`).
- Cobrança por assinatura via Asaas validada de ponta a ponta em ambiente sandbox (assinatura, pagamento, reconhecimento automático por webhook e cancelamento). A cobrança real em produção ainda não está ativada.

### Changed

- Fundo geral da página claro e neutro (`#f7f7f5`, superfícies brancas e hairlines neutras) em todas as telas, abertura, e-mail de convite e prévia de compartilhamento, sem leitura bege/marrom; testes de contrato barram o retorno ao papel quente. Apresentação apenas.
- Proteção contra regressão visual: testes de contrato barram fundo bege em cartão, aviso, estado, selo e tabela, barra de rolagem visível em faixa horizontal de cartões, cores antigas e rótulos abaixo da escala legível; painéis internos restantes passam do fundo quente da página para a superfície clara.
- Faixa de datas do agendamento público sem barra de rolagem visível, com encaixe por cartão e respiro no fim para o último dia aparecer inteiro ao rolar e cartão mais largo para os rótulos Hoje, Amanhã e Fechado caberem sem estourar, no computador e no celular.
- Demonstração do hero em etapas dentro do celular: serviço, profissional, data e hora e confirmação, com botão de avançar em cada etapa e confirmação somente na última, cada etapa cabendo inteira na moldura sem rolagem interna, no desktop e no celular; nota do piloto do hero com tipografia de texto legível, sem fonte de números em peso não carregado.
- Ajustes visuais do hero a partir da conferência em produção: botão de confirmação inteiro dentro da moldura do celular, painel sem barra de rolagem horizontal com a coluna de valor fora da área do aparelho, nota do piloto legível e composição em coluna única abaixo de 1280px para nenhum dado ficar coberto.
- Interação do hero da página pública sem portão: a demonstração fictícia do agendamento público renderiza na carga em todos os tamanhos, com toda a informação na primeira tela do celular (serviço, dia, horário e confirmação clicáveis de uma vez, sem rolagem dentro da moldura); o botão secundário passa a "Ver planos" e as abas do painel trocam com crossfade de opacidade, sem avanço automático.
- Composição do hero da página pública em grade real de duas colunas no desktop, painel com abas acima e celular de demonstração sobrepondo no máximo 80px da borda do painel sem cobrir dados, um único selo de demonstração dentro da demo, ação de recarregar na barra do celular e rolagem interna contida; no celular, coluna única com o aparelho centralizado. A rota da página pública não exibe a animação de abertura do aplicativo, mantida nas rotas do aplicativo e na abertura pelo Android.
- Hero da página pública interativo: celular com a demonstração fictícia do agendamento público clicável (serviço, profissional, data e hora e confirmação, dados fictícios declarados e nenhuma reserva gravada) sobre painel do dono com abas de painel, agenda e comissões, sem avanço automático e com navegação por teclado; no celular o painel some e a demonstração monta após o toque. Nota do hero e da página de demonstração alinhadas à oferta única de piloto gratuito.
- Arquivo principal da aplicação reduzido a composição (399 linhas), com teto de 400 linhas por arquivo registrado na documentação de contribuição e verificação de tamanhos disponível no projeto.
- Interface e documentação alinhadas ao estado real do produto, incluindo fechamento mensal apresentado como conferência aguardando pagamento e indicador administrativo rotulado como MRR contratado.

## [Não lançado]

### Changed

- Organização do repositório sem mudança de comportamento: pontos de montagem por rota saem da raiz para `src/app/`, regras puras de agendamento e edição de cliente vão para `utils/` e a raiz fica com entrada, composição, tipos e configuração. README volta a ser vitrine enxuta para dono de barbearia e recrutador; o detalhe de comportamento (presença pública, cobrança, convite, aplicativo e segurança) passa para `docs/detalhes-do-produto.md`.

### Fixed

- Convite de equipe com prévia, retomada e erro com saída (migração 064): quem recebe o link vê nome da barbearia, profissional e validade antes de entrar ou aceitar, por função estreita que só responde a quem apresenta o token de 256 bits e somente com convite pendente; token inválido, expirado, revogado ou aceito devolve o mesmo vazio, sem enumeração e sem vazar e-mail, token ou dado de outro tenant. Sair, trocar de aplicativo ou recarregar não mata mais o fluxo: o token sai da URL e fica em memória com cópia na sessão da aba, expirando com o convite e sumindo ao aceitar, sair do convite ou confirmar que não vale mais, nunca em armazenamento persistente. Confirmar o e-mail e voltar à mesma aba conclui o aceite sem reabrir o link. Erro de entrada, cadastro ou aceite orienta conferir o e-mail destinatário, tentar de novo ou pedir um novo convite, sem enumerar contas. Antes da migração, a tela segue sem prévia e o aceite funciona como antes.

- Presença pública sem perder edição: recarregar os dados da barbearia mantém o que o dono digitou e ainda não salvou, atualiza só os campos intactos e avisa na tela; trocar de barbearia continua resetando o formulário para edição de uma não vazar para outra. Os controles de edição são fail-closed na interface: enquanto o papel não é conhecido aparece só o carregamento de permissões, e barbeiro não vê a tela. Instagram com formato guiado: aceita @usuario, usuario ou o link instagram.com/usuario, grava a URL normalizada e mostra erro claro quando inválido; valor antigo em qualquer formato aceito vira link válido na página pública, e formato inválido não mostra botão quebrado. Logo, capa, estado Publicada/Falta salvar e Salvar aparência junto às imagens seguem como estavam.

- Página pública mais segura sem mudar o fluxo do cliente: nome ou descrição da barbearia com cifrão (por exemplo, `$&`) aparece literal na prévia de compartilhamento do link, sem quebrar as meta tags. Horários e catálogo públicos validam a forma da resposta do banco antes de devolver, com projeção fixa de campos; resposta fora da forma esperada responde indisponível sem cache, nunca catálogo vazio ou horário errado cacheado. A verificação anti-robô passou a ser fail-closed também na configuração: sem a chave secreta no servidor, o agendamento público pausa com mensagem clara de indisponibilidade temporária, em vez de aceitar envio sem verificação. A credencial de servidor do proxy público segue restrita ao servidor, com a justificativa registrada na documentação de hardening.

- Fila de mensagens com isolamento estrito e carregamento seguro: agendamento sem barbearia é ignorado e nunca tratado como da barbearia atual, e sem barbearia atual a fila fica vazia. A tela de mensagens só mostra a fila depois de carregar o que já foi enviado e quem pediu para não receber, com estado de carregamento e de erro com nova tentativa, para não repetir envio nem chamar quem pediu para não receber. Marcar "não quer receber" ganhou desfazer, modelo de mensagem vazio restaura o texto padrão ao sair do campo, ao carregar e ao salvar, com botão para restaurar o padrão, e o aviso técnico antigo sobre atualização do banco saiu da tela do dono. O envio continua manual pelo dono, sem mensagem automática.

- WhatsApp público com código do Brasil: telefone e WhatsApp da presença pública são exibidos com máscara, validados ao salvar e gravados só com dígitos incluindo o código 55, como o cadastro da barbearia já fazia. O botão de contato da página pública, a tela de sucesso do agendamento e o link de confirmação do cliente corrigem na leitura número antigo salvo sem o código, tratam número nacional de 10 ou 11 dígitos e não duplicam o código em número já internacional. Número legado inválido não trava salvamento de outra tela e é pedido para correção na presença pública.

- Reconciliação de cobrança visível e exclusão de conta sem cobrança órfã (migração 063): pagamento sem valor não ativa mais e valor divergente, falha no livro de cobranças, falha ao atualizar a recorrência após o upgrade proporcional, estorno e chargeback geram pendência registrada no banco, com contagem no resumo do Super Admin, em vez de só log. Se atualizar a recorrência falhar depois de liberar o plano maior, o webhook responde 503 para o provedor reenviar e repetir a atualização. Estorno e chargeback voltam a assinatura a inadimplente com tolerância de 3 dias. A exclusão de conta cancela a recorrência e a cobrança avulsa pendente no provedor antes de apagar qualquer dado, bloqueia qualquer recorrência viva sem cancelamento confirmado, libera quem já cancelou com agendamento e tem freio de 5 senhas incorretas em 15 minutos na conferência de senha. Antes da migração, a exclusão responde indisponível sem apagar nada nem tocar no provedor. Habilitar os eventos de estorno e chargeback no painel do provedor é configuração da conta; o código já trata quando eles chegam.

- Acesso da equipe mostra convites pendentes e expirados com revogar e reemitir, profissionais com conta vinculada e desvínculo com confirmação, em componentes próprios abaixo do teto de 400 linhas e na identidade visual atual.
- Gestão completa do convite de equipe (migração 062): o dono lista convites pendentes e expirados com revogar e reemitir pela lista, desvincula o barbeiro com registro de auditoria sem apagar agendamentos nem histórico financeiro, e a emissão passa a ter limite por barbearia e aviso quando o e-mail já pertence a conta de dono ou a barbeiro vinculado. O envio e o reenvio de e-mail têm limite por convite e por barbearia reservado no banco antes do provedor, o aceite informa especificamente quando a conta autenticada não é a destinatária do convite, e emitir ou aceitar convite recusa enquanto a assinatura estiver pausada, mantendo revogar, desvincular e listar. Textos do convite corrigidos e marca do e-mail como Job & Comissões. Antes da migração, lista, desvinculo e envio por e-mail respondem indisponível sem sucesso falso, e o link manual segue valendo.

- Reserva atômica também ao desfazer o cancelamento e ao gerar a diferença proporcional do upgrade (migração 061): os dois fluxos que criam cobrança no provedor reservam a barbearia no banco antes da chamada, como assinar já fazia, e a tentativa simultânea é recusada sem criar uma segunda recorrência ou uma segunda cobrança avulsa. Ligar a cobrança da diferença não sobrescreve uma cobrança já ligada. Antes da migração, essas operações respondem indisponível sem tocar no provedor.

- Privilégios padrão restritos para objetos novos do banco (migração 060): tabela, sequência ou função nova criada pela role das migrações no schema `public` nasce sem concessão para `anon`, `authenticated` e `PUBLIC`, em vez de nascer ampla e depender de revogação lembrada em cada migração. Migração futura concede explicitamente só o necessário; objetos existentes e a concessão do servidor (`service_role`) não mudam. Os padrões da role `supabase_admin` não podem ser alterados por esta migração, então objeto criado manualmente por outra role continua exigindo revogação explícita.

- Troca de plano proporcional e cancelamento no fim do período (migração 059): upgrade Essencial para Equipe em ciclo pago agenda no banco, cobra em cobrança avulsa a diferença proporcional ao tempo restante do ciclo e só libera o plano maior e o teto dele após a confirmação do pagamento no webhook, com a renovação seguinte já no valor novo. Downgrade Equipe para Essencial fica agendado para a renovação, sem crédito pelo tempo restante e sem perder o teto atual no ciclo pago, exigindo equipe dentro do teto do plano menor. Cancelar em teste ou com período pago mantém o acesso até o fim do teste/período e só depois entram tolerância de 3 dias e bloqueio suave; o evento de exclusão da recorrência no provedor não antecipa esse fim, e desfazer o cancelamento recria a recorrência com a próxima cobrança na data prevista. Parceira fundadora segue fora de compra, troca e cancelamento por este caminho. Antes da migração, trocar ou cancelar responde indisponível sem tocar no provedor.

- Bloqueio suave fecha a escrita operacional no banco (migração 058): com a assinatura cancelada, bloqueada ou com o teste vencido além da tolerância de 3 dias, editar/reagendar/reativar agendamento, concluir atendimento, lançar ou estornar vales e pagamentos de comissão, fechar ou reabrir o mês e alterar barbeiros, serviços e horários recusam com `BILLING_WRITE_PAUSED` e mensagem específica na tela, sem gravar nada. A leitura continua liberada, cancelar agendamento sem outra alteração continua permitido, e parceira fundadora, teste válido e tolerância escrevem normalmente. O fechamento mensal recusado não vira mais sucesso gravado só no aparelho.

- Assinar reserva a barbearia de forma atômica no banco antes de chamar o provedor (migração 057): clique duplo ou repetição simultânea é recusado sem criar uma segunda assinatura cobrando, a reserva expira em 15 minutos e é liberada em falha. Barbearia sem assinatura registrada deixa de ter acesso livre e de ficar sem teto de barbeiros (vale o teto do Essencial; parceira fundadora segue sem cobrança e sem limite, e a gravação da assinatura também recusa convertê-la). O webhook passa a ler o preço do plano da assinatura por função do banco, conferindo o valor pago contra o preço cheio do plano em vez do piso do menor plano.

- Senha nova exige no mínimo 8 caracteres no cadastro e na troca, no cliente e na configuração de autenticação do repositório; quem já tem senha menor continua entrando normalmente. Novo runbook de rollback e revogação documenta voltar deploy, trocar variáveis e revogar chaves do Asaas, do webhook, do Supabase, do Stripe fora do lugar e do Turnstile, sem registrar valor de segredo.

- Webhook de cobrança confere o valor antes de ativar: pagamento confirmado abaixo do preço do plano da assinatura não ativa nem renova, é registrado no livro de cobranças e gera alerta para reconciliação manual. Multa e juros de atraso sobre o preço ativam normalmente; payload sem valor mantém o comportamento anterior com alerta.

- Teste gratuito vale somente no plano Essencial: assinar ou trocar para o Equipe durante o teste é recusado no servidor com mensagem clara, fechando o caminho de usar o plano maior grátis até o fim da janela. Teste já vencido continua assinando qualquer plano com cobrança imediata.

- Build do cliente não carrega mais todas as variáveis do servidor nem embute chave de API no pacote do navegador: a configuração do Vite lê somente variáveis públicas com prefixo `VITE_` e o teste de contrato barra o retorno do padrão antigo.

- Monitoramento de erros descarta o ruído de mutação de DOM causado por tradução automática e extensões do navegador (NotFoundError de removeChild/insertBefore), mantendo qualquer outro NotFoundError reportado; a tag de componente do alerta passa a nomear o primeiro componente significativo da pilha, em vez de invólucros genéricos como Lazy ou div.

- Estado comercial explícito para toda barbearia (migração 056): barbearia nova nasce em teste de 14 dias no plano Essencial, com limite de barbeiros desde o cadastro, tolerância de 3 dias ao fim do teste e bloqueio suave depois; as barbearias do piloto são registradas como parceiras fundadoras sem cobrança nem limite, em vez de uso gratuito por ausência de assinatura. Assinar durante o teste converte a mesma janela, sem segundo teste, e fundadora não assina, troca de plano nem cancela pelo fluxo do dono.
- Botão Sair com ícone limpo da mesma família dos ícones de navegação e formato padrão do sistema (raio, respiro e alvo mínimo) na barra lateral, no cabeçalho, na gaveta do celular, no painel do barbeiro e na tela de vínculo pendente, sem o ícone antigo de seta saindo de colchete. Apresentação apenas.
- Rótulos de papel em português em todas as superfícies (Dono, Barbeiro, Administrador, sem alterar valores internos), botão Sair com contorno verde-garrafa sobre superfície clara e confirmação de saída acolhedora ("Quer sair por agora? Seus dados ficam salvos e você volta quando quiser.", com "Continuar aqui" para ficar), no painel do dono, no painel do barbeiro e no celular. Apresentação e texto apenas.
- Coerência visual nos componentes: respiro nos painéis de plano, estado comercial, fusos, identidade do onboarding e convite de equipe; cartões de indicador alinhados ao padrão do Hoje; gráficos na paleta editorial; selos e rótulos no tamanho mínimo da escala; nome da marca com "&" nas telas de acesso. Apresentação apenas.
- Coerência visual: avisos, estados, selos, cards de prontidão, "Como funciona", cabeçalhos de tabela e seções da página de parceiro deixam o fundo bege apagado e passam à superfície clara da identidade editorial, com tinta leve por tom em sucesso/erro e sage no selecionado; item ativo do menu da Gestão ganha marca sage, tabela perde a barra final em tinta cheia e a trilha da barra de rolagem acompanha o papel quente. Apresentação apenas, sem regra ou fluxo alterado.
- Monitoramento de erros em produção passa a classificar erros de objeto simples do provedor de dados com código técnico e categoria (permissão, tempo limite do banco, rede, sessão expirada), sem enviar mensagem original nem dado pessoal. Sessão expirada durante a carga do painel é tratada como ciclo de vida esperado da autenticação, com mensagem de novo acesso na interface, e deixa de gerar alerta; token inválido sem expiração e falhas de servidor continuam reportados.

### Added

- Documentação comercial e operacional final: auditoria das correções de cobrança e segurança com resultado teste a teste e riscos restantes (`docs/auditoria-comercial-final.md`), plano de homologação da cobrança real com pagamento de baixo valor (`docs/plano-homologacao-comercial.md`) e checklist de operação contínua de produção (`docs/checklist-operacao-producao.md`), indexados na documentação com o estado de migrações 001–061 aplicadas.

- Página pública na raiz do site para visitante sem sessão, com apresentação do produto, prévia do agendamento público, painel do dono, planos Essencial e Equipe e entrada para cadastro em `/cadastro` ou acesso da equipe em `/entrar`. Sessão existente continua no painel, a URL inicial do aplicativo Android continua no acesso da equipe e o agendamento público permanece inalterado.

### Changed

- Presença pública com um botão por imagem (Escolher logo / Escolher capa; só o botão abre o seletor), estado visível por imagem (Publicada / Falta salvar), erro e sucesso junto de cada quadro, campos de URL manual recolhidos como alternativa e botão Salvar aparência junto aos quadros de imagem. Imagem substituída ganha endereço novo a cada envio, aparecendo na hora na prévia e na página pública sem esperar o cache. Respiro interno único em todas as seções da Gestão (presença pública, plano, estado comercial, horários, prontidão, equipe, catálogo e conta), no celular e no desktop.
- Tela de presença pública reorganizada em quadros editoriais separados (logo e capa, dados da página, dias e horários e salvar), com respiro lateral maior, grade que não estoura a largura e cards de upload de logo/capa na identidade de papel quente e verde garrafa, cada imagem no seu quadro.
- Logo da barbearia legível no cabeçalho público e na prévia de identidade: logo larga preserva a proporção original no envio (sem completar para quadrado com fundo transparente, que a transformava em faixa fina) e é exibida maior, com altura de 64px no celular e 80px em telas maiores e largura máxima própria, sempre inteira e sem corte; logo quadrada acompanha o mesmo tamanho. Prévia do onboarding e das configurações segue o mesmo comportamento.
- Logo e capa com tamanho e proporção guiados no onboarding e nas configurações de marca: logo quadrada (ideal 512 × 512 px, mínimo 256 × 256) sempre exibida inteira, sem corte, completada com fundo quando fora do quadrado; capa em 8:3 (ideal 1600 × 600 px, mínimo 1200 × 450) com zona segura indicada na prévia e recorte central guiado antes do envio quando fora da proporção. Validação de dimensão mínima e peso com aviso claro do tamanho ideal em pixels nas duas telas.
- Cor da barbearia aplicada de verdade na página pública de agendamento: primária e secundária tingem cabeçalho, barra de progresso, seleções, horários, destaques e telas de sucesso/link indisponível, com texto sobre a cor primária calculado por luminância para manter contraste em qualquer cor escolhida (antes o botão principal tinha texto preto fixo, ilegível sobre cores escuras). Sem cor configurada, a página mantém os tokens editoriais da plataforma.
- Onboarding pede a identidade da página pública logo depois de criar a barbearia: passo opcional de logo, capa e cores com a mesma prévia ao vivo das configurações, sem travar quem pular; a tela de sucesso passa a mostrar QR code do link para imprimir, além de copiar, WhatsApp e compartilhamento nativo. Prévia e campos de identidade extraídos para componente compartilhado entre painel e onboarding.
- Prévia de compartilhamento da página pública de cada barbearia gerada no servidor por slug: quem recebe o link `/book/:slug` no WhatsApp ou em redes sociais vê título, descrição e imagem (capa, logo ou imagem padrão) da própria barbearia, com canonical e cor de tema dela; página institucional e rotas do sistema mantêm a prévia da plataforma, e slug inexistente continua caindo no estado de link expirado. Documentação de personalização atualizada para o estado real (upload de logo/capa existente, cores da identidade editorial, sem roteiro de SQL manual).
- Página pública refinada sem mudar hero, painel do dono nem rodapé: seção de operação com três cartões compactos e recortes pequenos de agenda, comissões e horários; oferta única de piloto de lançamento gratuito, com preços Essencial e Equipe apresentados como valores depois do piloto, cartão para equipes com 6+ barbeiros com contato por e-mail e nota de preço de lançamento; perguntas frequentes abaixo dos planos; cartão de compartilhamento redesenhado com a manchete da página e painel de demonstração.
- Identidade visual editorial de recibo em todo o aplicativo: papel quente, tinta preta, verde garrafa apenas em ação primária e estado selecionado, sage em linhas selecionadas, bordas hairline, raio de 6px, sem sombra, brilho ou gradiente; títulos em Archivo, corpo em IBM Plex Sans e números em IBM Plex Mono tabular. Splash, favicon, ícones do aplicativo instalável, cartão de compartilhamento e manifesto acompanham a nova identidade, mantendo regras, rotas, dados e fluxos.
- Coerência da identidade nas superfícies restantes: agenda com post-it suave por profissional, agendamento público com cores padrão verde garrafa e sage, gráficos, catálogo, mensagens, vales, páginas públicas, e-mail de convite, relatório em PDF e tela de nova tentativa no mesmo sistema de papel quente.

### Removed

- Entrada "Sou cliente → agendar" removida da tela de acesso: o cliente agenda pela página pública da barbearia, e a tela de login fica restrita à equipe.

### Fixed

- Fechamento mensal acessível em qualquer período: mês sem comissões não desabilita mais o botão "Fechar mês" (fecha com retrato zerado, sem registrar pagamento), meses anteriores em aberto ganham ação "Abrir para fechar" no histórico de fechamentos e trocar de período cancela confirmação pendente. Fechar continua sendo conferência; pagamento efetivo segue separado.
- Botão "Ver o agendamento público" da página pública abre uma demonstração fictícia do agendamento em `/book` (serviço, profissional, data e hora e confirmação com dados fictícios declarados, sem gravar reserva), em vez da tela de link expirado; o link real de cada barbearia segue em `/book/:slug`. A setinha "Voltar" do cadastro aberto pela página pública retorna para a página inicial, não para o login. Letras marrons fora da identidade editorial removidas das comissões e superfícies vizinhas: o tom de aviso (pendente, parcialmente pago, estornado) passa ao cinza-esverdeado do sistema de papel quente.
- Rolagem do agendamento público no celular: a faixa de dias não estoura mais a largura da página (conteúdo cortado e deslocamento lateral na etapa de data e hora); serviços, profissionais e horários rolam dentro da própria área, o progresso fica firme no topo e o resumo com Voltar/Continuar permanece no rodapé fixo, sem o cartão de resumo duplicado abaixo do formulário. Apresentação apenas, sem mudança de disponibilidade ou reserva.
- Impressão digital do certificado de assinatura do Play App Signing corrigida em `/.well-known/assetlinks.json` para o valor exibido no Play Console, mantida a da chave de upload. O valor anterior não correspondia ao certificado do pacote distribuído pela loja, a verificação de vínculo de domínio falhava e o aplicativo Android abria com barra do navegador em vez de tela cheia; teste de contrato atualizado.

- Monitoramento de erros passa a registrar a categoria técnica da causa (tag `error_kind`) e a pilha real do erro original, mantendo a mensagem e qualquer dado pessoal fora do evento enviado.

### Added

- Páginas públicas de política de privacidade (`/privacidade`) e de pedido de exclusão de conta (`/excluir-conta`), acessíveis sem login, com canal de contato publicado, prazo de atendimento e explicação do que é apagado, anonimizado e retido; links a partir da tela de acesso e da apresentação comercial.

- Exclusão da própria conta dentro do sistema para proprietário e profissional, com avisos do que é apagado e do que é retido, confirmação digitando EXCLUIR e senha atual conferida no servidor; função transacional (migração 055 aplicada em produção em 2026-12-21, com backup prévio e histórico em 55 migrações) apaga ou anonimiza dados pessoais, desvincula a equipe sem apagar as contas dela e retém valores financeiros sem identificação. A exclusão dentro do sistema está ativa; sem sessão o endpoint responde não autorizado e nada é apagado.

- Vínculo de domínio do aplicativo Android publicado em `/.well-known/assetlinks.json` para o pacote `br.com.jobecomissoes.app` com as impressões digitais da chave de upload e do certificado de assinatura do Play App Signing (acrescentada após o primeiro envio no Play Console, com a faixa de teste fechado publicada em 2026-12-23), fora do fallback da SPA e validado por teste de contrato. Com as duas impressões, a versão instalada pela loja abre em tela cheia, sem barra do navegador.

- Manifesto do aplicativo instalável completo para empacotamento Android: identidade e escopo definidos, abertura em tela cheia, idioma pt-BR, cores de tema e fundo coerentes com a interface grafite e ícones PNG 192/512, maskable 512 e Apple 180 na marca da tesoura dourada, gerados em todo build a partir de fontes codificadas e validados por teste.

- Sessão do aplicativo Android (Trusted Web Activity) detectada pelo referrer da primeira navegação e pelo marcador da URL inicial do pacote, com a marca persistida na sessão: dentro do aplicativo, Gestão → Plano mostra estado e histórico apenas para consulta, sem cartões de plano, preços, forma de pagamento, CPF/CNPJ, botões de assinatura ou links de fatura, e os avisos de assinatura ficam informativos, sem condução a pagamento. Na web o fluxo atual permanece intacto.

- Painel de pagamento de comissão na tela de Comissões, junto ao fechamento mensal: por profissional, comissão calculada, vales descontados, saldo, pago e pendente, com registro (valor, data, forma e observação), confirmação, histórico com estorno e estados de carregamento, indisponibilidade, erro e sucesso. Tabela de comissões e CSVs de comissões e fechamento passam a mostrar pago e pendente.
- Registro de pagamento efetivo de comissão por profissional e período (migração 052 aplicada em produção em 2026-12-20, com backup prévio, verificação de RLS e permissões e histórico em 52 migrações; sequência completa 001–052 aplicada, não reaplicar): valor efetivamente pago, data, forma, responsável, observação e retrato dos valores, pagamento parcial com soma limitada ao saldo do período, estorno sem exclusão física, idempotência, isolamento por barbearia e auditoria financeira. Fechar o mês continua sendo conferência, separada do pagamento; conferência no app (registrar, ver pago × pendente e estornar) pendente.

### Changed

- Rodapé da tela de reserva confirmada do agendamento público sem o link de acesso à área interna: a página pública é voltada ao cliente, mantendo apenas o contato com a barbearia quando há WhatsApp público. O acesso da equipe continua pela página inicial do sistema.
- Identidade visual do aplicativo inteiro em grafite quente e dourado: fundo escuro, superfícies profundas, cartões elevados, texto creme e dourado como ação principal e estado ativo, mantendo regras, rotas e campos.
- README público reorganizado como vitrine comercial do produto: proposta, público, diferenciais, planos, como começar e estado honesto em poucas linhas, com imagens de demonstração com dados fictícios em `docs/assets/`. O detalhe operacional de migrações, datas e ambiente de teste permanece na documentação e neste changelog.
- Guias de agentes e de contribuição atualizados para o estado atual do produto e das regras de processo do repositório, com acentuação corrigida.

### Fixed

- Integridade do pagamento de comissão: a migração 053 (aplicada em produção em 2026-12-20, com backup prévio, verificação de permissões e histórico em 53 migrações; sequência completa 001–053 aplicada, não reaplicar) faz o banco recalcular comissão, vales e saldo a partir dos registros oficiais, ignorando os valores enviados pelo cliente como teto e retrato. A chave de idempotência passa a ser preservada entre tentativas da mesma intenção, payload diferente com a mesma chave é recusado, e resposta perdida é tratada como resultado desconhecido, sem afirmar que nada foi gravado.
- Monitoramento passa a descartar, antes do envio, o ruído do script de medição de navegação injetado pelo navegador interno de aplicativos sociais (`iabjs://navigation_performance_logger`): quando o erro é lançado pelo script injetado, mesmo com o frame do bundle onde o listener foi registrado na base da pilha, o evento não é defeito da aplicação. Erro lançado por frame da aplicação continua sendo reportado.
- Webhook do Asaas passa a aceitar o formato real do identificador de evento (`evt_<hash>&<sequência>`), normalizando o separador ao persistir para preservar a idempotência. Antes, a validação rejeitava esses eventos com `400`, o que interrompia a fila de entregas do Asaas após falhas consecutivas. Eventos autenticados sem processamento continuam respondendo `200` sem efeito colateral; token ausente ou inválido continua `401`.
- Falha de carregamento inicial ou de módulo passa a recarregar a página uma única vez e, persistindo a falha, exibe tela de erro com botão "Tentar novamente", sem recarregamentos repetidos. Selo de prévia da tela de acesso e espaçamento do link de recuperação de senha ajustados para leitura.
- Cartão de estado comercial na tela de planos passa a recarregar quando o estado da assinatura muda (assinatura, pagamento ou cancelamento) e, com a assinatura cancelada, exibe "Cancelado" sem as datas do período de teste.

### Added

- Migração 051 (vales persistidos, `barber_advances`) aplicada em produção em 2026-12-19, com backup prévio, verificação retornando só `true` e histórico em 51 migrações (sequência completa 001–051 aplicada; não reaplicar). Vales ativos com desconto no saldo do profissional; conferência no app (lançamento de teste, desconto e estorno) pendente.

- Vales (adiantamentos) persistidos no banco: tabela com isolamento por barbearia e profissional, criação e estorno por funções dedicadas com idempotência e auditoria, desconto no saldo por identificador do profissional e degradação segura com avisos na interface enquanto a migração 051 não for aplicada em produção (aplicação manual pendente, com backup antes).

- Interface e documentação alinhadas ao estado real: vales sinalizados como indisponíveis no ambiente online (saldos sem desconto de adiantamentos), fechamento mensal apresentado como conferência aguardando pagamento, sem afirmar comissão paga, e indicador administrativo rotulado como MRR contratado, que não representa receita recebida nem lucro.

## [Não lançado] - 2026-12-18

### Added

- Cobrança por assinatura via Asaas: planos Essencial (R$ 49,90/mês, 1–2 barbeiros) e Equipe (R$ 79,90/mês, 3–5 barbeiros), 14 dias grátis sem cartão, tolerância de 3 dias, bloqueio suave de novos agendamentos, limite de barbeiros por plano, tela de planos do dono, endpoints `api/billing/*` e webhook idempotente (migrações 043–045 aplicadas; ativação em produção após o teste em sandbox). Barbearias existentes sem assinatura seguem no grandfather.
- Proteção do booking público (validação de telefone, honeypot/tempo mínimo e Turnstile ativado em produção em 2026-12-18).
- Redesign visual do painel em grafite/dourado: login/recuperação/criação de acesso, booking público em etapas, casca do painel, tela Hoje, Agenda com faixa da semana, Clientes com busca e histórico, Comissões dentro de Relatórios e componentes padronizados acessíveis.
- Índice da documentação em `docs/README.md`.
- Auditoria da fase 1 da finalização comercial em `docs/auditoria-fase1-2026-12-18.md`.
- Super Admin (`/admin`), módulo de suporte (`/suporte`), convite por e-mail, fila de mensagens assistidas, fechamento mensal e webhook de cobrança robusto (fases 2–6), com as migrações 046–050 aplicadas em produção em 2026-12-18 (sequência completa 001–050).

### Changed

- Endpoints serverless consolidados em 5 funções (despachantes `[...path].ts` por grupo, handlers em `_*.ts`) para caber no limite de 12 do plano Hobby da Vercel, sem mudar URLs nem contratos.

- Documentação atualizada para a sequência completa de migrações 001–050 e para a cobrança Asaas já implementada (README, arquitetura, roadmap e guias operacionais).
- Textos visíveis revisados com acentuação em português.

## [v0.1.1] - 2026-06-05

### Added

- Guia de setup local com requisitos, fluxo recomendado e troubleshooting.
- Secao de screenshots e pasta `docs/screenshots`.
- Guia de labels para issues e pull requests.
- Roadmap documentado em `docs/ROADMAP.md`.
- Guia operacional de backup e restauracao.
- Politica de seguranca, suporte e codigo de conduta.
- Configuracao do Dependabot para npm e GitHub Actions.
- Documentos de arquitetura e processo de release.

### Changed

- README atualizado com links para guias operacionais e roadmap.
- Community health do repositorio melhorada com arquivos padrao do GitHub.

## [v0.1.0] - 2026-06-04

### Added

- Fluxo de cadastro de atendimentos, produtos e vales.
- Dashboard diario e resumo mensal.
- Exportacao de relatorios em PDF e CSV.
- Backup e restauracao de dados locais.
- Testes unitarios para regras financeiras, datas locais e CSV.
- CI com GitHub Actions.
- Templates de issue e pull request.
- Guia de contribuicao.

### Changed

- README reestruturado com stack, scripts, verificacao e roadmap.
- Gerador de PDF carregado sob demanda para reduzir o bundle inicial.
- Dependencias atualizadas e auditadas.

### Fixed

- Preservacao de comissao manual igual a zero.
- Filtro de relatorios por data local.
- Validacao de valores financeiros negativos ou invalidos.
- Validacao basica de backup antes de restaurar dados.

[v0.1.1]: https://github.com/leorecoa/Job-e-Comiss-es/releases/tag/v0.1.1
[v0.1.0]: https://github.com/leorecoa/Job-e-Comiss-es/releases/tag/v0.1.0

[v1.0.0]: https://github.com/leorecoa/Job-e-Comiss-es/releases/tag/v1.0.0

