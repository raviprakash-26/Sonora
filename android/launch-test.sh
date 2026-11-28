#!/usr/bin/env bash
# Installs SONORA on an emulator and verifies the bundled AdGuard add-on initializes.
set -euo pipefail
apk="$1"
pkg=io.github.raviprakash26.sonora
activity="$pkg/.MainActivity"

adb install -r "$apk"

# Android 13+ requires an explicit runtime notification permission. Grant it in CI
# so the system permission dialog does not obscure the foreground-activity assertion.
api_level="$(adb shell getprop ro.build.version.sdk | tr -d '\\r')"
if [ "$api_level" -ge 33 ]; then
  adb shell pm grant "$pkg" android.permission.POST_NOTIFICATIONS
fi

adb logcat -c
echo "--- opening SONORA"
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$activity"

ready=false
for _ in $(seq 1 120); do
  if adb logcat -d -s SONORA:I | grep -q "SONORA_ADGUARD_READY"; then
    ready=true
    break
  fi

  # Stop immediately on a known extension startup failure and show its root cause.
  errors="$(adb logcat -d -s SONORA:E GeckoConsole:E)"
  if echo "$errors" | grep -q "SONORA_ADGUARD_FAILED"; then
    echo "::error::SONORA reported that the bundled AdGuard extension failed to initialize."
    echo "$errors" | tail -120
    exit 1
  fi

  if adb logcat -d | grep -q "FATAL EXCEPTION"; then
    adb logcat -d | grep -A50 "FATAL EXCEPTION" | tail -80
    exit 1
  fi
  sleep 2
done

if [ "$ready" != true ]; then
  echo "::error::SONORA did not report a successfully enabled bundled AdGuard extension."
  adb logcat -d | grep -E "SONORA|Gecko|FATAL EXCEPTION" | tail -180
  exit 1
fi

front="$(adb shell dumpsys activity activities | grep -E "ResumedActivity" | head -3)"
echo "--- resumed activity"; echo "$front"
if ! echo "$front" | grep -q "$pkg"; then
  echo "::error::SONORA is not the foreground activity."
  exit 1
fi

echo "SONORA launched with bundled AdGuard."
