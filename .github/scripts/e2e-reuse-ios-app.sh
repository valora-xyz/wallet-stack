#!/usr/bin/env bash
# Puts the JavaScript of the checkout into a cached native simulator release build of the Valora app.
# It runs react-native-xcode.sh with the environment of the "Bundle React Native code and images"
# build phase and the hermesc of the cached build, with the same absolute paths.
set -euo pipefail

root=$(cd "$(dirname "$0")/../../apps/valora" && pwd)
cd "$root"
products=$root/ios/build/Build/Products/Release-iphonesimulator
app=$products/Valoradev.app

# Metro writes the bundle and all its assets again. Assets from outside apps/valora go to __* folders.
rm -rf "$app/main.jsbundle" "$app/assets" "$app"/__*

export CONFIGURATION=Release
export PLATFORM_NAME=iphonesimulator
export CONFIGURATION_BUILD_DIR=$products
export UNLOCALIZED_RESOURCES_FOLDER_PATH=Valoradev.app
export PROJECT_DIR=$root/ios
export PROJECT_ROOT=$PROJECT_DIR/..
export PODS_ROOT=$root/ios/Pods
export HERMES_CLI_PATH=$PODS_ROOT/hermes-engine/destroot/bin/hermesc
NODE_BINARY=$(command -v node)
ENTRY_FILE=$(node -e "require('expo/scripts/resolveAppEntry')" "$PROJECT_ROOT" ios absolute | tail -n 1)
CLI_PATH=$(node --print "require.resolve('@expo/cli', { paths: [require.resolve('expo/package.json')] })")
export NODE_BINARY ENTRY_FILE CLI_PATH
export BUNDLE_COMMAND=export:embed
[ -x "$HERMES_CLI_PATH" ]
bash "$(node --print "require('path').dirname(require.resolve('react-native/package.json')) + '/scripts/react-native-xcode.sh'")"

# The new bundle breaks the resource seal of the ad hoc signature, so sign the app again
codesign --force --sign - --preserve-metadata=identifier,entitlements,flags "$app"
codesign --verify --strict "$app"
echo "Reused the native build with bundle $(shasum -a 256 "$app/main.jsbundle" | cut -d' ' -f1)"
