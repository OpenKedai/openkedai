#!/usr/bin/env bash
# Installs the release APK on the running emulator, runs the Maestro flows, and keeps the
# screenshots, a screen recording, logcat and Maestro's debug output in $E2E_OUT. The camera
# flows want the emulator started with -camera-back imagefile:<path to e2e/fixtures/ean-*.png>.
# The printer flow wants scripts/virtual-printer.ts running on this machine, logging to
# $E2E_OUT/printer.log, and E2E_PRINTER_HOST (10.0.2.2); without it, the flow is left out. The
# keyboard scanner flow's keys come from keys-server.mjs, started here.
#
#   E2E_OUT=/tmp/e2e bash apps/pos/e2e/scripts/android.sh [path/to/app.apk]
set -euo pipefail

root=$(cd "$(dirname "$0")/../../../.." && pwd)
apk=${1:-$root/apps/pos/android/app/build/outputs/apk/release/app-release.apk}
out=${E2E_OUT:-$root/apps/pos/.e2e}
mkdir -p "$out/video"

adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; do sleep 2; done
# A freshly booted emulator is still busy for a while, and the launcher's "isn't responding"
# dialog can land on top of the app: hide such dialogs (developer option) and let it settle.
adb shell settings put global hide_error_dialogs 1 || true
adb shell settings put secure anr_show_background 0 || true
adb shell input keyevent KEYCODE_HOME || true
sleep 30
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

node "$root/apps/pos/e2e/scripts/keys-server.mjs" >"$out/keys.log" 2>&1 &
keys=$!

# The hub flow needs a hub: E2E_HUB_URL (as the device reaches it) and E2E_HUB_SETUP_CODE.
excluded=()
args=()
if [ -n "${E2E_HUB_URL:-}" ]; then
  args+=(-e "HUB_URL=$E2E_HUB_URL" -e "HUB_SETUP_CODE=${E2E_HUB_SETUP_CODE:-}")
else
  excluded+=(hub)
fi
if [ -n "${E2E_PRINTER_HOST:-}" ]; then
  args+=(-e "PRINTER_HOST=$E2E_PRINTER_HOST")
else
  excluded+=(printer)
fi
if [ ${#excluded[@]} -gt 0 ]; then
  args+=(--exclude-tags "$(IFS=,; echo "${excluded[*]}")")
fi

status=0
(cd "$out" && maestro test \
  --format junit --output "$out/junit.xml" \
  --test-output-dir "$out/maestro" \
  --debug-output "$out/maestro-debug" \
  "${args[@]}" \
  "$root/apps/pos/e2e/flows") || status=$?

kill "$recorder" 2>/dev/null || true
adb shell pkill -INT screenrecord || true
sleep 3
for file in $(adb shell ls /sdcard/ | tr -d '\r' | grep '^e2e-.*\.mp4$'); do
  adb pull "/sdcard/$file" "$out/video/$file" || true
done
adb exec-out screencap -p >"$out/final-screen.png" || true
kill "$logcat" 2>/dev/null || true
kill "$keys" 2>/dev/null || true
# What the printer flow printed: the test page, the kitchen ticket and the receipts.
if [ -n "${E2E_PRINTER_HOST:-}" ]; then
  node "$root/apps/pos/e2e/scripts/check-printer.mjs" "$out/printer.log" || status=1
fi
exit "$status"
