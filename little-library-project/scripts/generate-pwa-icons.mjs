/**
 * Generates the raster PWA icons from the original SVG artwork in public/.
 * Run from the repository root:  node scripts/generate-pwa-icons.mjs
 *
 * Android/Chrome requires 192px and 512px PNG icons for installability; maskable
 * and Apple touch icons cover adaptive launcher icons and iOS home screens.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');

const targets = [
  { source: 'icon.svg', name: 'icon-192.png', size: 192 },
  { source: 'icon.svg', name: 'icon-512.png', size: 512 },
  { source: 'icon.svg', name: 'apple-touch-icon.png', size: 180 },
  { source: 'icon-maskable.svg', name: 'icon-maskable-512.png', size: 512 },
];

for (const { source, name, size } of targets) {
  await sharp(path.join(publicDir, source))
    .resize(size, size, { fit: 'contain', background: '#150d07' })
    .png({ compressionLevel: 9 })
    .toFile(path.join(publicDir, name));
  console.log(`Generated public/${name} (${size}x${size})`);
}
