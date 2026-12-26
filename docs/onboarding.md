# Onboarding e experiência comercial (fase 5)

Fluxo de entrada e ativação de uma barbearia nova, do cadastro ao
acompanhamento da assinatura. A maior parte já existia (auditoria da
fase 1); a fase 5 fecha as lacunas: progresso visível da configuração,
publicação do link no WhatsApp, estado vazio do histórico de cobranças
e envio formal do convite de equipe por e-mail (com reenvio), sem
contratar serviço pago e sem quebrar o link manual.

## O fluxo, passo a passo

| # | Etapa | Onde acontece | Estado |
|---|---|---|---|
| 1 | Cadastro da barbearia | Conta do proprietário → tela "Crie sua barbearia" (nome, slug do link, WhatsApp, endereço, descrição; fuso detectado do navegador) | Já existia |
| 2 | Seleção do plano | Gestão → Plano: Essencial R$ 49,90 (1–2 barbeiros) ou Equipe R$ 79,90 (3–5), com recomendação pelo tamanho da equipe | Já existia |
| 3 | Ativação do teste de 14 dias | Teste grátis de 14 dias no plano Essencial nasce na criação da barbearia, sem cartão; assinar na tela de plano converte a mesma janela, com CPF/CNPJ só no ato e nunca gravado no painel | Já existia (Asaas em sandbox até o teste completo) |
| 4 | Profissionais | Catálogo operacional → Barbeiros (estado vazio orienta o primeiro cadastro; limite do plano aparece na tela) | Já existia |
| 5 | Serviços | Catálogo operacional → Serviços (nome, valor, duração, comissão; estado vazio orienta) | Já existia |
| 6 | Horários | Configurações da barbearia: dias/horários de funcionamento e intervalo da agenda | Já existia |
| 7 | Publicação do link de agendamento | Tela de sucesso do cadastro (copiar/WhatsApp) e checklist de prontidão: progresso X de Y etapas, ação direta em cada pendência, copiar link, abrir link e **Publicar no WhatsApp** quando está pronto | Completado na fase 5 |
| 8 | Acompanhamento da assinatura | Gestão → Plano: estado (teste, ativa, tolerância, bloqueada, cancelada, parceira fundadora), próxima cobrança, forma de pagamento, trocar de plano, cancelar e histórico de cobranças — inclusive o estado vazio "nenhuma cobrança ainda" durante o teste | Completado na fase 5 |

O checklist de prontidão é calculado só com dados da barbearia do
proprietário autenticado (sem fallback global): barbearia carregada e
ativa, slug, horários, intervalo, barbeiro ativo, serviço ativo e link
público. Enquanto houver pendência, a tela avisa para não divulgar o
link como operacional.

## Convites de equipe por e-mail

O convite continua sendo o de aceite explícito (token de 48 horas,
só o hash no banco — ver [team-invitations.md](team-invitations.md)).
O Supabase Auth **não** é usado para esse convite de propósito: o
convite do Auth criaria a conta por fora do aceite explícito e do
vínculo com o profissional. O Auth cobre o que é dele: confirmação de
cadastro e recuperação de senha.

Na fase 5, depois de gerar o convite, o proprietário pode clicar em
**Enviar por e-mail** (e **Reenviar por e-mail** enquanto o convite
estiver válido). O endpoint `POST /api/invitations/send-email` recebe
só o token; destinatário, profissional e barbearia vêm da RPC
`invitation_email_context` (migração
`20260809004900_invitation_email_context.sql`, **aplicada em produção
em 2026-12-18**), que exige o proprietário ativo da mesma barbearia.
Convite de outra barbearia, expirado, revogado ou já aceito responde
404 sem vazar nada. Sem a migração ou sem provedor configurado, o
endpoint responde 503 e a tela orienta compartilhar o link
manualmente — o fluxo atual não quebra.

O envio usa o Resend no plano gratuito (sem custo inicial), só com
variáveis de servidor na Vercel: `RESEND_API_KEY` e
`INVITATION_EMAIL_FROM` (remetente verificado, ex.:
`Job e Comissões <convites@seudominio>`). Nenhuma chave vai para o
navegador, para o GitHub ou para o chat.

## Recuperação de acesso

Já existia: "Esqueci minha senha" envia o e-mail pelo Supabase Auth
com mensagem neutra (não revela se o e-mail tem conta), o link abre
`/auth/reset-password` e a confirmação de cadastro volta para
`/auth/callback`. O que falta é operacional, no painel do Supabase
(passo do Leandro abaixo): liberar as Redirect URLs de produção,
senão o link do e-mail cai na URL padrão do projeto.

## Passo a passo para o Leandro ativar

> Nunca cole chave ou token no chat, no GitHub ou em print. Chaves são
> digitadas só nos painéis do Supabase/Vercel/Resend.

1. **Redirect URLs (recuperação e confirmação):** no Supabase, abra
   **Authentication → URL Configuration**. Em **Site URL**, deixe o
   endereço de produção do app. Em **Redirect URLs**, adicione uma por
   linha (trocando pelo domínio real, se mudar):
   - `https://SEU-DOMINIO/auth/reset-password`
   - `https://SEU-DOMINIO/auth/callback`
   - Para testar local, também `http://127.0.0.1:3000/auth/reset-password`
     e `http://127.0.0.1:3000/auth/callback`.
   Depois teste "Esqueci minha senha" com o seu e-mail e confira se o
   link abre a tela de nova senha no domínio certo.
2. **Migração 049:** já aplicada em produção em 2026-12-18, junto com
   as migrações 046–048; não a reaplique. Em um ambiente novo, aplique
   as migrações na ordem, no **SQL Editor** do Supabase (046, 047, 048 e
   depois a 049, `20260809004900_invitation_email_context.sql`),
   conferindo que a última consulta retorna só `true`.
3. **E-mail do convite (grátis):** crie a conta gratuita no Resend,
   verifique um domínio/remetente seu e gere a chave de API. Na
   Vercel (**Settings → Environment Variables**, ambiente Production),
   adicione `RESEND_API_KEY` (a chave) e `INVITATION_EMAIL_FROM`
   (ex.: `Job e Comissões <convites@seudominio>`), sem prefixo
   `VITE_`. Faça um redeploy para valer.
4. **Teste real:** como proprietário, gere um convite para um e-mail
   seu de teste, clique em **Enviar por e-mail**, confira a caixa de
   entrada/spam, abra o link, aceite com conta desse e-mail e confirme
   que o barbeiro entra na agenda certa. Teste também **Reenviar por
   e-mail** antes do aceite.

Enquanto o passo 3 não for feito, o convite segue pelo link manual
(copiar/compartilhar), como hoje.

## Limites conhecidos

- Reenviar por e-mail não renova o prazo: o link continua vencendo em
  48 horas da emissão. Para prazo novo, gere um novo convite (invalida
  o anterior) ou peça reemissão ao suporte.
- Sem domínio próprio verificado no Resend, o remetente de teste do
  plano gratuito só envia para o e-mail da própria conta — por isso o
  passo 3 pede domínio/remetente verificado antes de usar com
  barbeiros de verdade.
- Métricas de ativação (quantas barbearias concluem cada etapa) não
  entraram: hoje o progresso é por barbearia, na tela do proprietário.

