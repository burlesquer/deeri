// 앱 아이콘(PNG 여러 크기 + Windows용 icon.ico)을 ASCII 격자에서 만들어 resources/icons에 쓴다.
// 실행: npm run icons -w @deeri/desktop  (dev/build/start 전에 자동으로 실행된다)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeIco, encodePng, ICO_FILE_NAME, ICON_SIZES, MAC_ICON_SIZE, pngFileName, renderIcon } from './icon-lib.mjs';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'icons');
mkdirSync(outDir, { recursive: true });

const images = ICON_SIZES.map((size) => ({ size, png: encodePng(renderIcon(size)) }));
for (const { size, png } of images) writeFileSync(join(outDir, pngFileName(size)), png);
writeFileSync(join(outDir, ICO_FILE_NAME), encodeIco(images));
writeFileSync(join(outDir, pngFileName(MAC_ICON_SIZE)), encodePng(renderIcon(MAC_ICON_SIZE)));

process.stdout.write(`icons: ${images.length + 1} PNG + ${ICO_FILE_NAME} -> ${outDir}\n`);
