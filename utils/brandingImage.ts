/**
 * Regras de tamanho e proporção das imagens de identidade da barbearia.
 * Mesma regra no onboarding e nas configurações de marca:
 *
 * - Logo quadrada ou larga, exibida sempre inteira (contain, nunca
 *   corte) e em tamanho legível no cabeçalho público. A proporção
 *   original é preservada no envio: completar uma logo larga para
 *   quadrado com fundo transparente a transformava em faixa fina
 *   ilegível dentro da caixa de exibição.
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
    idealWidth: 1024,
    idealHeight: 512,
    minWidth: 256,
    minHeight: 128,
    maxBytes: 2 * 1024 * 1024,
    ratio: 1,
    idealLabel: '512 × 512 px (quadrada) ou até 1024 × 512 px (larga)',
    helpText: 'Ideal: 512 × 512 px (quadrada) ou até 1024 × 512 px (larga), PNG, JPG ou WEBP até 2MB. A logo aparece inteira e legível, sem corte; deixe uma margem ao redor da marca.'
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
 * Enquadramento da logo: preserva a proporção original (quadrada ou
 * larga) e só reduz quando passa do tamanho ideal, sem cortar e sem
 * completar com fundo transparente.
 */
export const getLogoFitLayout = (width: number, height: number): {
  width: number;
  height: number;
} => {
  const spec = getBrandingImageSpec('logo');
  const scale = Math.min(1, spec.idealWidth / width, spec.idealHeight / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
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
 * Prepara a imagem antes do envio: valida dimensão mínima, reduz a
 * logo preservando a proporção original quando maior que o ideal (sem
 * corte e sem fundo transparente) e recorta a capa pelo centro para
 * 8:3. Imagem já no tamanho certo segue sem alteração.
 */
export const prepareBrandingImage = async (file: File, kind: BrandingImageKind): Promise<File> => {
  const spec = getBrandingImageSpec(kind);
  const bitmap = await loadImageBitmap(file);
  try {
    validateBrandingImageDimensions(kind, bitmap.width, bitmap.height);

    const alreadyIdeal = kind === 'logo'
      ? bitmap.width <= spec.idealWidth && bitmap.height <= spec.idealHeight
      : Math.abs(bitmap.width / bitmap.height - spec.ratio) < 0.01 &&
        bitmap.width <= spec.idealWidth &&
        bitmap.height <= spec.idealHeight;
    if (alreadyIdeal) return file;

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Não foi possível preparar a imagem. Tente novamente.');

    if (kind === 'logo') {
      const layout = getLogoFitLayout(bitmap.width, bitmap.height);
      canvas.width = layout.width;
      canvas.height = layout.height;
      context.drawImage(bitmap, 0, 0, layout.width, layout.height);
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
