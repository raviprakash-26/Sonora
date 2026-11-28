#!/usr/bin/env bash
# Installs the APK on a running emulator, opens it and fails if it crashes or never reaches the browser.
set -uo pipefail
apk="$1"
pkg=io.github.raviprakash26.sonora

# Skip Chrome's first-run screens, which would otherwise cover the app.
adb shell 'echo "chrome --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line'
adb shell am set-debug-app --persistent com.android.chrome

adb install -r "$apk" || exit 1
echo "--- device"; adb shell getprop ro.build.version.release; adb shell dumpsys package com.android.chrome | grep -m1 versionName
adb logcat -c
echo "--- opening the app"
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$pkg/com.google.androidbrowserhelper.trusted.LauncherActivity"
sleep 25
adb logcat -d > logcat.txt

echo "--- crash report"; grep -A40 -E "FATAL EXCEPTION" logcat.txt | head -80
echo "--- app messages"; grep -E "TWALauncherActivity|TwaLauncher|TWAProviderPicker|SplashImage|PwaWrapper|$pkg" logcat.txt | tail -60
echo "--- screen in front"; front="$(adb shell dumpsys activity activities | grep -E "ResumedActivity" | head -3)"; echo "$front"

if grep -q "Process: $pkg" logcat.txt; then echo "::error::SONORA crashed on start"; exit 1; fi
if ! echo "$front" | grep -q "com.android.chrome"; then echo "::error::SONORA did not open in the browser"; exit 1; fi
echo "SONORA opened."
