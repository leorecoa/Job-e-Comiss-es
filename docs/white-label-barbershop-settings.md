# Personalização da página pública da barbearia

## O que existe hoje

Cada barbearia tem identidade própria na página pública de agendamento
(`/book/:slug`), configurada pelo dono no painel interno
(`BarbershopBrandingSettings`, somente papel `owner`):

```txt
name, phone, address, description, whatsapp, instagram_url,
logo_url, cover_image_url, primary_color, secondary_color
```

- Nome, logo, foto de capa, descrição, endereço, WhatsApp e Instagram
  próprios, com fallbacks quando o campo está vazio (inicial do nome,
  descrição padrão, cores da identidade editorial).
- Cores primária e secundária validadas como hexadecimal de 6 dígitos,
  aplicadas por estilos controlados na página pública — nunca classes
  dinâmicas. Cor ausente ou inválida cai para o verde garrafa `#1f4a38`
  e o sage `#dce7e0` da identidade editorial.
- O slug é gerado no cadastro e define o endereço público; ele é
  somente leitura nas configurações para não quebrar links já
  compartilhados.
- A prévia de compartilhamento dos links públicos da barbearia
  (`/book/:slug` e `/selos/<token>` no WhatsApp e redes sociais) é gerada
  no servidor por barbearia: título, descrição e imagem (capa ou logo;
  sem capa nem logo, nenhuma imagem genérica da plataforma) da própria
  barbearia. Só a página institucional mantém a prévia da plataforma.
  Ver `api/public-booking/_share.ts`.
- Mensagens de WhatsApp de confirmação, lembrete, cancelamento e
  retorno são editáveis pelo dono com marcadores (`{barbearia}`,
  `{nome}`, `{servico}` etc.), sem marca da plataforma.

Isto é personalização da página pública, não white label completo: o
painel interno, o aplicativo Android e a página institucional mantêm a
marca Job & Comissões para todas as barbearias, de propósito.

## Banco de dados

As colunas de identidade já existem em `public.barbershops` em produção
(migrações aplicadas; não reaplicar SQL manual a partir deste documento).
Mudanças de schema seguem o processo de migração do repositório, com
backup e aprovação explícita antes de produção.

## Limites atuais

- Slug não pode ser trocado pelo dono.
- Modelos de mensagem ficam no aparelho (localStorage), sem sincronizar
  entre dispositivos ou equipe.
- O relatório em PDF traz o nome da barbearia, mas ainda usa ícone e
  cores da plataforma.
