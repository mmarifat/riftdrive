#!/bin/zsh
# Builds the head unit app and leaves it at release/riftdrive.apk
set -e
cd "${0:A:h}/.."
export JAVA_HOME="${JAVA_HOME_21:-/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
bun run build
bunx cap sync android
(cd android && ./gradlew assembleRelease --quiet)
mkdir -p release
cp android/app/build/outputs/apk/release/app-release.apk release/riftdrive.apk
echo "Built release/riftdrive.apk"
