#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

BUILD_APPIMAGE=0
FAST_BUILD=0
for arg in "$@"; do
  case "$arg" in
    --appimage)
      BUILD_APPIMAGE=1
      ;;
    --fast)
      FAST_BUILD=1
      ;;
    -h|--help)
      echo "Kullanım: ./scripts/build-linux-fedora.sh [--appimage] [--fast]"
      echo "  --appimage  RPM ile birlikte AppImage paketini de üretir."
      echo "  --fast      Yerel hızlı test profili (release-fast) kullanır; çıktıları dist-releases/fast/ altına yazar ve resmi yayın dosyalarına dokunmaz."
      exit 0
      ;;
    *)
      echo "Bilinmeyen argüman: $arg" >&2
      echo "Kullanım: ./scripts/build-linux-fedora.sh [--appimage] [--fast]" >&2
      exit 1
      ;;
  esac
done

DNF_CMD="sudo dnf install -y webkit2gtk4.1-devel gtk3-devel librsvg2-devel libappindicator-gtk3-devel openssl-devel dbus-devel rpm-build gcc gcc-c++ pkgconf-pkg-config"

missing_deps=()
if ! command -v pkg-config >/dev/null 2>&1; then
  missing_deps+=("pkg-config")
else
  for pc in webkit2gtk-4.1 gtk+-3.0 librsvg-2.0 dbus-1 openssl; do
    if ! pkg-config --exists "$pc"; then
      missing_deps+=("$pc")
    fi
  done
fi

if ! command -v rpmbuild >/dev/null 2>&1; then
  missing_deps+=("rpmbuild")
fi

if (( BUILD_APPIMAGE == 1 )); then
  if [[ "${APPIMAGE_EXTRACT_AND_RUN:-0}" != "1" ]] && ! command -v fusermount3 >/dev/null 2>&1 && ! command -v fusermount >/dev/null 2>&1; then
    missing_deps+=("fuse3/fusermount (veya APPIMAGE_EXTRACT_AND_RUN=1)")
  fi
  has_linuxdeploy=0
  if command -v linuxdeploy >/dev/null 2>&1 || command -v appimagetool >/dev/null 2>&1; then
    has_linuxdeploy=1
  elif compgen -G "$HOME/.cache/tauri/linuxdeploy*" >/dev/null 2>&1; then
    has_linuxdeploy=1
  fi
  if (( has_linuxdeploy == 0 )) && ! command -v curl >/dev/null 2>&1; then
    missing_deps+=("linuxdeploy/appimagetool (veya curl)")
  fi
fi

