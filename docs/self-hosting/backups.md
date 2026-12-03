# Backups

Every POS device also keeps a full copy of its shop's sales, so a lost hub doesn't lose sales.
Backups of the hub keep the rest: the menu and staff as the back office left them, back office
accounts, device pairings and plugin data.

## Snapshots (on by default)

Every 24 hours the hub takes a snapshot of every database in its data folder into
`<data>/backups/<date and time>/`, and keeps the last 7. The first one is taken a minute after
the hub starts, unless a recent one exists.

A snapshot is a consistent copy taken while the hub keeps running (SQLite's online backup), one
gzip file per database, plus a `manifest.json` written last. A folder without a manifest is
unfinished; ignore it. With an [encryption key](#encrypting-backups) set, each file is also
encrypted (`hub.sqlite.gz.age`); without one, it is gzip only (`hub.sqlite.gz`).

| Setting | Default |
| --- | --- |
| `OPENKEDAI_BACKUP_INTERVAL_HOURS` | `24`; `0` turns snapshots off |
| `OPENKEDAI_BACKUP_KEEP` | `7` snapshots |
| `OPENKEDAI_BACKUP_AGE_RECIPIENT` | not set: snapshots aren't encrypted. Needed for S3 |

Snapshots are in the same place as the data, so they protect against mistakes and bad updates,
not against losing the machine or its disk. For that, copy them elsewhere: to
[S3-compatible storage](#copies-to-s3-compatible-storage-optional), or by hand. Encrypt them
first if they leave the machine.

Snapshots hold databases only. Two key files in the data folder are left out on purpose, so a
copied snapshot holds no usable secret. Keep a copy of each somewhere safe:

- `<data>/plugin-secrets.key` encrypts plugins' secret settings, such as payment provider keys.
  A hub restored without it works, but you enter those keys again in **Plugins**.
- `<data>/guest-codes.key`, if you use [QR ordering](../qr-ordering.md) with permanent table
  codes: the printed codes are made with it. A hub restored without it works, but you print the
  table codes again.

## Encrypting backups

The hub can encrypt every snapshot to a key that only you hold. It uses
[age](https://age-encryption.org), a small, widely used encryption format: the hub gets the
**public key** (`age1…`), which can only encrypt. The **private key** (`AGE-SECRET-KEY-1…`) opens
the backups, and never goes on the hub. Someone who gets the hub's disk or your bucket can't read
the backups without it.

1. Make a key pair, on the hub or any computer:

   | How you run the hub | Command |
   | --- | --- |
   | Docker | `docker run --rm ghcr.io/openkedai/openkedai node apps/server/dist/main.js keygen > openkedai-backup-key.txt` |
   | The Linux installer | `/opt/openkedai/node/bin/node /opt/openkedai/app/apps/server/dist/main.js keygen > openkedai-backup-key.txt` |
   | age installed | `age-keygen -o openkedai-backup-key.txt` |

   The file holds the private key. The command also prints the public key: `Public key: age1…`.
2. **Keep the key file safe, away from the hub:** in a password manager, and a second copy (a USB
   stick in a drawer, or printed). Delete it from the hub if you made it there. Without it, the
   encrypted backups can't be opened, by anyone.
3. Set `OPENKEDAI_BACKUP_AGE_RECIPIENT` to the public key and restart the hub. Its log says
   `"encrypted":true` on the `backups` line.

To let more than one key open the backups (say yours, and a business partner's), list the
public keys, comma-separated. Snapshots taken before you set a key stay as they were.

## Copies to S3-compatible storage (optional)

The hub can upload every snapshot to a bucket you own: Cloudflare R2, Backblaze B2, AWS S3,
DigitalOcean Spaces, MinIO and others. Nothing leaves the hub unless you set this up, and
snapshots are always encrypted before they leave: S3 needs an
[encryption key](#encrypting-backups).

1. Set up an [encryption key](#encrypting-backups).
2. Create a bucket, and an access key that can write to it (read and delete aren't needed).
3. Set:

   | Setting | Example |
   | --- | --- |
   | `OPENKEDAI_BACKUP_S3_URL` | the bucket's URL: `https://<account>.r2.cloudflarestorage.com/kedai-backups`, `https://s3.us-west-004.backblazeb2.com/kedai-backups`, `https://kedai-backups.s3.ap-southeast-1.amazonaws.com` |
   | `OPENKEDAI_BACKUP_S3_ACCESS_KEY_ID` | the key's id |
   | `OPENKEDAI_BACKUP_S3_SECRET_ACCESS_KEY` | the key's secret |
   | `OPENKEDAI_BACKUP_S3_REGION` | optional: read from AWS and Backblaze URLs, else `us-east-1` (R2 and MinIO accept it) |
   | `OPENKEDAI_BACKUP_S3_PREFIX` | optional, default `openkedai/` |

4. Restart the hub. Its log says `backups` with the bucket on start, and `backup uploaded to S3`
   after each snapshot.

Objects go to `<prefix><snapshot>/…`, with `manifest.json` last. The manifest isn't encrypted: it
lists the files, their sizes and checksums, and the public keys, nothing secret. Old snapshots
stay in the bucket: set a lifecycle rule on the bucket (e.g. delete after 30 days) to keep its
size in check.

The hub refuses to start with `OPENKEDAI_BACKUP_S3_URL` set and no
`OPENKEDAI_BACKUP_AGE_RECIPIENT`, and says so in its log. Hubs set up before encryption existed
need the key added when they update.

## Before updates

When an update changes a shop's database, the hub first keeps a copy of the file in
`<data>/backups/pre-migration/<date and time>/`. Without an encryption key it is a plain SQLite
file; with one, it is encrypted like a snapshot. These aren't deleted automatically.

## Restoring

The hub's `restore` command puts a snapshot back. It checks every file against the manifest and
opens them all before it changes anything. Then it moves the databases it replaces to
`<data>/backups/before-restore/<date and time>/`, and puts the snapshot's in their place. Other
files in the data folder, such as the key files above, stay as they are.

For an encrypted snapshot, give it your key file with `--identity` (or `--identity -` to read it
from the input). It is read for the restore only and never stored.

**Docker Compose**, from a snapshot on the hub:

```sh
docker compose stop openkedai
docker compose run --rm -T openkedai node apps/server/dist/main.js restore \
  /data/backups/2026-10-28T074000Z --identity - < openkedai-backup-key.txt
docker compose start openkedai
```

From a snapshot downloaded from your bucket (a folder with `manifest.json` in it), add
`-v "$PWD/2026-10-28T074000Z:/restore:ro"` after `run --rm -T`, and restore `/restore`.

**The Linux installer:**

```sh
sudo systemctl stop openkedai
sudo /opt/openkedai/node/bin/node /opt/openkedai/app/apps/server/dist/main.js restore \
  /var/lib/openkedai/backups/2026-10-28T074000Z --data /var/lib/openkedai \
  --identity openkedai-backup-key.txt
sudo systemctl start openkedai
```

Run as root, it gives the restored files the data folder's owner.

**Then:** every snapshot carries its own log id, so when a device next syncs, it sees the hub was
put back from a backup. It sends all of its own sales and its copy of the menu again, and reads
the hub's records from the start. The hub keeps one copy of each, so sales made since the
snapshot come back from the devices that made them, and every device ends up with all of them.

What a snapshot can't bring back: back office accounts and settings changed after it, and
devices paired after it. Those devices say they were removed; pair them again from
**Settings → Hub**, and their sales follow.

**By hand:** each file is a standard gzip file, or an age file holding one. To get the plain
database, with age installed:

```sh
age -d -i openkedai-backup-key.txt hub.sqlite.gz.age | gunzip > hub.sqlite
```

(`gunzip -c hub.sqlite.gz > hub.sqlite` for one that isn't encrypted.) Put each at its `path` from
the manifest in an empty data folder, with the hub stopped.

**Going back to an older version** after an update: restore the `pre-migration` copy with the
`restore` command before installing the older version (or open it by hand as above, and put it
at `tenants/<shop>/shop.sqlite`). A plain `shop.sqlite` copy can be put back as it is.
