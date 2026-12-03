#!/usr/bin/env bash
# Installs the release APK on the running emulator, runs the Maestro flows, and keeps the
# screenshots, a screen recording, logcat and Maestro's debug output in $E2E_OUT.
#
#   E2E_OUT=/tmp/e2e bash apps/pos/e2e/scripts/android.sh [path/to/app.apk]
set -euo pipefail

root=$(cd "$(dirname "$0")/../../../.." && pwd)
apk=${1:-$root/apps/pos/android/app/build/outputs/apk/release/app-release.apk}
out=${E2E_OUT:-$root/apps/pos/.e2e}
mkdir -p "$out/video"

adb wait-for-device
adb install -r "$apk"
adb logcat -c || true
adb logcat -v time >"$out/logcat.txt" 2>&1 &
logcat=$!

# screenrecord stops after 3 minutes, so record in parts until told to stop.
(
  part=0
  while adb shell screenrecord --time-limit 180 "/sdcard/e2e-$part.mp4"; do
    part=$((part + 1))
  done
) &
recorder=$!

status=0
(cd "$out" && maestro test \
  --format junit --output "$out/junit.xml" \
  --test-output-dir "$out/maestro" \
  --debug-output "$out/maestro-debug" \
  "$root/apps/pos/e2e/flows") || status=$?

kill "$recorder" 2>/dev/null || true
adb shell pkill -INT screenrecord || true
sleep 3
for file in $(adb shell ls /sdcard/ | tr -d '\r' | grep '^e2e-.*\.mp4$'); do
  adb pull "/sdcard/$file" "$out/video/$file" || true
done
adb exec-out screencap -p >"$out/final-screen.png" || true
kill "$logcat" 2>/dev/null || true
exit "$status"
