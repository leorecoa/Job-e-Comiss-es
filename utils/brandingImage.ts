/**
 * Regras de tamanho e proporção das imagens de identidade da barbearia.
 * Mesma regra no onboarding e nas configurações de marca:
 *
 * - Logo quadrada (1:1), exibida sempre inteira (contain, nunca corte),
 *   com área segura ao redor. Imagem fora do quadrado é completada com
 *   fundo transparente, sem cortar nada da marca.
 * - Capa em 8:3, com zona segura central indicada na prévia. Imagem
 *   fora da proporção é recortada pelo centro de forma guiada antes do
 *   envio, para caber certinho na página pública.
 */

export type BrandingImageKind = 'logo' | 'cover';

export type BrandingImageSpec = {
  kind: BrandingImageKind;
  idealWidth: number;
  idealHeight: number;
  minWidth: number;
  minHeight: number;
  maxBytes: number;
  ratio: number;
  idealLabel: string;
  helpText: string;
};

export const BRANDING_IMAGE_SPECS: Record<BrandingImageKind, BrandingImageSpec> = {
  logo: {
    kind: 'logo',
    idealWidth: 512,
    idealHeight: 512,
    minWidth: 256,
    minHeight: 256,
    maxBytes: 2 * 1024 * 1024,
    ratio: 1,
    idealLabel: '512 × 512 px (quadrada)',
    helpText: 'Ideal: 512 × 512 px (quadrada), PNG, JPG ou WEBP até 2MB. A logo aparece inteira, sem corte; deixe uma margem ao redor da marca.'
  },
  cover: {
    kind: 'cover',
    idealWidth: 1600,
    idealHeight: 600,
    minWidth: 1200,
    minHeight: 450,
    maxBytes: 5 * 1024 * 1024,
    ratio: 8 / 3,
    idealLabel: '1600 × 600 px (8:3)',
    helpText: 'Ideal: 1600 × 600 px, PNG, JPG ou WEBP até 5MB. Mantenha o importante no centro: fora da proporção, o recorte é feito pelo meio.'
  }
};

export const getBrandingImageSpec = (kind: BrandingImageKind): BrandingImageSpec =>
  BRANDING_IMAGE_SPECS[kind];

/** Erro claro quando a imagem é menor que o mínimo aceitável. */
export const validateBrandingImageDimensions = (
  kind: BrandingImageKind,
  width: number,
  height: number
): void => {
  const spec = getBrandingImageSpec(kind);
  if (width < spec.minWidth || height < spec.minHeight) {
    throw new Error(
      kind === 'logo'
        ? `A logo precisa ter pelo menos ${spec.minWidth} × ${spec.minHeight} px (ideal ${spec.idealLabel}). A imagem enviada tem ${width} × ${height} px.`
        : `A capa precisa ter pelo menos ${spec.minWidth} × ${spec.minHeight} px (ideal ${spec.idealLabel}). A imagem enviada tem ${width} × ${height} px.`
    );
  }
};

export type BrandingCropRect = { x: number; y: number; width: number; height: number };

/** Recorte central guiado para a proporção da capa. */
export const getCenterCropRect = (width: number, height: number, ratio: number): BrandingCropRect => {
  const currentRatio = width / height;
  if (Math.abs(currentRatio - ratio) < 0.01) return { x: 0, y: 0, width, height };
  if (currentRatio > ratio) {
    const cropWidth = Math.round(height * ratio);
    return { x: Math.round((width - cropWidth) / 2), y: 0, width: cropWidth, height };
  }
  const cropHeight = Math.round(width / ratio);
  return { x: 0, y: Math.round((height - cropHeight) / 2), width, height: cropHeight };
};

/**
 * Enquadramento da logo: completa para quadrado com fundo, sem cortar.
 * Retorna o tamanho do quadro e onde a imagem entra dentro dele.
 */
export const getLogoPadLayout = (width: number, height: number): {
  frame: number;
  x: number;
  y: number;
  width: number;
  height: number;
} => {
  const frame = Math.max(width, height);
  return {
    frame,
    x: Math.round((frame - width) / 2),
    y: Math.round((frame - height) / 2),
    width,
    height
  };
};

const loadImageBitmap = async (file: File): Promise<ImageBitmap> => {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file);
  }
  throw new Error('Não foi possível ler a imagem neste navegador. Tente outra imagem.');
};

const canvasToFile = async (canvas: HTMLCanvasElement, file: File): Promise<File> => {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Não foi possível preparar a imagem. Tente novamente.');
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'imagem';
  return new File([blob], `${baseName}.png`, { type: 'image/png' });
};

/**
 * Prepara a imagem antes do envio: valida dimensão mínima, enquadra a
 * logo em quadrado com fundo transparente (sem corte) e recorta a capa
 * pelo centro para 8:3, reduzindo para o tamanho ideal quando maior.
 * Imagem já na proporção e tamanho certos segue sem alteração.
 */
export const prepareBrandingImage = async (file: File, kind: BrandingImageKind): Promise<File> => {
  const spec = getBrandingImageSpec(kind);
  const bitmap = await loadImageBitmap(file);
  try {
    validateBrandingImageDimensions(kind, bitmap.width, bitmap.height);

    const alreadyIdeal =
      Math.abs(bitmap.width / bitmap.height - spec.ratio) < 0.01 &&
      bitmap.width <= spec.idealWidth &&
      bitmap.height <= spec.idealHeight;
    if (alreadyIdeal) return file;

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Não foi possível preparar a imagem. Tente novamente.');

    if (kind === 'logo') {
      const layout = getLogoPadLayout(bitmap.width, bitmap.height);
      const scale = Math.min(1, spec.idealWidth / layout.frame);
      canvas.width = Math.round(layout.frame * scale);
      canvas.height = canvas.width;
      context.drawImage(
        bitmap,
        layout.x * scale,
        layout.y * scale,
        layout.width * scale,
        layout.height * scale
      );
    } else {
      const crop = getCenterCropRect(bitmap.width, bitmap.height, spec.ratio);
      const scale = Math.min(1, spec.idealWidth / crop.width);
      canvas.width = Math.round(crop.width * scale);
      canvas.height = Math.round(crop.height * scale);
      context.drawImage(
        bitmap,
        crop.x, crop.y, crop.width, crop.height,
        0, 0, canvas.width, canvas.height
      );
    }

    return await canvasToFile(canvas, file);
  } finally {
    bitmap.close();
  }
};
