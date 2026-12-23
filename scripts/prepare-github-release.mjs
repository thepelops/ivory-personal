import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SETUP_DIR = path.join(ROOT, 'setup apps');
const OUT_DIR = path.join(ROOT, 'dist-releases');
const REPO = 'thepelops/ivory-personal';

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = String(pkg.version).trim();
const tag = `v${version}`;
const baseDownloadUrl = `https://github.com/${REPO}/releases/download/${tag}`;

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

fs.mkdirSync(OUT_DIR, { recursive: true });

const manifest = {
  version,
  notes: process.env.RELEASE_NOTES || `Ivory Personal ${tag} sürümü.`,
  publishedAt: new Date().toISOString(),
  releaseUrl: `https://github.com/${REPO}/releases/tag/${tag}`,
};

const androidOnly = process.argv.includes('--android-only');
const allCandidates = [
  { key: 'android', src: 'Ivory Personal Android.apk', dest: `ivory-personal-${version}-android.apk` },
  { key: 'linux', src: `Ivory Personal-${version}-1.x86_64.rpm`, dest: `ivory-personal-${version}-x86_64.rpm` },
  { key: 'windows', src: 'Ivory Personal Setup.exe', dest: `ivory-personal-${version}-setup.exe` },
];
const candidates = androidOnly ? allCandidates.filter(c => c.key === 'android') : allCandidates;

for (const item of candidates) {
  const srcPath = path.join(SETUP_DIR, item.src);
  if (!fs.existsSync(srcPath)) continue;
  const destPath = path.join(OUT_DIR, item.dest);
  fs.copyFileSync(srcPath, destPath);
  const sha256 = sha256File(destPath);
  manifest[item.key] = {
    fileName: item.dest,
    url: `${baseDownloadUrl}/${item.dest}`,
    sha256,
  };
  console.log(`Hazırlandı [${item.key}]: ${item.dest} (sha256: ${sha256})`);
}

const manifestPath = path.join(OUT_DIR, 'latest.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Yazıldı: ${path.relative(ROOT, manifestPath)}`);
