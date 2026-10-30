#!/bin/bash
set -e
BT=~/android-sdk/build-tools/35.0.0
AJ=~/android-sdk/platforms/android-35/android.jar
T=~/apkbuild/test
O=$T/out
CP="$AJ:$(ls $O/libs/*.jar | tr '\n' ':')$(find $O/libs/ex -name classes.jar | tr '\n' ':')$O/gen"
rm -rf $O/classes $O/dex && mkdir -p $O/classes $O/dex
~/jdk17/bin/javac -source 11 -target 11 -cp "$CP" -d $O/classes \
  $T/src/com/edutrack/app/test/WebFlowTest.java $O/gen/com/edutrack/app/test/R.java
$BT/d8 --release --min-api 24 --output $O/dex \
  $(find $O/classes -name '*.class') $O/libs/*.jar $(find $O/libs/ex -name classes.jar)
cp $O/base.apk $O/unsigned.apk
cd $O/dex && zip -q $O/unsigned.apk classes.dex && cd -
$BT/zipalign -f 4 $O/unsigned.apk $O/aligned.apk
$BT/apksigner sign --ks ~/apkbuild/jmc-release.keystore --ks-pass file:$HOME/apkbuild/.keystore-pass \
  --out $O/JMC-EDU-test.apk $O/aligned.apk
sha256sum $O/JMC-EDU-test.apk | tee $O/SHA256-TEST.txt
