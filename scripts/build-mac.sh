#!/bin/sh
# Gera dist/Swipeless.app e o instalador dist/Swipeless-<versão>-mac.dmg.
# Só precisa do uv (https://docs.astral.sh/uv/): ele monta, em build/env, um Python com
# PyInstaller, pywebview e pymobiledevice3 nas versões fixadas em requirements.txt.
# O app sai para a arquitetura deste Mac.
#
#   sh scripts/build-mac.sh 0.1.0
#
# Sem mais nada, assina só localmente (ad hoc): serve para testar.
# Para publicar, assine com Developer ID e notarize na Apple:
#
#   SIGN_ID="Developer ID Application" sh scripts/build-mac.sh 0.1.8
#
# Precisa (uma vez) do certificado "Developer ID Application" no Keychain e de um perfil
# do notarytool (padrão legroom-notary, o mesmo do Legroom; troque com NOTARY_PROFILE=<perfil>):
#   xcrun notarytool store-credentials <perfil> --apple-id <id> --team-id <time> --password <senha de app>
set -eu
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
VERSION="${1:-0.1.0}"
ENV="$ROOT/build/env"
SIGN_ID="${SIGN_ID:-}"
PROFILE="${NOTARY_PROFILE:-legroom-notary}"
ENT="$ROOT/scripts/entitlements.plist"
if [ -n "$SIGN_ID" ]; then
  set -- --codesign-identity "$SIGN_ID" --osx-entitlements-file "$ENT"
else
  set --
fi

uv venv -q --allow-existing --python 3.12 "$ENV"
uv pip sync -q --python "$ENV/bin/python" "$ROOT/requirements.txt"

# Swipeless does not use Pillow math. Keep GHSA-rr9w-vmjp-9cg9 out of the bundle.
rm -rf "$ROOT/build/pyinstaller" "$ROOT/dist"
"$ENV/bin/pyinstaller" --noconfirm --clean --log-level WARN --windowed \
  --name Swipeless \
  --icon "$ROOT/assets/Swipeless.icns" \
  --osx-bundle-identifier io.github.rafabittt.swipeless \
  --add-data "$ROOT/web:web" \
  --collect-submodules pymobiledevice3 \
  --exclude-module PIL.ImageMath --exclude-module PIL._imagingmath \
  --collect-data pymobiledevice3 \
  --workpath "$ROOT/build/pyinstaller" --distpath "$ROOT/dist" --specpath "$ROOT/build" \
  "$@" "$ROOT/app.py"

APP="$ROOT/dist/Swipeless.app"
PLIST="$APP/Contents/Info.plist"
plutil -replace CFBundleShortVersionString -string "$VERSION" "$PLIST"
plutil -replace CFBundleVersion -string "$VERSION" "$PLIST"
plutil -replace LSApplicationCategoryType -string public.app-category.utilities "$PLIST"
plutil -replace NSHumanReadableCopyright -string "MIT License" "$PLIST"
if [ -n "$SIGN_ID" ]; then
  # O PyInstaller já assinou cada biblioteca; o Info.plist mudou, então assina o pacote de novo.
  codesign --force --timestamp --options runtime --entitlements "$ENT" --sign "$SIGN_ID" "$APP"
  codesign --verify --deep --strict "$APP"
else
  # Teste local: assinatura ad hoc, exigida no Apple Silicon.
  codesign --force --deep --sign - "$APP"
fi

STAGE="$ROOT/build/dmg"
rm -rf "$STAGE" && mkdir -p "$STAGE"
ditto "$APP" "$STAGE/Swipeless.app"
ln -s /Applications "$STAGE/Applications"
DMG="$ROOT/dist/Swipeless-$VERSION-mac-$(uname -m).dmg"
hdiutil create -quiet -volname Swipeless -srcfolder "$STAGE" -ov -format UDZO "$DMG"
if [ -n "$SIGN_ID" ]; then
  codesign --sign "$SIGN_ID" --timestamp "$DMG"
  echo "Notarizando (alguns minutos)..."
  xcrun notarytool submit "$DMG" --keychain-profile "$PROFILE" --wait
  xcrun stapler staple "$DMG"
  xcrun stapler validate "$DMG"
  spctl -a -t open --context context:primary-signature -vv "$DMG"
fi
echo "Pronto: $APP"
echo "        $DMG"
