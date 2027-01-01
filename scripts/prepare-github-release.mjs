import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SETUP_DIR = path.join(ROOT, 'setup apps');
const OUT_DIR = path.join(ROOT, 'dist-releases');
const REPO = 'thepelops/ivory-personal';
const SEMVER_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readCargoPackageVersion(cargoPath) {
  const raw = fs.readFileSync(cargoPath, 'utf8');
  const lines = raw.split(/\r?\n/);
  let inPackage = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('[')) {
      inPackage = trimmed === '[package]';
      continue;
    }
    if (!inPackage) continue;
    const match = trimmed.match(/^version\s*=\s*"([^"]+)"/);
    if (match) return match[1].trim();
  }
  return '';
}

function readAndValidateVersion() {
  const pkgPath = path.join(ROOT, 'package.json');
  const tauriConfPath = path.join(ROOT, 'src-tauri', 'tauri.conf.json');
  const cargoPath = path.join(ROOT, 'src-tauri', 'Cargo.toml');

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));

  const pkgVersion = typeof pkg.version === 'string' ? pkg.version.trim() : '';
  const tauriVersion = typeof tauriConf.version === 'string' ? tauriConf.version.trim() : '';
  const cargoVersion = readCargoPackageVersion(cargoPath);

  const entries = [
    ['package.json', pkgVersion],
    ['src-tauri/tauri.conf.json', tauriVersion],
    ['src-tauri/Cargo.toml', cargoVersion],
  ];

  for (const [file, ver] of entries) {
    if (!ver || ver === 'undefined' || !SEMVER_RE.test(ver)) {
      console.error(`HATA: ${file} içinden geçerli semver sürüm okunamadı: "${ver}"`);
      process.exit(1);
    }
  }

  if (pkgVersion !== tauriVersion || pkgVersion !== cargoVersion) {
    console.error(
      `HATA: Sürüm uyumsuzluğu tespit edildi:\n` +
        entries.map(([file, ver]) => `  - ${file}: ${ver}`).join('\n')
    );
    process.exit(1);
  }

  return pkgVersion;
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function findMatchingFiles(dir, pattern) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter(name => pattern.test(name))
    .sort()
    .map(name => path.join(dir, name));
}

function resolveCandidateSource(item) {
  const searched = [];
  for (const source of item.sources) {
    if (source.pattern) {
      searched.push(path.join(source.dir, source.label || String(source.pattern)));
      const matches = findMatchingFiles(source.dir, source.pattern);
      if (matches.length > 1) {
        console.error(
          `HATA [${item.key}]: Birden fazla aday dosya bulundu (${source.dir}):\n` +
            matches.map(m => `  - ${m}`).join('\n')
        );
        process.exit(1);
      }
      if (matches.length === 1) {
        return { abs: matches[0], searched };
      }
      continue;
    }

    const abs = path.join(source.dir || SETUP_DIR, source.file);
    searched.push(abs);
    if (fs.existsSync(abs)) {
      return { abs, searched };
    }
  }
  return { abs: null, searched };
}

async function main() {
  const version = readAndValidateVersion();
  const tag = `v${version}`;
  const baseDownloadUrl = `https://github.com/${REPO}/releases/download/${tag}`;

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const manifest = {
    version,
    notes: process.env.RELEASE_NOTES || `Ivory Personal ${tag} sürümü.`,
    publishedAt: new Date().toISOString(),
    releaseUrl: `https://github.com/${REPO}/releases/tag/${tag}`,
  };

  // AppImage manifest kararı:
  // `linux` alanı mevcut RPM güncelleyicisiyle uyumlu kalır;
  // AppImage isteğe bağlı `linuxAppImage` alanı altında URL + SHA-256 ile yayınlanır.
  const androidOnly = process.argv.includes('--android-only');
  const rpmPattern = new RegExp(`^Ivory Personal-${escapeRegex(version)}-[^/]+\\.x86_64\\.rpm$`);
  const rpmLabel = `Ivory Personal-${version}-*.x86_64.rpm`;

  const allCandidates = [
    {
      key: 'android',
      sources: [
        { dir: SETUP_DIR, file: 'Ivory Personal Android arm64.apk' },
        { dir: OUT_DIR, file: 'Ivory Personal Android arm64.apk' },
        { dir: SETUP_DIR, file: 'Ivory Personal Android.apk' },
        { dir: OUT_DIR, file: 'Ivory Personal Android.apk' },
      ],
      dest: `ivory-personal-${version}-android.apk`,
    },
    {
      key: 'linux',
      sources: [
        { dir: SETUP_DIR, pattern: rpmPattern, label: rpmLabel },
        { dir: OUT_DIR, pattern: rpmPattern, label: rpmLabel },
      ],
      dest: `ivory-personal-${version}-x86_64.rpm`,
    },
    {
      key: 'linuxAppImage',
      optional: true,
      sources: [
        { dir: SETUP_DIR, file: `Ivory Personal_${version}_amd64.AppImage` },
        { dir: OUT_DIR, file: `Ivory Personal_${version}_amd64.AppImage` },
      ],
      dest: `ivory-personal-${version}-x86_64.AppImage`,
    },
    {
      key: 'windows',
      sources: [
        { dir: SETUP_DIR, file: `Ivory Personal_${version}_x64-setup.exe` },
        { dir: OUT_DIR, file: `Ivory Personal_${version}_x64-setup.exe` },
      ],
      dest: `ivory-personal-${version}-setup.exe`,
    },
  ];
  const candidates = androidOnly ? allCandidates.filter(c => c.key === 'android') : allCandidates;

  for (const item of candidates) {
    const resolved = resolveCandidateSource(item);
    if (!resolved.abs) {
      if (item.optional) {
        console.warn(`Bilgi [${item.key}]: İsteğe bağlı paket bulunamadı, atlanıyor.`);
        continue;
      }
      console.error(
        `HATA [${item.key}]: v${version} sürümüyle eşleşen paket bulunamadı.\nAranan yollar:\n` +
          resolved.searched.map(p => `  - ${p}`).join('\n')
      );
      process.exit(1);
    }

    const destPath = path.join(OUT_DIR, item.dest);
    if (path.resolve(resolved.abs) !== path.resolve(destPath)) {
      fs.copyFileSync(resolved.abs, destPath);
    }
    const sha256 = await sha256File(destPath);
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
}

main().catch(err => {
  console.error('HATA:', err);
  process.exit(1);
});
