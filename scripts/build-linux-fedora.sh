#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

BUILD_APPIMAGE=0
for arg in "$@"; do
  case "$arg" in
    --appimage)
      BUILD_APPIMAGE=1
      ;;
    -h|--help)
      echo "Kullanım: ./scripts/build-linux-fedora.sh [--appimage]"
      echo "  --appimage  RPM ile birlikte AppImage paketini de üretir."
      exit 0
      ;;
    *)
      echo "Bilinmeyen argüman: $arg" >&2
      echo "Kullanım: ./scripts/build-linux-fedora.sh [--appimage]" >&2
      exit 1
      ;;
  esac
done

DNF_CMD="sudo dnf install -y webkit2gtk4.1-devel gtk3-devel librsvg2-devel libappindicator-gtk3-devel openssl-devel dbus-devel rpm-build gcc gcc-c++ pkgconf-pkg-config"

missing_deps=()
if ! command -v pkg-config >/dev/null 2>&1; then
  missing_deps+=("pkg-config")
else
  for pc in webkit2gtk-4.1 gtk+-3.0 librsvg-2.0 dbus-1; do
    if ! pkg-config --exists "$pc"; then
      missing_deps+=("$pc")
    fi
  done
fi

if ! command -v rpmbuild >/dev/null 2>&1; then
  missing_deps+=("rpmbuild")
fi

if (( ${#missing_deps[@]} > 0 )); then
  echo "HATA: Eksik Fedora Tauri derleme bağımlılıkları: ${missing_deps[*]}" >&2
  echo "Kurmak için aşağıdaki komutu çalıştırın:" >&2
  echo "  $DNF_CMD" >&2
  exit 1
fi

if (( BUILD_APPIMAGE == 1 )); then
  echo "==> Linux RPM ve AppImage paketleri derleniyor..."
  npm run desktop:build:linux
else
  echo "==> Linux RPM paketi derleniyor..."
  npm run desktop:build:rpm
fi

RELEASE_DIR="$ROOT_DIR/dist-releases"
SETUP_APPS_DIR="$ROOT_DIR/setup apps"
mkdir -p "$RELEASE_DIR" "$SETUP_APPS_DIR"

copied=0
shopt -s nullglob
for rpm in "$ROOT_DIR"/src-tauri/target/release/bundle/rpm/*.rpm; do
  cp -f "$rpm" "$RELEASE_DIR/"
  cp -f "$rpm" "$SETUP_APPS_DIR/"
  echo "Kopyalandı: dist-releases/$(basename "$rpm") ve setup apps/$(basename "$rpm")"
  copied=$((copied + 1))
done
for appimage in "$ROOT_DIR"/src-tauri/target/release/bundle/appimage/*.AppImage; do
  cp -f "$appimage" "$RELEASE_DIR/"
  cp -f "$appimage" "$SETUP_APPS_DIR/"
  echo "Kopyalandı: dist-releases/$(basename "$appimage") ve setup apps/$(basename "$appimage")"
  copied=$((copied + 1))
done
shopt -u nullglob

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
if (( copied == 0 )); then
  echo "UYARI: Beklenen .rpm/.AppImage çıktısı bulunamadı." >&2
  exit 1
fi
