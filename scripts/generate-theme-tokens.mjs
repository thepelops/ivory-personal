import { writeFile } from 'node:fs/promises';
import { STUDIO_THEMES, getStudioThemeVariant } from '../src/utils/themeCatalog.ts';
const styles = STUDIO_THEMES.map((theme, index) => (index === 0 ? ':root, ' : '') + '.theme-' + theme.id + ' {\n' + Object.entries(theme.colors).map(([key,value]) => '  --' + key + ': ' + value + ';').join('\n') + '\n  color-scheme: ' + (theme.dark ? 'dark' : 'light') + ';\n}').join('\n\n');
const variants = STUDIO_THEMES.flatMap(theme => ['light', 'dark'].map(mode => {
  const variant = getStudioThemeVariant(theme.id, mode);
  return '.theme-' + theme.id + '[data-theme-mode="' + mode + '"] {\n' + Object.entries(variant.colors).map(([key,value]) => '  --' + key + ': ' + value + ';').join('\n') + '\n  color-scheme: ' + mode + ';\n}';
})).join('\n\n');
await writeFile(new URL('../src/studio-theme-tokens.css', import.meta.url), '/* Generated from themeCatalog.ts. */\n' + styles + '\n\n' + variants + '\n');

