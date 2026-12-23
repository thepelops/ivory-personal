import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

const soft = process.argv.includes('--soft');
const isWindows = process.platform === 'win32';
const isLinux = process.platform === 'linux';

const home = homedir();
const cargoBin = join(home, '.cargo', 'bin');
const envWithCargo = {
  ...process.env,
  PATH: existsSync(cargoBin)
    ? `${cargoBin}${delimiter}${process.env.PATH || ''}`
    : process.env.PATH || '',
};

const localAppData = process.env.LOCALAPPDATA || '';
const exe = isWindows ? '.exe' : '';

function firstExisting(candidates) {
  return candidates.find((candidate) => candidate && existsSync(candidate)) || '';
}

function resolveBin(name, fallbacks = []) {
  const found = firstExisting(fallbacks);
  return found || name;
}

function run(command, args) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    windowsHide: true,
    env: envWithCargo,
  });
  const ok = !result.error && result.status === 0;
  const output = ((result.stdout || '') + '\n' + (result.stderr || ''))
    .trim()
    .split('\n')[0] || '';
  return { ok, output, stdout: result.stdout || '' };
}

let missingRequired = false;

function report(label, ok, detail = '', required = false) {
  if (!ok && required) {
    missingRequired = true;
  }
  const tag = ok ? 'OK' : 'EKSİK';
  const suffix = detail ? `: ${detail}` : '';
  const scope = !ok && !required ? ' (isteğe bağlı)' : '';
  console.log(`${tag} ${label}${suffix}${scope}`);
  return ok;
}

function checkCmd(label, command, args, required = false) {
  const res = run(command, args);
  return report(label, res.ok, res.ok ? res.output : '', required);
}

console.log(`Ortam: ${process.platform} (${process.arch})`);

// Temel araçlar
checkCmd('Node.js', 'node', ['--version'], true);
checkCmd('npm', isWindows ? 'npm.cmd' : 'npm', ['--version'], true);

const rustcBin = resolveBin(`rustc${exe}`, [join(cargoBin, `rustc${exe}`)]);
const cargoBinPath = resolveBin(`cargo${exe}`, [join(cargoBin, `cargo${exe}`)]);
const rustupBin = resolveBin(`rustup${exe}`, [join(cargoBin, `rustup${exe}`)]);

checkCmd('Rust (rustc)', rustcBin, ['--version'], true);
checkCmd('Cargo', cargoBinPath, ['--version'], true);

// Android araçları
const fallbackJava = isWindows
  ? firstExisting([join(localAppData, 'Android', 'OpenJDK', 'jdk-21.0.13.0.2+1', 'bin', 'java.exe')])
  : process.env.JAVA_HOME
    ? join(process.env.JAVA_HOME, 'bin', 'java')
    : '';
const fallbackAndroidHome = isWindows
  ? firstExisting([join(localAppData, 'Android', 'Sdk')])
  : firstExisting([join(home, 'Android', 'Sdk')]);
const androidHome = process.env.ANDROID_HOME || fallbackAndroidHome;
const androidNdkHome = process.env.ANDROID_NDK_HOME || '';
const fallbackAdb = androidHome
  ? firstExisting([join(androidHome, 'platform-tools', `adb${exe}`)])
  : '';

checkCmd('Java (Android)', fallbackJava || 'java', ['-version'], false);
checkCmd('ADB (cihaz testi)', fallbackAdb || 'adb', ['version'], false);
report('ANDROID_HOME', Boolean(androidHome && existsSync(androidHome)), androidHome || '', false);
report('ANDROID_NDK_HOME', Boolean(androidNdkHome && existsSync(androidNdkHome)), androidNdkHome || '', false);

