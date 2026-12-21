#!/usr/bin/env bash
# Puts the JavaScript of the checkout into a cached native release build of the Valora app.
# It runs the same bundle and Hermes commands as the Gradle task createBundleReleaseJsAndAssets
# (BundleHermesCTask of the React Native Gradle plugin), with the same absolute paths.
# It fails when the bundle assets differ from the cached build, because those are Android
# resources and need a full build. The androidTest APK does not contain JavaScript.
set -euo pipefail

root=$(cd "$(dirname "$0")/../../apps/valora" && pwd)
cd "$root"
build=$root/android/app/build
apk=$build/outputs/apk/release/app-release.apk
bundle=$build/generated/assets/createBundleReleaseJsAndAssets/index.android.bundle
res=$build/generated/res/createBundleReleaseJsAndAssets
cached_res=$(mktemp -d)/res
work=$(mktemp -d)

mv "$res" "$cached_res"
mkdir -p "$(dirname "$bundle")" "$res" "$build/intermediates/sourcemaps/react/release"

entry=$(node -e "require('expo/scripts/resolveAppEntry')" "$root" android absolute | tail -n 1)
cli=$(node --print "require.resolve('@expo/cli', { paths: [require.resolve('expo/package.json')] })")
# React Native 0.83 ships hermesc in the hermes-compiler package
hermesc_dir=$(dirname "$(node --print "require.resolve('hermes-compiler/package.json', { paths: [require.resolve('react-native/package.json')] })")")
node "$cli" export:embed --platform android --dev false --reset-cache \
  --entry-file "$entry" \
  --bundle-output "$bundle" \
  --assets-dest "$res" \
  --sourcemap-output "$build/intermediates/sourcemaps/react/release/index.android.bundle.packager.map" \
  --minify false --verbose
"$hermesc_dir/hermesc/linux64-bin/hermesc" -w -emit-binary -max-diagnostic-width=80 \
  -out "$bundle.hbc" "$bundle" -O -output-source-map
mv "$bundle.hbc" "$bundle"

if ! diff -r "$cached_res" "$res"; then
  echo "The bundle assets differ from the cached build"
  exit 1
fi

# Replace the bundle. The APK stores it uncompressed (enableBundleCompression is false).
mkdir -p "$work/assets"
cp "$bundle" "$work/assets/index.android.bundle"
(cd "$work" && zip -0 -X "$apk" assets/index.android.bundle)

build_tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -n 1)
"$build_tools/zipalign" -f -P 16 4 "$apk" "$work/aligned.apk"
# Same public debug keystore and signature scheme (v2 only) as the Gradle release build
"$build_tools/apksigner" sign --ks android/app/debug.keystore --ks-pass pass:android \
  --ks-key-alias androiddebugkey --key-pass pass:android \
  --v1-signing-enabled false --v2-signing-enabled true --v3-signing-enabled false --v4-signing-enabled false \
  --out "$apk" "$work/aligned.apk"
"$build_tools/apksigner" verify "$apk"

# The APK must contain exactly the new bundle
unzip -p "$apk" assets/index.android.bundle | cmp - "$bundle"
echo "Reused the native build with bundle $(sha256sum "$bundle" | cut -d' ' -f1)"
