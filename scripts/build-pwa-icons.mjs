// Gera os ícones PNG do PWA em public/icons/ a partir do conteúdo codificado
// em scripts/pwa-icons/*.base64.txt (tesoura em papel sobre verde garrafa, mesma marca
// do favicon.svg). Os PNGs não são versionados: são gerados em todo build,
// como o cartão de compartilhamento. Ao alterar o desenho, regenere os PNGs
// e os arquivos codificados na mesma mudança.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ICONS = [
  ['icon-192', 192],
  ['icon-512', 512],
  ['icon-maskable-512', 512],
  ['apple-touch-icon', 180]
];

mkdirSync(resolve(process.cwd(), 'public/icons'), { recursive: true });

for (const [name, size] of ICONS) {
  const encoded = readFileSync(
    resolve(process.cwd(), `scripts/pwa-icons/${name}.base64.txt`), 'utf8'
  );
  const png = Buffer.from(encoded.replace(/\s/g, ''), 'base64');
  const signature = png.subarray(0, 8).toString('hex');
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (signature !== '89504e470d0a1a0a' || width !== size || height !== size) {
    throw new Error(`ícone ${name} inválido: assinatura=${signature} dimensões=${width}x${height}`);
  }
  writeFileSync(resolve(process.cwd(), `public/icons/${name}.png`), png);
  console.log(`${name}.png gerado (${width}x${height}, ${png.length} bytes)`);
}
