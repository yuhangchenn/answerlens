#!/bin/bash
set -euo pipefail
app_dir="$(cd "$(dirname "$0")/.." && pwd)"
cd "$app_dir"
case "${1:-}" in
  '') name="AnswerLens Test"; file_name="AnswerLens-Test"; port=18732; desktop=true; test_ui=1; applications=/Applications ;;
  --local) name="AnswerLens"; file_name="AnswerLens-Local"; port=18731; desktop=false; test_ui=0; applications="$HOME/Applications" ;;
  --release) name="AnswerLens"; file_name="answerlens-v"; port=18731; desktop=false; test_ui=0; applications=/Applications ;;
  *) echo "Usage: $0 [--local|--release]" >&2; exit 2 ;;
esac
version="$(bun -e 'console.log((await import("./package.json")).default.version)')"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
image="$stage/image"
bundle="$image/AnswerLens.app"
mkdir -p "$bundle/Contents/MacOS"
if [[ "$test_ui" == 0 ]]; then
  mkdir -p "$bundle/Contents/Resources"
  cp macos/local-reading-defaults.json "$bundle/Contents/Resources/LocalReadingDefaults.json"
fi
cp -R server "$stage/server"
cp -R shared "$stage/shared"
cp package.json "$stage/package.json"
VITE_ANSWERLENS_TEST="$test_ui" bun run vite build --outDir "$stage/dist"
bun build "$stage/server/cli.ts" --compile --define "ANSWERLENS_DESKTOP=$desktop" --outfile "$bundle/Contents/MacOS/answerlens"
swiftc -target arm64-apple-macos15.0 -module-cache-path "$stage/modules" -O macos/main.swift -o "$bundle/Contents/MacOS/AnswerLensDesktop"
/usr/bin/sed -e "s/@VERSION@/$version/g" -e "s/@APP_NAME@/$name/g" -e "s/@PORT@/$port/g" macos/Info.plist > "$bundle/Contents/Info.plist"
/usr/bin/codesign --force --sign - "$bundle/Contents/MacOS/answerlens"
/usr/bin/codesign --force --sign - "$bundle"
/usr/bin/codesign --verify --deep --strict "$bundle"
ln -s "$applications" "$image/Applications"
mkdir -p "$app_dir/dist-macos"
output="$app_dir/dist-macos/$file_name-$version-macOS-arm64.dmg"
if [[ "${1:-}" == --release ]]; then
  output="$app_dir/dist-macos/answerlens-v$version-macos-arm64.dmg"
fi
size_kb="$(du -sk "$image" | cut -f1)"
hdiutil create -ov -size "$((size_kb + 65536))k" -fs HFS+ -volname "$name" -srcfolder "$image" -format UDZO "$output"
hdiutil verify "$output"
