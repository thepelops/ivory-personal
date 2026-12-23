import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const source = name => fileURLToPath(new URL(`node_modules/pdfjs-dist/${name}/`, root));
const destination = name => fileURLToPath(new URL(`public/pdfjs/${name}/`, root));

for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
  mkdirSync(destination(directory), { recursive: true });
  cpSync(source(directory), destination(directory), { recursive: true, force: true });
}
