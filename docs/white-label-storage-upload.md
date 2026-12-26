# Upload de logo e capa da barbearia

## O que existe hoje

O dono envia logo e foto de capa pela tela de identidade da barbearia no
painel interno (`BarbershopBrandingSettings`). O arquivo vai para o
Supabase Storage e a URL pública resultante é gravada em
`public.barbershops` (`logo_url` / `cover_image_url`) ao salvar. Os
campos de URL manual continuam disponíveis como alternativa para
imagens hospedadas fora.

- Bucket: `barbershop-branding` (leitura pública; escrita autenticada).
- Caminho estável por barbearia: `{barbershop_id}/logo.{ext}` e
  `{barbershop_id}/cover.{ext}`, com upsert ao substituir.
- Formatos aceitos: PNG, JPG/JPEG e WebP, validados por extensão, tipo
  MIME e tamanho antes do upload (logo até 2 MB, capa até 5 MB).
- Sem redimensionamento ou corte no navegador; a imagem é exibida como
  enviada, com enquadramento por CSS na página pública.

As políticas do bucket já estão aplicadas no ambiente; este documento
descreve o estado atual e não é um roteiro de SQL manual. Qualquer
mudança de política segue o processo de migração do repositório, com
backup e aprovação explícita antes de produção.

## Limites atuais

- Sem redimensionamento, compressão ou corte guiado da imagem.
- A prévia de compartilhamento usa capa ou logo como enviados; imagens
  muito pequenas podem aparecer ampliadas nas redes sociais.
