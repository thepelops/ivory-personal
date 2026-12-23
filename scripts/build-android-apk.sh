#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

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

for target in aarch64-linux-android armv7-linux-androideabi; do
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
  echo "     rustup target add aarch64-linux-android armv7-linux-androideabi" >&2
  exit 1
fi

echo "==> Android APK derleniyor (npm run android:build)..."
npm run android:build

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

copied=0
if [[ -d "$APK_ROOT" ]]; then
  while IFS= read -r -d '' apk; do
    cp -f "$apk" "$RELEASE_DIR/"
    echo "Kopyalandı: dist-releases/$(basename "$apk")"
    if [[ "$(basename "$apk")" == *universal* ]]; then
      if [[ -n "$KEYSTORE_PROPS" && -f "$KEYSTORE_PROPS" && -n "$APKSIGNER" ]]; then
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
          --out "$SETUP_APPS_DIR/Ivory Personal Android.apk" \
          "$apk"
        cp -f "$SETUP_APPS_DIR/Ivory Personal Android.apk" "$RELEASE_DIR/Ivory Personal Android.apk"
        echo "İmzalandı ve kopyalandı: setup apps/Ivory Personal Android.apk ve dist-releases/Ivory Personal Android.apk"
      else
        cp -f "$apk" "$SETUP_APPS_DIR/Ivory Personal Android.apk"
        echo "Kopyalandı (imzasız): setup apps/Ivory Personal Android.apk"
      fi
    fi
    copied=$((copied + 1))
  done < <(find "$APK_ROOT" -type f -name '*.apk' -print0)
fi

if (( copied == 0 )); then
  echo "HATA: $APK_ROOT altında üretilen APK bulunamadı." >&2
  exit 1
fi
