import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fontsDirectory = resolve(rootDirectory, 'docs/fonts');

const FONTS = [
  {
    name: 'GeistMonoHighlight.woff2',
    url: 'https://geist-mono-highlight.vercel.app/GeistMonoHighlight.woff2',
  },
  {
    name: 'SlopSans.woff2',
    url: 'https://raw.githubusercontent.com/context-dot-dev/slopsans/main/dist/SlopSans.woff2',
  },
];

await mkdir(fontsDirectory, { recursive: true });

for (const font of FONTS) {
  const response = await fetch(font.url);
  if (!response.ok) {
    throw new Error(`Failed to download ${font.name}: ${response.status} ${response.statusText}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  await writeFile(resolve(fontsDirectory, font.name), bytes);
  console.log(`Downloaded ${font.name} (${bytes.byteLength.toLocaleString()} bytes)`);
}
