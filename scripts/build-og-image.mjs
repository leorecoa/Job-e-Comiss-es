// Gera public/og-image.png (cartão de compartilhamento 1200×630) a partir do
// conteúdo codificado em scripts/og-image.base64.txt. A fonte vetorial do
// desenho é public/og-image.svg; ao alterar o desenho, regenere o PNG e o
// arquivo codificado na mesma mudança.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const encoded = readFileSync(resolve(process.cwd(), 'scripts/og-image.base64.txt'), 'utf8');
const png = Buffer.from(encoded.replace(/\s/g, ''), 'base64');

const signature = png.subarray(0, 8).toString('hex');
const width = png.readUInt32BE(16);
const height = png.readUInt32BE(20);
if (signature !== '89504e470d0a1a0a' || width !== 1200 || height !== 630) {
  throw new Error(`og-image inválida: assinatura=${signature} dimensões=${width}x${height}`);
}

writeFileSync(resolve(process.cwd(), 'public/og-image.png'), png);
console.log(`og-image.png gerada (${width}x${height}, ${png.length} bytes)`);
