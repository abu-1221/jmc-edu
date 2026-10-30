#!/bin/bash
set -e
BT=~/android-sdk/build-tools/35.0.0
AJ=~/android-sdk/platforms/android-35/android.jar
A=~/apkbuild
O=$A/out
rm -rf $O/classes $O/dex && mkdir -p $O/classes $O/dex
~/jdk17/bin/javac -source 11 -target 11 -cp "$AJ:$O/gen:$A/libs/webkit-ex/classes.jar:$A/libs/annotation-1.8.0.jar" -d $O/classes \
  $A/src/com/edutrack/app/MainActivity.java $A/src/com/edutrack/app/SafeDl.java \
  $O/gen/com/jmc/edu/R.java
$BT/d8 --release --min-api 24 --output $O/dex $(find $O/classes -name '*.class') $A/libs/webkit-ex/classes.jar $A/libs/annotation-1.8.0.jar
cp $O/base.apk $O/unsigned.apk
cd $O/dex && zip -q $O/unsigned.apk classes.dex && cd -
$BT/zipalign -f 4 $O/unsigned.apk $O/aligned.apk
$BT/apksigner sign --ks ~/apkbuild/jmc-release.keystore --ks-pass file:$HOME/apkbuild/.keystore-pass \
  --out $O/JMC-EDU-release.apk $O/aligned.apk
sha256sum $O/JMC-EDU-release.apk | tee $O/SHA256.txt
