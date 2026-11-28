#!/usr/bin/env bash
# Installs SONORA on an emulator and waits for the bundled AdGuard add-on to initialize.
set -euo pipefail
apk="$1"
pkg=io.github.raviprakash26.sonora
activity="$pkg/.MainActivity"

adb install -r "$apk"
adb logcat -c
echo "--- opening SONORA"
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$activity"

ready=false
for _ in $(seq 1 120); do
  if adb logcat -d -s SONORA:I | grep -q "SONORA_ADGUARD_READY"; then
    ready=true
    break
  fi
  if adb logcat -d | grep -q "FATAL EXCEPTION"; then
    adb logcat -d | grep -A50 "FATAL EXCEPTION" | tail -80
    exit 1
  fi
  sleep 2
done

if [ "$ready" != true ]; then
  echo "::error::SONORA did not report a successfully enabled bundled AdGuard extension."
  adb logcat -d | grep -E "SONORA|Gecko|FATAL EXCEPTION" | tail -150
  exit 1
fi

front="$(adb shell dumpsys activity activities | grep -E "ResumedActivity" | head -3)"
echo "--- resumed activity"; echo "$front"
if ! echo "$front" | grep -q "$pkg"; then
  echo "::error::SONORA is not the foreground activity."
  exit 1
fi

echo "SONORA launched with bundled AdGuard."