if (( ${#missing_deps[@]} > 0 )); then
  echo "HATA: Eksik Fedora Tauri derleme bağımlılıkları: ${missing_deps[*]}" >&2
  echo "Kurmak için aşağıdaki komutu çalıştırın:" >&2
  echo "  $DNF_CMD" >&2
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

if (( FAST_BUILD == 1 )); then
  PROFILE="release-fast"
  TAURI_BIN="$ROOT_DIR/node_modules/.bin/tauri"
  if [[ ! -x "$TAURI_BIN" ]]; then
    echo "HATA: Yerel tauri CLI bulunamadı: $TAURI_BIN" >&2
    exit 1
  fi
  echo "==> Hızlı yerel test profili aktif (release-fast — resmi yayın için kullanmayın)."
  if (( BUILD_APPIMAGE == 1 )); then
    echo "==> Linux RPM ve AppImage test paketleri derleniyor (v${VERSION}, release-fast)..."
    "$TAURI_BIN" build --bundles rpm,appimage -- --profile release-fast
  else
    echo "==> Linux RPM test paketi derleniyor (v${VERSION}, release-fast)..."
    "$TAURI_BIN" build --bundles rpm -- --profile release-fast
  fi
  RELEASE_DIR="$ROOT_DIR/dist-releases/fast"
  SETUP_APPS_DIR=""
  mkdir -p "$RELEASE_DIR"
else
  PROFILE="release"
  if (( BUILD_APPIMAGE == 1 )); then
    echo "==> Linux RPM ve AppImage paketleri derleniyor (v${VERSION})..."
    npm run desktop:build:linux
  else
    echo "==> Linux RPM paketi derleniyor (v${VERSION})..."
    npm run desktop:build:rpm
  fi
  RELEASE_DIR="$ROOT_DIR/dist-releases"
  SETUP_APPS_DIR="$ROOT_DIR/setup apps"
  mkdir -p "$RELEASE_DIR" "$SETUP_APPS_DIR"
fi

RPM_BUNDLE_DIR="$ROOT_DIR/src-tauri/target/${PROFILE}/bundle/rpm"
APPIMAGE_BUNDLE_DIR="$ROOT_DIR/src-tauri/target/${PROFILE}/bundle/appimage"

rpm_copied=0
appimage_copied=0
shopt -s nullglob
rpm_matches=("$RPM_BUNDLE_DIR"/*-"${VERSION}"-*.rpm)
appimage_matches=()
if (( BUILD_APPIMAGE == 1 )); then
  appimage_matches=("$APPIMAGE_BUNDLE_DIR"/*_"${VERSION}"_*.AppImage)
fi
shopt -u nullglob

if (( ${#rpm_matches[@]} > 1 )); then
  echo "HATA: v${VERSION} sürümü için birden fazla RPM dosyası bulundu; belirsizlik nedeniyle durduruldu:" >&2
  printf '  - %s\n' "${rpm_matches[@]}" >&2
  exit 1
fi

if (( BUILD_APPIMAGE == 1 && ${#appimage_matches[@]} > 1 )); then
  echo "HATA: v${VERSION} sürümü için birden fazla AppImage dosyası bulundu; belirsizlik nedeniyle durduruldu:" >&2
  printf '  - %s\n' "${appimage_matches[@]}" >&2
  exit 1
fi

if (( ${#rpm_matches[@]} == 1 )); then
  rpm="${rpm_matches[0]}"
  cp -f "$rpm" "$RELEASE_DIR/"
  if [[ -n "$SETUP_APPS_DIR" ]]; then
    cp -f "$rpm" "$SETUP_APPS_DIR/"
    echo "Kopyalandı (v${VERSION}): dist-releases/$(basename "$rpm") ve setup apps/$(basename "$rpm")"
  else
    echo "Kopyalandı (v${VERSION}, release-fast): dist-releases/fast/$(basename "$rpm")"
  fi
  rpm_copied=1
fi
if (( BUILD_APPIMAGE == 1 && ${#appimage_matches[@]} == 1 )); then
  appimage="${appimage_matches[0]}"
  cp -f "$appimage" "$RELEASE_DIR/"
  if [[ -n "$SETUP_APPS_DIR" ]]; then
    cp -f "$appimage" "$SETUP_APPS_DIR/"
    echo "Kopyalandı (v${VERSION}): dist-releases/$(basename "$appimage") ve setup apps/$(basename "$appimage")"
  else
    echo "Kopyalandı (v${VERSION}, release-fast): dist-releases/fast/$(basename "$appimage")"
  fi
  appimage_copied=1
fi

if (( FAST_BUILD == 1 )); then
  if (( rpm_copied == 0 )); then
    echo "HATA: v${VERSION} sürümüyle eşleşen .rpm çıktısı bulunamadı: $RPM_BUNDLE_DIR/*-${VERSION}-*.rpm" >&2
    exit 1
  fi
  if (( BUILD_APPIMAGE == 1 && appimage_copied == 0 )); then
    echo "HATA: v${VERSION} sürümüyle eşleşen .AppImage çıktısı bulunamadı: $APPIMAGE_BUNDLE_DIR/*_${VERSION}_*.AppImage" >&2
    exit 1
  fi
  echo "Tamamlandı (release-fast). İkili: src-tauri/target/release-fast/ivory-personal"
  exit 0
fi

KDE_INSTALLER="$RELEASE_DIR/install-kde-user.sh"
cat > "$KDE_INSTALLER" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

BIN_SRC="$ROOT_DIR/src-tauri/target/release/ivory-personal"
if [[ ! -f "$BIN_SRC" && -f "$SCRIPT_DIR/ivory-personal" ]]; then
  BIN_SRC="$SCRIPT_DIR/ivory-personal"
fi

ICON_DIR="$ROOT_DIR/src-tauri/icons"
ICON_FALLBACK="$SCRIPT_DIR/ivory-personal.png"

if [[ ! -f "$BIN_SRC" ]]; then
  echo "HATA: Derlenmiş ikili bulunamadı: $BIN_SRC" >&2
  echo "Önce './scripts/build-linux-fedora.sh' çalıştırın." >&2
  exit 1
fi

if [[ ! -f "$ICON_DIR/128x128.png" && ! -f "$ICON_FALLBACK" ]]; then
  echo "HATA: Simge dosyası bulunamadı: $ICON_DIR" >&2
  exit 1
fi

BIN_DEST="$HOME/.local/bin/ivory-personal"
HICOLOR_DIR="$HOME/.local/share/icons/hicolor"
DESKTOP_DIR="$HOME/.local/share/applications"
DESKTOP_DEST="$DESKTOP_DIR/ivory-personal.desktop"

mkdir -p "$HOME/.local/bin" "$HICOLOR_DIR" "$DESKTOP_DIR"

install -m 755 "$BIN_SRC" "$BIN_DEST"

installed_icons=()
install_icon_size() {
  local size="$1"
  local src_file="$2"
  if [[ -f "$src_file" ]]; then
    mkdir -p "$HICOLOR_DIR/${size}/apps"
    install -m 644 "$src_file" "$HICOLOR_DIR/${size}/apps/ivory-personal.png"
    installed_icons+=("$HICOLOR_DIR/${size}/apps/ivory-personal.png")
  fi
}

install_icon_size "32x32" "$ICON_DIR/32x32.png"
install_icon_size "64x64" "$ICON_DIR/64x64.png"
install_icon_size "128x128" "$ICON_DIR/128x128.png"
install_icon_size "256x256" "$ICON_DIR/128x128@2x.png"
install_icon_size "512x512" "$ICON_DIR/icon.png"

if [[ -f "$ICON_DIR/128x128@2x.png" ]]; then
  install -m 644 "$ICON_DIR/128x128@2x.png" "$HOME/.local/share/icons/ivory-personal.png"
elif [[ -f "$ICON_FALLBACK" ]]; then
  mkdir -p "$HICOLOR_DIR/128x128/apps"
  install -m 644 "$ICON_FALLBACK" "$HICOLOR_DIR/128x128/apps/ivory-personal.png"
  installed_icons+=("$HICOLOR_DIR/128x128/apps/ivory-personal.png")
fi

cat > "$DESKTOP_DEST" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Ivory Personal
Comment=Kişisel not, çizim ve ödeme takip çalışma alanı
Exec=$BIN_DEST
Icon=ivory-personal
Terminal=false
Categories=Office;Utility;
StartupWMClass=ivory-personal
DESKTOP

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t "$HICOLOR_DIR" >/dev/null 2>&1 || true
fi
if command -v kbuildsycoca6 >/dev/null 2>&1; then
  kbuildsycoca6 >/dev/null 2>&1 || true
fi

echo "Ivory Personal kullanıcı alanına kuruldu (root gerektirmez):"
echo "  İkili:    $BIN_DEST"
echo "  Simgeler: ${#installed_icons[@]} boyut ($HICOLOR_DIR)"
echo "  Kısayol:  $DESKTOP_DEST"
EOF
chmod +x "$KDE_INSTALLER"
cp -f "$KDE_INSTALLER" "$SETUP_APPS_DIR/install-kde-user.sh"

echo "Oluşturuldu: dist-releases/install-kde-user.sh ve setup apps/install-kde-user.sh (root gerektirmeyen KDE Plasma kurulum betiği)"
if (( rpm_copied == 0 )); then
  echo "HATA: v${VERSION} sürümüyle eşleşen .rpm çıktısı bulunamadı: $RPM_BUNDLE_DIR/*-${VERSION}-*.rpm" >&2
  exit 1
fi
if (( BUILD_APPIMAGE == 1 && appimage_copied == 0 )); then
  echo "HATA: v${VERSION} sürümüyle eşleşen .AppImage çıktısı bulunamadı: $APPIMAGE_BUNDLE_DIR/*_${VERSION}_*.AppImage" >&2
  exit 1
fi
