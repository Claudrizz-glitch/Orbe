#!/bin/bash
# Monta o app do ORBE.  bash celular/android/monta.sh <pasta com jdk, build-tools, platform e chave> <pasta web de monta.mjs>  → <pasta>/saida/orbe-local.apk
set -e; A="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"; W="$(cd "$2" && (pwd -W 2>/dev/null || pwd))"; cd "$1"; export JAVA_HOME="$(cygpath -m "$PWD"/jdk/*/)"; export PATH="$(cygpath -u "$JAVA_HOME")/bin:$PATH"
BT=build-tools/android-15; AJ=platform/android-34/android.jar; O=obra-local; rm -rf $O; mkdir -p $O/r $O/classes $O/dex $O/ativos saida; cp -r "$W" $O/ativos/web
$BT/aapt2.exe compile --dir "$A/res" -o $O/res.zip
$BT/aapt2.exe link -o $O/base.apk -I $AJ --manifest "$A/AndroidManifest.xml" -A $O/ativos --java $O/r $O/res.zip
cp -r "$A/src" $O/src; javac -encoding UTF-8 --release 11 -Xlint:-options -cp $AJ -d $O/classes $O/src/orbe/local/*.java $O/r/orbe/app/local/R.java
java -cp $BT/lib/d8.jar com.android.tools.r8.D8 --release --min-api 30 --lib $AJ --output $O/dex $(find $O/classes -name '*.class')
python -c "import zipfile;z=zipfile.ZipFile('$O/base.apk','a',zipfile.ZIP_DEFLATED);z.write('$O/dex/classes.dex','classes.dex')"
$BT/zipalign.exe -f -p 4 $O/base.apk $O/alinhado.apk
java -jar $BT/lib/apksigner.jar sign --ks chave/orbe.p12 --ks-pass file:chave/senha.txt --ks-key-alias orbe --out saida/orbe-local.apk $O/alinhado.apk
java -jar $BT/lib/apksigner.jar verify saida/orbe-local.apk && ls -la saida/orbe-local.apk
