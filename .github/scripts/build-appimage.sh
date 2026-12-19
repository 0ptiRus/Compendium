#!/usr/bin/env bash
# Build a thin AppImage from the Debian build (uses system GTK/WebKitGTK).
set -euo pipefail
package=$(realpath "${1:?Pass the Compendium amd64 .deb}")
output=$(realpath -m "${2:?Pass the destination AppImage}")
root=$(cd "$(dirname "$0")/../.." && pwd)
[[ $(dpkg-deb -f "$package" Package) == compendium ]]
[[ $(dpkg-deb -f "$package" Architecture) == amd64 ]]
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
cd "$stage"
appimagetool=appimagetool-x86_64.AppImage
curl -fsSL --retry 3 -o "$appimagetool" "https://github.com/AppImage/appimagetool/releases/download/1.9.1/$appimagetool"
printf '%s  %s\n' ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0 "$appimagetool" | sha256sum -c
curl -fsSL --retry 3 -o runtime-x86_64 https://github.com/AppImage/type2-runtime/releases/download/continuous/runtime-x86_64
printf '%s  %s\n' 617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46 runtime-x86_64 | sha256sum -c
chmod u+x "$appimagetool"
dpkg-deb -x "$package" unpacked
mkdir -p AppDir/usr/bin AppDir/usr/share/doc/compendium
install -m 755 unpacked/usr/bin/compendium AppDir/usr/bin/compendium
install -m 644 "$root/LICENSE" AppDir/usr/share/doc/compendium/LICENSE
install -m 644 "$root/src-tauri/icons/icon.png" AppDir/app.compendium.glossary.png
install -m 644 "$root/app.compendium.glossary.desktop" AppDir/app.compendium.glossary.desktop
printf '%s\n' '#!/bin/sh' 'exec "${APPDIR:?}/usr/bin/compendium" "$@"' >AppDir/AppRun
chmod 755 AppDir/AppRun
ARCH=x86_64 APPIMAGE_EXTRACT_AND_RUN=1 ./$appimagetool --runtime-file "$stage/runtime-x86_64" "$stage/AppDir" "$output"