// Linux Fedora masaüstü paketleme ve çapraz derleme kontrolleri
const missingDnfPackages = [];
if (isLinux) {
  console.log('\nLinux (Fedora) paketleme kontrolleri:');
  const hasPkgConfig = checkCmd('pkg-config', 'pkg-config', ['--version'], true);
  if (!hasPkgConfig) {
    missingDnfPackages.push('pkgconf-pkg-config');
  }

  const pkgChecks = [
    ['webkit2gtk-4.1', 'webkit2gtk4.1-devel'],
    ['gtk+-3.0', 'gtk3-devel'],
    ['librsvg-2.0', 'librsvg2-devel'],
    ['openssl', 'openssl-devel'],
    ['dbus-1', 'dbus-devel'],
  ];
  for (const [pcName, dnfPkg] of pkgChecks) {
    const res = hasPkgConfig ? run('pkg-config', ['--modversion', pcName]) : { ok: false, output: '' };
    const ok = report(`pkg-config (${pcName})`, res.ok, res.ok ? res.output : '', true);
    if (!ok) {
      missingDnfPackages.push(dnfPkg);
    }
  }

  const hasRpmBuild = checkCmd('rpmbuild', 'rpmbuild', ['--version'], true);
  if (!hasRpmBuild) {
    missingDnfPackages.push('rpm-build');
  }

  const linuxdeploy = run('linuxdeploy', ['--version']);
  const appimagetool = run('appimagetool', ['--version']);
  const hasAppImageTool = linuxdeploy.ok || appimagetool.ok;
  report(
    'AppImage aracı (linuxdeploy/appimagetool)',
    hasAppImageTool,
    linuxdeploy.ok ? 'linuxdeploy' : appimagetool.ok ? 'appimagetool' : '',
    false,
  );

  console.log('\nLinux üzerinden Windows çapraz derleme kontrolleri:');
  const hasCargoXwin = run(cargoBinPath, ['xwin', '--version']).ok || run(resolveBin('cargo-xwin', [join(cargoBin, 'cargo-xwin')]), ['--version']).ok;
  report('cargo-xwin', hasCargoXwin, hasCargoXwin ? 'kurulu' : '', false);
  checkCmd('makensis (NSIS)', 'makensis', ['-VERSION'], false);
}

// Rust hedefleri (Android & Windows çapraz derleme)
const targetsRes = run(rustupBin, ['target', 'list', '--installed']);
const installedTargets = new Set(
  targetsRes.ok
    ? targetsRes.stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    : [],
);
const wantedTargets = isLinux
  ? ['aarch64-linux-android', 'armv7-linux-androideabi', 'x86_64-pc-windows-msvc']
  : ['aarch64-linux-android', 'armv7-linux-androideabi'];

if (isLinux || !isWindows || installedTargets.size > 0) {
  console.log('\nRust derleme hedefleri (rustup target):');
  for (const target of wantedTargets) {
    report(`target ${target}`, installedTargets.has(target), installedTargets.has(target) ? 'kurulu' : '', false);
  }
}

console.log('\nÖneriler:');
if (isLinux && missingDnfPackages.length > 0) {
  const recommended = [
    'webkit2gtk4.1-devel',
    'gtk3-devel',
    'librsvg2-devel',
    'libappindicator-gtk3-devel',
    'openssl-devel',
    'dbus-devel',
    'rpm-build',
    'gcc',
    'gcc-c++',
    'pkgconf-pkg-config',
  ];
  console.log(`- Fedora eksik paketler için:\n  sudo dnf install -y ${recommended.join(' ')}`);
}
if (isLinux) {
  console.log('- Fedora RPM/AppImage derleme: ./scripts/build-linux-fedora.sh [--appimage]');
  console.log('- Linux\'tan Windows NSIS derleme: ./scripts/build-windows-from-linux.sh (cargo-xwin + nsis + x86_64-pc-windows-msvc gerekir)');
}
if (isWindows) {
  console.log('- Windows NSIS kurulum paketi: pwsh ./scripts/build-windows-setup.ps1 (MSVC C++ Build Tools + Windows SDK + WebView2 gerekir)');
}
console.log('- Android APK derleme: ./scripts/build-android-apk.sh (ANDROID_HOME, ANDROID_NDK_HOME, JAVA_HOME + arm64/armv7 Rust hedefleri gerekir)');
console.log('- Ayrıntılı Tauri kontrolü: npx tauri info');

process.exitCode = soft ? 0 : missingRequired ? 1 : 0;
