import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sourceDir = path.join(rootDir, 'src-tauri', 'icons', 'source');

const androidResDir = path.join(rootDir, 'src-tauri', 'gen', 'android', 'app', 'src', 'main', 'res');
const androidIconsDir = path.join(rootDir, 'src-tauri', 'icons', 'android');
const androidRoundSvg = path.join(sourceDir, 'ivory-android-round.svg');

const androidRoundDensities = [
  { folder: 'mipmap-mdpi', size: 48 },
  { folder: 'mipmap-hdpi', size: 72 },
  { folder: 'mipmap-xhdpi', size: 96 },
  { folder: 'mipmap-xxhdpi', size: 144 },
  { folder: 'mipmap-xxxhdpi', size: 192 },
];

const targets = [
  {
    svg: path.join(sourceDir, 'ivory-app-icon.svg'),
    out: path.join(sourceDir, 'ivory-app-icon.png'),
    size: 1024,
  },
  {
    svg: path.join(sourceDir, 'ivory-android-fg.svg'),
    out: path.join(sourceDir, 'ivory-android-fg.png'),
    size: 1024,
  },
  {
    svg: path.join(sourceDir, 'ivory-android-monochrome.svg'),
    out: path.join(sourceDir, 'ivory-android-monochrome.png'),
    size: 1024,
  },
  {
    svg: path.join(sourceDir, 'ivory-app-icon.svg'),
    out: path.join(rootDir, 'public', 'brand', 'ivory-logo.png'),
    size: 512,
  },
  ...androidRoundDensities.map(({ folder, size }) => ({
    svg: androidRoundSvg,
    out: path.join(androidResDir, folder, 'ic_launcher_round.png'),
    copyTo: path.join(androidIconsDir, folder, 'ic_launcher_round.png'),
    size,
  })),
];

async function renderSvgToPng(page, { svg, out, size }) {
  const svgMarkup = await fs.readFile(svg, 'utf8');
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <style>
          html, body {
            margin: 0;
            padding: 0;
            width: ${size}px;
            height: ${size}px;
            overflow: hidden;
            background: transparent;
          }
          svg {
            display: block;
            width: ${size}px;
            height: ${size}px;
          }
        </style>
      </head>
      <body>${svgMarkup}</body>
    </html>`,
    { waitUntil: 'load' }
  );
  await page.screenshot({
    path: out,
    omitBackground: true,
    clip: { x: 0, y: 0, width: size, height: size },
  });
  const stat = await fs.stat(out);
  console.log(`Generated ${path.relative(rootDir, out)} (${size}x${size}, ${stat.size} bytes)`);
}

async function main() {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ deviceScaleFactor: 1 });
    const page = await context.newPage();
    for (const target of targets) {
      await renderSvgToPng(page, target);
      if (target.copyTo) {
        await fs.mkdir(path.dirname(target.copyTo), { recursive: true });
        await fs.copyFile(target.out, target.copyTo);
        console.log(`Synced ${path.relative(rootDir, target.copyTo)}`);
      }
    }
    await context.close();
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
