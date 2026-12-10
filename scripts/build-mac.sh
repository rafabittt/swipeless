#!/bin/sh
# Gera dist/Swipeless.app e o instalador dist/Swipeless-<versão>-mac.dmg.
# Só precisa do uv (https://docs.astral.sh/uv/): ele monta, em build/env, um Python com
# PyInstaller, pywebview e pymobiledevice3 nas versões fixadas em requirements.txt.
# O app sai para a arquitetura deste Mac.
#
#   sh scripts/build-mac.sh 0.1.0
set -eu
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
VERSION="${1:-0.1.0}"
ENV="$ROOT/build/env"

uv venv -q --allow-existing --python 3.12 "$ENV"
uv pip sync -q --python "$ENV/bin/python" "$ROOT/requirements.txt"

rm -rf "$ROOT/build/pyinstaller" "$ROOT/dist"
"$ENV/bin/pyinstaller" --noconfirm --clean --log-level WARN --windowed \
  --name Swipeless \
  --icon "$ROOT/assets/Swipeless.icns" \
  --osx-bundle-identifier io.github.rafabittt.swipeless \
  --add-data "$ROOT/web:web" \
  --collect-submodules pymobiledevice3 \
  --collect-data pymobiledevice3 \
  --workpath "$ROOT/build/pyinstaller" --distpath "$ROOT/dist" --specpath "$ROOT/build" \
  "$ROOT/app.py"

APP="$ROOT/dist/Swipeless.app"
PLIST="$APP/Contents/Info.plist"
plutil -replace CFBundleShortVersionString -string "$VERSION" "$PLIST"
plutil -replace CFBundleVersion -string "$VERSION" "$PLIST"
plutil -replace LSApplicationCategoryType -string public.app-category.utilities "$PLIST"
plutil -replace NSHumanReadableCopyright -string "MIT License" "$PLIST"
# Sem conta de desenvolvedor da Apple: assinatura local (ad hoc), exigida no Apple Silicon.
codesign --force --deep --sign - "$APP"

STAGE="$ROOT/build/dmg"
rm -rf "$STAGE" && mkdir -p "$STAGE"
ditto "$APP" "$STAGE/Swipeless.app"
ln -s /Applications "$STAGE/Applications"
DMG="$ROOT/dist/Swipeless-$VERSION-mac-$(uname -m).dmg"
hdiutil create -quiet -volname Swipeless -srcfolder "$STAGE" -ov -format UDZO "$DMG"
echo "Pronto: $APP"
echo "        $DMG"
