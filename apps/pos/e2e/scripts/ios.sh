#!/usr/bin/env bash
# Boots an iOS simulator, installs the simulator build of the app, runs the Maestro flows, and
# keeps the screenshots, a screen recording, the app's log and Maestro's debug output in $E2E_OUT.
#
#   E2E_OUT=/tmp/e2e bash apps/pos/e2e/scripts/ios.sh [path/to/OpenKedai.app]
#
# E2E_DEVICE picks the simulator's model (default "iPhone 17 Pro"); the newest iOS runtime is used
# unless E2E_RUNTIME names one (an identifier from `xcrun simctl list runtimes`), for a machine whose
# newest runtime doesn't offer that model.
# The printer flow wants scripts/virtual-printer.ts running on this machine, logging to
# $E2E_OUT/printer.log, and E2E_PRINTER_HOST (127.0.0.1); without it, the flow is left out.
# E2E_DISCOVERY=1 has the hub flow find the hub over mDNS too (the hub with E2E_HUB_MDNS=on).
set -euo pipefail

root=$(cd "$(dirname "$0")/../../../.." && pwd)
app=${1:-$root/apps/pos/ios/build/Build/Products/Release-iphonesimulator/OpenKedai.app}
out=${E2E_OUT:-$root/apps/pos/.e2e}
device=${E2E_DEVICE:-iPhone 17 Pro}
mkdir -p "$out"

runtime=${E2E_RUNTIME:-$(xcrun simctl list runtimes --json |
  jq -r '[.runtimes[] | select(.platform == "iOS" and .isAvailable)] | sort_by(.version | split(".") | map(tonumber)) | last | .identifier')}
echo "Simulator: $device on $runtime"
udid=$(xcrun simctl create openkedai-e2e "$device" "$runtime")
xcrun simctl boot "$udid"
xcrun simctl bootstatus "$udid" -b
xcrun simctl install "$udid" "$app"
# iOS's keyboard shows a first-use tip (sliding to type) over half an iPhone's screen: mark it as
# seen. The flows also close it if it shows anyway (subflows/hide-keyboard.yaml).
for domain in com.apple.keyboard.preferences com.apple.Preferences; do
  for key in DidShowContinuousPathIntroduction DidShowGestureKeyboardIntroduction KeyboardDidShowProductivityTutorial; do
    xcrun simctl spawn "$udid" defaults write "$domain" "$key" -bool true || true
  done
done

xcrun simctl spawn "$udid" log stream --level info --style compact \
  --predicate 'process == "OpenKedai"' >"$out/simulator.log" 2>&1 &
logger=$!
xcrun simctl io "$udid" recordVideo --codec h264 --force "$out/video.mp4" &
recorder=$!
sleep 2

# The hub flow needs a hub: E2E_HUB_URL (as the device reaches it) and E2E_HUB_SETUP_CODE. The
# camera flows need a camera, which a simulator doesn't have, and the keyboard scanner flow keys
# pressed from a script, which it can't take.
excluded=(camera keys)
args=(-e "DISCOVERY=${E2E_DISCOVERY:-0}")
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
args+=(--exclude-tags "$(IFS=,; echo "${excluded[*]}")")

status=0
(cd "$out" && maestro --device "$udid" test \
  --format junit --output "$out/junit.xml" \
  --test-output-dir "$out/maestro" \
  --debug-output "$out/maestro-debug" \
  "${args[@]}" \
  "$root/apps/pos/e2e/flows") || status=$?

xcrun simctl io "$udid" screenshot "$out/final-screen.png" || true
kill -INT "$recorder" 2>/dev/null || true
wait "$recorder" 2>/dev/null || true
kill "$logger" 2>/dev/null || true
# Crash reports for the app, if it crashed.
find ~/Library/Logs/DiagnosticReports -name 'OpenKedai*' -exec cp {} "$out/" \; 2>/dev/null || true
# What the printer flow printed: the test page, the kitchen ticket and the receipts.
if [ -n "${E2E_PRINTER_HOST:-}" ]; then
  node "$root/apps/pos/e2e/scripts/check-printer.mjs" "$out/printer.log" || status=1
fi
exit "$status"
