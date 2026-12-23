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

if (( ${#missing[@]} > 0 )); then
  echo "HATA: Linux üzerinden Windows NSIS çapraz derleme gereksinimleri eksik: ${missing[*]}" >&2
  echo "Kurulum komutları:" >&2
  echo "  cargo install --locked cargo-xwin" >&2
  echo "  sudo dnf install -y mingw32-nsis   # veya dağıtımınızın nsis paketi (makensis)" >&2
  echo "  rustup target add x86_64-pc-windows-msvc" >&2
  exit 1
fi

echo "==> Linux üzerinden Windows x86_64 NSIS paketi derleniyor..."
"$ROOT_DIR/node_modules/.bin/tauri" build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis

RELEASE_DIR="$ROOT_DIR/dist-releases"
SETUP_APPS_DIR="$ROOT_DIR/setup apps"
mkdir -p "$RELEASE_DIR" "$SETUP_APPS_DIR"

copied=0
shopt -s nullglob
for installer in "$ROOT_DIR"/src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*-setup.exe; do
  cp -f "$installer" "$RELEASE_DIR/"
  cp -f "$installer" "$SETUP_APPS_DIR/Ivory Personal Setup.exe"
  echo "Kopyalandı: dist-releases/$(basename "$installer") ve setup apps/Ivory Personal Setup.exe"
  copied=$((copied + 1))
done
shopt -u nullglob

if (( copied == 0 )); then
  echo "HATA: Üretilen *-setup.exe bulunamadı." >&2
  exit 1
fi
