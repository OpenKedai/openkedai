#!/bin/sh
# OpenKedai installer for a Linux server or Raspberry Pi (64-bit), without Docker.
# Guide: docs/self-hosting/linux.md
#
#   curl -fsSL https://raw.githubusercontent.com/OpenKedai/openkedai/main/deploy/install.sh | sudo sh
#
# It installs Node.js 22 and the OpenKedai server under /opt/openkedai, keeps data in
# /var/lib/openkedai, and runs the hub as the systemd service `openkedai` on port 8080.
# Run it again to update; your data stays. Settings live in /etc/openkedai/openkedai.env.
#
# Options, as environment variables (e.g. `curl … | sudo OPENKEDAI_VERSION=0.1.0-alpha.1 sh`):
#   OPENKEDAI_VERSION   a release such as 0.1.0-alpha.1; default the latest release
#   OPENKEDAI_TARBALL   install this server tarball (a path or URL) instead of a release
#   PORT                the hub's port on a first install; default 8080
set -eu

REPO="OpenKedai/openkedai"
PREFIX="/opt/openkedai"
DATA_DIR="/var/lib/openkedai"
CONFIG_DIR="/etc/openkedai"
SERVICE="openkedai"
NODE_MAJOR=22
VERSION="${OPENKEDAI_VERSION:-latest}"
TARBALL="${OPENKEDAI_TARBALL:-}"
PORT="${PORT:-8080}"

say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
fail() { printf '\033[31mError:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Linux" ] || fail "this installer is for Linux. On other systems, use Docker."
[ "$(id -u)" -eq 0 ] || fail "run it as root, e.g. with: curl -fsSL … | sudo sh"

case "$(uname -m)" in
  x86_64 | amd64) ARCH=x64 ;;
  aarch64 | arm64) ARCH=arm64 ;;
  armv7l | armv6l) fail "a 32-bit system was found. Install a 64-bit OS (Raspberry Pi OS 64-bit) and run this again." ;;
  *) fail "unsupported processor: $(uname -m)" ;;
esac

if command -v curl >/dev/null 2>&1; then
  fetch() { curl -fsSL --retry 3 -o "$2" "$1"; }
elif command -v wget >/dev/null 2>&1; then
  fetch() { wget -q -O "$2" "$1"; }
else
  fail "curl or wget is needed"
fi
for tool in tar gzip sha256sum; do
  command -v "$tool" >/dev/null 2>&1 || fail "$tool is needed"
done

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Checks a file against a SHA256SUMS list, by its name in the list.
verify() { # file name sums
  expected="$(grep " \*\{0,1\}$2\$" "$3" | cut -d' ' -f1)"
  [ -n "$expected" ] || fail "no checksum for $2"
  actual="$(sha256sum "$1" | cut -d' ' -f1)"
  [ "$expected" = "$actual" ] || fail "checksum mismatch for $2"
}

# Node.js: the latest 22.x from nodejs.org, checked against its published checksums.
say "Downloading Node.js $NODE_MAJOR for linux-$ARCH"
NODE_DIST="https://nodejs.org/dist/latest-v$NODE_MAJOR.x"
fetch "$NODE_DIST/SHASUMS256.txt" "$WORK/node-sums"
NODE_FILE="$(grep -o "node-v[0-9.]*-linux-$ARCH\.tar\.gz" "$WORK/node-sums" | head -n 1)"
[ -n "$NODE_FILE" ] || fail "no Node.js $NODE_MAJOR build for linux-$ARCH"
fetch "$NODE_DIST/$NODE_FILE" "$WORK/$NODE_FILE"
verify "$WORK/$NODE_FILE" "$NODE_FILE" "$WORK/node-sums"
mkdir -p "$PREFIX"
rm -rf "$PREFIX/node.new"
mkdir "$PREFIX/node.new"
tar -xzf "$WORK/$NODE_FILE" -C "$PREFIX/node.new" --strip-components=1
rm -rf "$PREFIX/node"
mv "$PREFIX/node.new" "$PREFIX/node"

# The server: a release tarball, checked against the release's SHA256SUMS.
APP_FILE="openkedai-server-linux-$ARCH.tar.gz"
if [ -n "$TARBALL" ]; then
  say "Using $TARBALL"
  case "$TARBALL" in
    http://* | https://*) fetch "$TARBALL" "$WORK/$APP_FILE" ;;
    *) cp "$TARBALL" "$WORK/$APP_FILE" ;;
  esac
else
  if [ "$VERSION" = "latest" ]; then
    BASE="https://github.com/$REPO/releases/latest/download"
  else
    BASE="https://github.com/$REPO/releases/download/v${VERSION#v}"
  fi
  say "Downloading OpenKedai ($VERSION) for linux-$ARCH"
  fetch "$BASE/SHA256SUMS" "$WORK/sums"
  fetch "$BASE/$APP_FILE" "$WORK/$APP_FILE"
  verify "$WORK/$APP_FILE" "$APP_FILE" "$WORK/sums"
