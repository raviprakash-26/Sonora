#!/usr/bin/env bash
# Opens the released app and reports whether Android and Chrome accept it as belonging to the website.
set -uo pipefail
pkg=io.github.raviprakash26.sonora
mkdir -p out
adb shell 'echo "chrome --disable-fre --no-default-browser-check --no-first-run --enable-logging=stderr --v=0" > /data/local/tmp/chrome-command-line'
adb shell am set-debug-app --persistent com.android.chrome
adb install -r "$1" || exit 1
echo "--- device"; adb shell getprop ro.build.version.release; adb shell dumpsys package com.android.chrome | grep -m1 versionName

echo "=== Android's own check of the website"
adb shell pm verify-app-links --re-verify $pkg
sleep 45
adb shell pm get-app-links $pkg

for round in 1 2; do
  echo "=== opening the app, round $round"
  adb shell am force-stop $pkg
  adb logcat -c
  adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$pkg/com.google.androidbrowserhelper.trusted.LauncherActivity" | tail -4
  sleep 35
  adb exec-out screencap -p > out/round$round.png
  adb shell uiautomator dump /sdcard/ui.xml; adb pull /sdcard/ui.xml out/round$round.xml
  adb logcat -d > out/round$round.log
  echo "--- verification messages"; grep -iE "OriginVerif|assetlink|asset_statement|Statement|TrustedWeb|TWALauncher|TwaLauncher|TWAProvider|CustomTabsConnection" out/round$round.log | cut -c1-300 | tail -40
  echo "--- on screen"
  grep -oE '(text|resource-id|content-desc)="[^"]+"' out/round$round.xml | sort -u | head -60
  if grep -qE 'com.android.chrome:id/(url_bar|toolbar_container|title_url_container|close_button)"' out/round$round.xml; then echo "RESULT round $round: browser bar IS showing"; else echo "RESULT round $round: no browser bar found"; fi
done
