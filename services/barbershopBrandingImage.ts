import { assertOperationalSupabase, shouldUseLocalFallback, supabase } from '../lib/supabase';

/**
 * Imagem de marca da barbearia (logo e capa): validação, caminho versionado
 * e envio ao armazenamento. Extraído de barbershopRepository sem mudança
 * de comportamento; o módulo original reexporta tudo para compatibilidade.
 */

export type BarbershopBrandingImageType = 'logo' | 'cover';

export type BarbershopBrandingImageUploadInput = {
  barbershopId: string;
  file: File;
  type: BarbershopBrandingImageType;
};

const BRANDING_STORAGE_BUCKET = 'barbershop-branding';
const BRANDING_ALLOWED_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const;
const BRANDING_ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const BRANDING_MAX_BYTES: Record<BarbershopBrandingImageType, number> = {
  logo: 2 * 1024 * 1024,
  cover: 5 * 1024 * 1024
};


export const getBarbershopBrandingImageExtension = (fileName: string): string => {
  const extension = fileName.split('.').pop()?.toLowerCase() || '';
  return extension === 'jpg' ? 'jpg' : extension;
};

export const validateBarbershopBrandingImageFile = (
  file: Pick<File, 'name' | 'size' | 'type'>,
  type: BarbershopBrandingImageType
): string => {
  const extension = getBarbershopBrandingImageExtension(file.name);

  if (!BRANDING_ALLOWED_EXTENSIONS.includes(extension as typeof BRANDING_ALLOWED_EXTENSIONS[number]) || !BRANDING_ALLOWED_MIME_TYPES.includes(file.type)) {
    throw new Error('Use uma imagem PNG, JPG, JPEG ou WEBP.');
  }

  if (file.size > BRANDING_MAX_BYTES[type]) {
    throw new Error(type === 'logo' ? 'A logo deve ter no máximo 2MB.' : 'A imagem de capa deve ter no máximo 5MB.');
  }

  return extension;
};

// Cada envio gera um caminho novo (versão única no nome do arquivo), para a
// imagem substituída ter endereço diferente da anterior e aparecer na hora
// na prévia e na página pública, sem esperar o cache do navegador expirar.
export const getBarbershopBrandingImagePath = (
  barbershopId: string,
  type: BarbershopBrandingImageType,
  extension: string,
  version: string = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
): string => `${barbershopId}/${type}-${version}.${extension}`;


export const uploadBarbershopBrandingImage = async ({
  barbershopId,
  file,
  type
}: BarbershopBrandingImageUploadInput): Promise<string> => {
  if (!barbershopId?.trim()) {
    throw new Error('Barbearia não encontrada para enviar a imagem.');
  }

  if (shouldUseLocalFallback) {
    throw new Error('O envio de imagens só está disponível com a conta conectada.');
  }
  assertOperationalSupabase();

  const extension = validateBarbershopBrandingImageFile(file, type);
  const path = getBarbershopBrandingImagePath(barbershopId, type, extension);
  const bucket = supabase.storage.from(BRANDING_STORAGE_BUCKET);
  const { error } = await bucket.upload(path, file, {
    cacheControl: '3600',
    upsert: true
  });

  if (error) throw error;

  const { data } = bucket.getPublicUrl(path);
  if (!data.publicUrl) {
    throw new Error('Não foi possível gerar a URL pública da imagem.');
  }

  return data.publicUrl;
};