fi
RELEASE="$PREFIX/releases/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$RELEASE"
tar -xzf "$WORK/$APP_FILE" -C "$RELEASE" --strip-components=1
[ -f "$RELEASE/apps/server/dist/main.js" ] || fail "the tarball doesn't contain the server"
# Switch to the new release; the previous one stays, for going back.
ln -sfn "$RELEASE" "$PREFIX/app.new"
mv -T "$PREFIX/app.new" "$PREFIX/app"
ls -1d "$PREFIX"/releases/* | head -n -2 | xargs -r rm -rf
INSTALLED="$("$PREFIX/node/bin/node" -p "require('$PREFIX/app/apps/server/package.json').version")"

# A system user that owns the data, and the settings file (kept on updates).
if ! id "$SERVICE" >/dev/null 2>&1; then
  useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin "$SERVICE"
fi
mkdir -p "$DATA_DIR" "$CONFIG_DIR"
chown "$SERVICE:$SERVICE" "$DATA_DIR"
chmod 750 "$DATA_DIR"
if [ ! -f "$CONFIG_DIR/openkedai.env" ]; then
  cat >"$CONFIG_DIR/openkedai.env" <<EOF
# OpenKedai settings: every one has a safe default. After a change:
#   sudo systemctl restart openkedai
# All settings: docs/self-hosting/configuration.md
PORT=$PORT
# OPENKEDAI_HUB_NAME=Kedai hub
# OPENKEDAI_PUBLIC_URL=https://pos.example.my
# OPENKEDAI_BACKUP_INTERVAL_HOURS=24
# OPENKEDAI_BACKUP_KEEP=7
# The age public key backups are encrypted to (needed for S3). Make a key pair with
#   $PREFIX/node/bin/node $PREFIX/app/apps/server/dist/main.js keygen > backup-key.txt
# and keep that file (the private key) away from the hub.
# OPENKEDAI_BACKUP_AGE_RECIPIENT=age1...
# OPENKEDAI_BACKUP_S3_URL=https://<account>.r2.cloudflarestorage.com/my-bucket
# OPENKEDAI_BACKUP_S3_ACCESS_KEY_ID=
# OPENKEDAI_BACKUP_S3_SECRET_ACCESS_KEY=
EOF
  chmod 640 "$CONFIG_DIR/openkedai.env"
  chgrp "$SERVICE" "$CONFIG_DIR/openkedai.env"
fi
PORT="$(sed -n 's/^PORT=\([0-9]*\).*/\1/p' "$CONFIG_DIR/openkedai.env" | tail -n 1)"
PORT="${PORT:-8080}"

cat >"/etc/systemd/system/$SERVICE.service" <<EOF
[Unit]
Description=OpenKedai hub
Documentation=https://github.com/$REPO
After=network-online.target
Wants=network-online.target

[Service]
User=$SERVICE
Group=$SERVICE
Environment=NODE_ENV=production
Environment=OPENKEDAI_DATA_DIR=$DATA_DIR
EnvironmentFile=-$CONFIG_DIR/openkedai.env
WorkingDirectory=$PREFIX/app
ExecStart=$PREFIX/node/bin/node apps/server/dist/main.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA_DIR

[Install]
WantedBy=multi-user.target
EOF

if [ ! -d /run/systemd/system ]; then
  say "OpenKedai $INSTALLED is installed, but systemd isn't running here, so it wasn't started."
  echo "Start it with:"
  echo "  sudo -u $SERVICE env \$(grep -v '^#' $CONFIG_DIR/openkedai.env | xargs) OPENKEDAI_DATA_DIR=$DATA_DIR $PREFIX/node/bin/node $PREFIX/app/apps/server/dist/main.js"
  exit 0
fi

systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null 2>&1
systemctl restart "$SERVICE"

say "Waiting for the hub to start"
tries=0
until fetch "http://127.0.0.1:$PORT/health" "$WORK/health" 2>/dev/null; do
  tries=$((tries + 1))
  if [ "$tries" -ge 30 ]; then
    journalctl -u "$SERVICE" -n 30 --no-pager || true
    fail "the hub didn't start; see the log above (journalctl -u $SERVICE)"
  fi
  sleep 1
done

CODE="$(journalctl -u "$SERVICE" -n 200 --no-pager -o cat 2>/dev/null | grep -o '"setupCode":"[^"]*"' | tail -n 1 | cut -d'"' -f4 || true)"
say "OpenKedai $INSTALLED is running."
echo
echo "Open the back office in a browser on the same network:"
for ip in $(hostname -I 2>/dev/null); do
  case "$ip" in *:*) ;; *) echo "  http://$ip:$PORT" ;; esac
done
if [ -n "$CODE" ]; then
  echo
  echo "Setup code (to add a shop): $CODE"
fi
echo
echo "Logs: journalctl -u $SERVICE -f    Settings: $CONFIG_DIR/openkedai.env"
echo "Data and backups: $DATA_DIR        Update: run this installer again"
