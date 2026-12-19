#!/usr/bin/env bash
# Bygger PokéScalperGang.apk utan Gradle: javac + aapt2 + d8 + apksigner
# direkt ur Android SDK. Kräver JDK 17+ och Android SDK med
# platforms;android-34 + build-tools;34.0.0.
#
#   JAVA_HOME=... ANDROID_HOME=... android/build-apk.sh [utfil.apk]
#
# Signeras med en lokal debug-nyckel (android/debug.keystore, skapas vid
# första bygget, checkas aldrig in). Det räcker för installation på egen
# telefon; för Play Store krävs en riktig release-nyckel + AAB.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
OUT="${1:-$ROOT/PokeScalperGang.apk}"
: "${JAVA_HOME:?Sätt JAVA_HOME till JDK 17+}"
: "${ANDROID_HOME:?Sätt ANDROID_HOME till Android SDK}"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$ANDROID_HOME/build-tools/34.0.0"
ANDROID_JAR="$ANDROID_HOME/platforms/android-34/android.jar"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Ikonen genereras ur sidans pokeboll (binärfiler checkas inte in här).
mkdir -p "$WORK/res/mipmap-xxxhdpi" "$WORK/res/values"
cp assets/icon-512.png "$WORK/res/mipmap-xxxhdpi/ic_launcher.png"
cp android/app/src/main/res/values/*.xml "$WORK/res/values/" 2>/dev/null || true

"$BT/aapt2" compile --dir "$WORK/res" -o "$WORK/res.zip"
"$BT/aapt2" link -o "$WORK/unsigned.apk" -I "$ANDROID_JAR" \
  --manifest android/app/src/main/AndroidManifest.xml \
  --min-sdk-version 26 --target-sdk-version 34 "$WORK/res.zip"

mkdir -p "$WORK/classes"
find android/app/src/main/java -name '*.java' > "$WORK/sources.txt"
"$JAVA_HOME/bin/javac" -encoding UTF-8 -source 17 -target 17 -cp "$ANDROID_JAR" \
  -d "$WORK/classes" @"$WORK/sources.txt"
"$BT/d8" --lib "$ANDROID_JAR" --min-api 26 --output "$WORK" \
  $(find "$WORK/classes" -name '*.class')
(cd "$WORK" && zip -q unsigned.apk classes.dex)

"$BT/zipalign" -f 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"
KEYSTORE="android/debug.keystore"
if [ ! -f "$KEYSTORE" ]; then
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$KEYSTORE" \
    -alias pokescalpergang -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass android -keypass android \
    -dname "CN=PokeScalperGang, O=Robin, C=SE" >/dev/null
fi
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass pass:android \
  --key-pass pass:android --out "$OUT" "$WORK/aligned.apk"
"$BT/apksigner" verify "$OUT"
echo "APK klar: $OUT"
