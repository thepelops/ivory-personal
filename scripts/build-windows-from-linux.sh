#!/usr/bin/env bash
set -euo pipefail

export LC_ALL=C.UTF-8
export LANG=C.UTF-8
export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"
# Fallback for llvm-ar / llvm-lib / llvm-rc if Android NDK is installed without system llvm package
if ! command -v llvm-ar >/dev/null 2>&1 && [[ -d "$HOME/Android/Sdk/ndk" ]]; then
  NDK_LLVM_BIN="$(find "$HOME/Android/Sdk/ndk" -maxdepth 6 -path '*/toolchains/llvm/prebuilt/linux-x86_64/bin' -type d 2>/dev/null | sort -V | tail -n 1 || true)"
  if [[ -n "$NDK_LLVM_BIN" && -x "$NDK_LLVM_BIN/llvm-ar" ]]; then
    export PATH="$PATH:$NDK_LLVM_BIN"
    export AR_x86_64_pc_windows_msvc="$NDK_LLVM_BIN/llvm-ar"
  fi
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

missing=()
if ! (cargo xwin --version >/dev/null 2>&1 || command -v cargo-xwin >/dev/null 2>&1); then
  missing+=("cargo-xwin")
fi

if ! command -v makensis >/dev/null 2>&1; then
  missing+=("makensis")
fi

if ! command -v rustup >/dev/null 2>&1 || ! rustup target list --installed | grep -qx 'x86_64-pc-windows-msvc'; then
  missing+=("rustup-target:x86_64-pc-windows-msvc")
fi

if [[ ! -x "$ROOT_DIR/node_modules/.bin/tauri" ]]; then
  missing+=("node_modules/.bin/tauri (önce 'npm install' çalıştırın)")
fi

if (( ${#missing[@]} > 0 )); then
  echo "HATA: Linux üzerinden Windows NSIS çapraz derleme gereksinimleri eksik: ${missing[*]}" >&2
  echo "Kurulum komutları:" >&2
  echo "  cargo install --locked cargo-xwin" >&2
  echo "  sudo dnf install -y mingw32-nsis   # veya dağıtımınızın nsis paketi (makensis)" >&2
  echo "  rustup target add x86_64-pc-windows-msvc" >&2
  exit 1
fi

VERSION="$(node -e '
const fs = require("node:fs");
const semverRe = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const tauri = JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json", "utf8"));
const cargoLines = fs.readFileSync("src-tauri/Cargo.toml", "utf8").split(/\r?\n/);
let inPkg = false, cargoVer = "";
for (const line of cargoLines) {
  const t = line.trim();
  if (t.startsWith("[")) { inPkg = t === "[package]"; continue; }
  if (inPkg) { const m = t.match(/^version\s*=\s*"([^"]+)"/); if (m) { cargoVer = m[1].trim(); break; } }
}
const pkgVer = typeof pkg.version === "string" ? pkg.version.trim() : "";
const tauriVer = typeof tauri.version === "string" ? tauri.version.trim() : "";
const entries = [["package.json", pkgVer], ["src-tauri/tauri.conf.json", tauriVer], ["src-tauri/Cargo.toml", cargoVer]];
for (const [f, v] of entries) {
  if (!v || v === "undefined" || !semverRe.test(v)) {
    console.error(`HATA: ${f} içinden geçerli semver sürüm okunamadı: "${v}"`);
    process.exit(1);
  }
}
if (pkgVer !== tauriVer || pkgVer !== cargoVer) {
  console.error("HATA: Sürüm uyumsuzluğu:\n" + entries.map(([f, v]) => `  - ${f}: ${v}`).join("\n"));
  process.exit(1);
}
process.stdout.write(pkgVer);
')"
if [[ -z "$VERSION" ]]; then
  echo "HATA: Sürüm numarası doğrulanamadı." >&2
  exit 1
fi

echo "==> Linux üzerinden Windows x86_64 NSIS paketi derleniyor (v${VERSION})..."
"$ROOT_DIR/node_modules/.bin/tauri" build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis

RELEASE_DIR="$ROOT_DIR/dist-releases"
SETUP_APPS_DIR="$ROOT_DIR/setup apps"
NSIS_BUNDLE_DIR="$ROOT_DIR/src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis"
mkdir -p "$RELEASE_DIR" "$SETUP_APPS_DIR"

shopt -s nullglob
matches=("$NSIS_BUNDLE_DIR"/*_"${VERSION}"_*-setup.exe)
shopt -u nullglob

if (( ${#matches[@]} == 0 )); then
  echo "HATA: v${VERSION} sürümüyle eşleşen NSIS kurulum dosyası bulunamadı: $NSIS_BUNDLE_DIR/*_${VERSION}_*-setup.exe" >&2
  exit 1
fi

if (( ${#matches[@]} > 1 )); then
  echo "HATA: v${VERSION} sürümü için birden fazla NSIS kurulum dosyası bulundu; belirsizlik nedeniyle durduruldu:" >&2
  printf '  - %s\n' "${matches[@]}" >&2
  exit 1
fi

installer="${matches[0]}"
installer_name="$(basename "$installer")"
versioned_release="$RELEASE_DIR/$installer_name"
versioned_setup="$SETUP_APPS_DIR/$installer_name"
latest_setup="$SETUP_APPS_DIR/Ivory Personal Setup.exe"
cp -f "$installer" "$versioned_release"
cp -f "$installer" "$versioned_setup"
cp -f "$installer" "$latest_setup"

if command -v sha256sum >/dev/null 2>&1; then
  src_sha="$(sha256sum "$installer" | awk '{print $1}')"
  for out_file in "$versioned_release" "$versioned_setup" "$latest_setup"; do
    out_sha="$(sha256sum "$out_file" | awk '{print $1}')"
    if [[ "$src_sha" != "$out_sha" ]]; then
      echo "HATA: SHA-256 doğrulaması başarısız oldu: $out_file" >&2
      exit 1
    fi
  done
  echo "Doğrulandı (sha256): $src_sha"
fi

echo "Kopyalandı (v${VERSION}): dist-releases/${installer_name}, setup apps/${installer_name} ve setup apps/Ivory Personal Setup.exe"
