#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

ARM64_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --arm64-only)
      ARM64_ONLY=1
      ;;
    -h|--help)
      echo "Kullanım: ./scripts/build-android-apk.sh [--arm64-only]"
      echo "  --arm64-only  Yalnızca 64-bit (aarch64) test APK derler ve imzalar."
      exit 0
      ;;
    *)
      echo "Bilinmeyen argüman: $arg" >&2
      echo "Kullanım: ./scripts/build-android-apk.sh [--arm64-only]" >&2
      exit 1
      ;;
  esac
done

missing=()
if [[ -z "${ANDROID_HOME:-}" || ! -d "${ANDROID_HOME}" ]]; then
  missing+=("ANDROID_HOME")
fi
if [[ -z "${ANDROID_NDK_HOME:-}" || ! -d "${ANDROID_NDK_HOME}" ]]; then
  missing+=("ANDROID_NDK_HOME")
fi
if [[ -z "${JAVA_HOME:-}" || ! -d "${JAVA_HOME}" ]]; then
  missing+=("JAVA_HOME")
fi

installed_targets=""
if command -v rustup >/dev/null 2>&1; then
  installed_targets="$(rustup target list --installed)"
fi

if (( ARM64_ONLY == 1 )); then
  required_targets=(aarch64-linux-android)
else
  required_targets=(aarch64-linux-android armv7-linux-androideabi)
fi

for target in "${required_targets[@]}"; do
  if ! grep -qx "$target" <<<"$installed_targets"; then
    missing+=("rustup-target:$target")
  fi
done

if (( ${#missing[@]} > 0 )); then
  echo "HATA: Android APK derleme gereksinimleri eksik: ${missing[*]}" >&2
  echo "Kurulum adımları:" >&2
  echo "  1. OpenJDK 21 kurun ve JAVA_HOME ortam değişkenini tanımlayın." >&2
  echo "  2. Android SDK 35 + NDK 27.2 kurun, ANDROID_HOME ve ANDROID_NDK_HOME değişkenlerini tanımlayın." >&2
  echo "  3. Rust Android hedeflerini ekleyin:" >&2
  echo "     rustup target add ${required_targets[*]}" >&2
  exit 1
fi

BUILD_MARKER="$(mktemp)"
trap 'rm -f "$BUILD_MARKER"' EXIT
touch "$BUILD_MARKER"

if (( ARM64_ONLY == 1 )); then
  echo "==> Android arm64 test APK derleniyor (npm run android:build:arm64)..."
  npm run android:build:arm64
else
  echo "==> Android APK derleniyor (npm run android:build)..."
  npm run android:build
fi

RELEASE_DIR="$ROOT_DIR/dist-releases"
SETUP_APPS_DIR="$ROOT_DIR/setup apps"
mkdir -p "$RELEASE_DIR" "$SETUP_APPS_DIR"

APK_ROOT="$ROOT_DIR/src-tauri/gen/android/app/build/outputs/apk"
KEYSTORE_PROPS=""
for candidate in \
  "${IVORY_KEYSTORE_PROPS:-}" \
  "$HOME/.android/ivory-personal-signing/keystore.properties" \
  "$ROOT_DIR/src-tauri/gen/android/keystore.properties"; do
  if [[ -n "$candidate" && -f "$candidate" ]]; then
    KEYSTORE_PROPS="$candidate"
    break
  fi
done
APKSIGNER=""
if [[ -d "${ANDROID_HOME}/build-tools" ]]; then
  APKSIGNER="$(find "${ANDROID_HOME}/build-tools" -maxdepth 2 -name apksigner -type f 2>/dev/null | sort -V | tail -n 1 || true)"
fi

sign_and_copy_apk() {
  local src_apk="$1"
  local out_name="$2"
  if [[ -n "$KEYSTORE_PROPS" && -f "$KEYSTORE_PROPS" && -n "$APKSIGNER" ]]; then
    local store_file store_pass key_alias key_pass
    store_file="$(grep '^storeFile=' "$KEYSTORE_PROPS" | cut -d= -f2-)"
    store_pass="$(grep '^storePassword=' "$KEYSTORE_PROPS" | cut -d= -f2-)"
    key_alias="$(grep '^keyAlias=' "$KEYSTORE_PROPS" | cut -d= -f2-)"
    key_pass="$(grep '^keyPassword=' "$KEYSTORE_PROPS" | cut -d= -f2-)"
    if [[ "$store_file" != /* ]]; then
      store_file="$(dirname "$KEYSTORE_PROPS")/$store_file"
    fi
    IVORY_KS_PASS="$store_pass" IVORY_KEY_PASS="$key_pass" "$APKSIGNER" sign \
      --ks "$store_file" \
      --ks-pass "env:IVORY_KS_PASS" \
      --ks-key-alias "$key_alias" \
      --key-pass "env:IVORY_KEY_PASS" \
      --out "$SETUP_APPS_DIR/$out_name" \
      "$src_apk"
    cp -f "$SETUP_APPS_DIR/$out_name" "$RELEASE_DIR/$out_name"
    echo "İmzalandı ve kopyalandı: setup apps/$out_name ve dist-releases/$out_name"
  else
    cp -f "$src_apk" "$SETUP_APPS_DIR/$out_name"
    echo "Kopyalandı (imzasız): setup apps/$out_name"
  fi
}

copied=0
fresh_apks=()
if [[ -d "$APK_ROOT" ]]; then
  while IFS= read -r -d '' apk; do
    fresh_apks+=("$apk")
  done < <(find "$APK_ROOT" -type f -name '*.apk' -newer "$BUILD_MARKER" -print0 | sort -z)
fi

if (( ${#fresh_apks[@]} == 0 )); then
  echo "HATA: $APK_ROOT altında bu derlemede üretilen yeni APK bulunamadı." >&2
  exit 1
fi

primary_apk=""
if (( ARM64_ONLY == 1 )); then
  for apk in "${fresh_apks[@]}"; do
    apk_base="$(basename "$apk")"
    if [[ "$apk_base" == *arm64* ]]; then
      primary_apk="$apk"
      break
    fi
  done
  if [[ -z "$primary_apk" ]]; then
    for apk in "${fresh_apks[@]}"; do
      apk_base="$(basename "$apk")"
      if [[ "$apk_base" == *universal* ]]; then
        primary_apk="$apk"
        break
      fi
    done
  fi
else
  for apk in "${fresh_apks[@]}"; do
    apk_base="$(basename "$apk")"
    if [[ "$apk_base" == *universal* ]]; then
      primary_apk="$apk"
      break
    fi
  done
fi

for apk in "${fresh_apks[@]}"; do
  apk_base="$(basename "$apk")"
  cp -f "$apk" "$RELEASE_DIR/"
  echo "Kopyalandı: dist-releases/$apk_base"
  copied=$((copied + 1))
done

if [[ -n "$primary_apk" ]]; then
  if (( ARM64_ONLY == 1 )); then
    sign_and_copy_apk "$primary_apk" "Ivory Personal Android arm64.apk"
  else
    sign_and_copy_apk "$primary_apk" "Ivory Personal Android.apk"
  fi
fi

if (( copied == 0 )); then
  echo "HATA: $APK_ROOT altında üretilen APK bulunamadı." >&2
  exit 1
fi
