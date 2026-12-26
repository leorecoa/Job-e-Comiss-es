# Upload de logo e capa da barbearia

## O que existe hoje

O dono envia logo e foto de capa pela tela de identidade da barbearia no
painel interno (`BarbershopBrandingSettings`), cada imagem pelo seu botão
(Escolher logo / Escolher capa), com estado visível por imagem
(Publicada / Falta salvar) e retorno do envio junto do quadro. O botão
Salvar aparência fica junto aos quadros de imagem e publica logo, capa e
os demais dados da tela. O arquivo vai para o Supabase Storage e a URL
pública resultante é gravada em `public.barbershops` (`logo_url` /
`cover_image_url`) ao salvar. Os campos de URL manual continuam
disponíveis como alternativa recolhida, fora do caminho principal, para
imagens hospedadas fora.

- Bucket: `barbershop-branding` (leitura pública; escrita autenticada).
- Caminho novo a cada envio, com versão única no nome do arquivo:
  `{barbershop_id}/logo-{versão}.{ext}` e
  `{barbershop_id}/cover-{versão}.{ext}`. A imagem substituída ganha
  endereço diferente da anterior, então prévia e página pública mostram
  a nova na hora, sem esperar o cache do navegador expirar. Arquivos
  antigos permanecem no bucket até uma limpeza própria.
- Formatos aceitos: PNG, JPG/JPEG e WebP, validados por extensão, tipo
  MIME e tamanho antes do upload (logo até 2 MB, capa até 5 MB).
- Sem redimensionamento ou corte no navegador; a imagem é exibida como
  enviada, com enquadramento por CSS na página pública.

As políticas do bucket já estão aplicadas no ambiente; este documento
descreve o estado atual e não é um roteiro de SQL manual. Qualquer
mudança de política segue o processo de migração do repositório, com
backup e aprovação explícita antes de produção.

## Limites atuais

- Arquivos substituídos não são apagados do bucket no envio.
- A prévia de compartilhamento usa capa ou logo como enviados; imagens
  muito pequenas podem aparecer ampliadas nas redes sociais.
