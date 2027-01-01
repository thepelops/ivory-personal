import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const source = name => fileURLToPath(new URL(`node_modules/pdfjs-dist/${name}/`, root));
const destination = name => fileURLToPath(new URL(`public/pdfjs/${name}/`, root));

const EXCLUDED_WASM_FILES = new Set([
  'quickjs-eval.wasm',
  'quickjs-eval.js',
  'openjpeg_nowasm_fallback.js',
  'jbig2_nowasm_fallback.js',
]);

for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
  const destDir = destination(directory);
  mkdirSync(destDir, { recursive: true });
  if (directory === 'wasm') {
    for (const file of EXCLUDED_WASM_FILES) {
      rmSync(join(destDir, file), { force: true });
    }
    cpSync(source(directory), destDir, {
      recursive: true,
      force: true,
      filter: src => !EXCLUDED_WASM_FILES.has(basename(src)),
    });
  } else {
    cpSync(source(directory), destDir, { recursive: true, force: true });
  }
}
