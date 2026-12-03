# 0031. Encrypted backups

- Status: Accepted
- Date: 2026-10-29

## Context

ADR 0023 gave the hub snapshots of every database, gzipped in `<data>/backups/`, and optional
uploads of each one to an S3-compatible bucket. The files were plain: anyone with the bucket's
keys, the provider, or a copy of the hub's disk could read every shop's sales, staff and
accounts. A backup that leaves the machine should be unreadable without something the owner
keeps elsewhere.

The hub itself must not be able to open its backups. It runs unattended, often on a cheap VPS or
a Raspberry Pi, and its data folder and settings are what an attacker gets first. So the key that
opens backups can't live there.

## Decision

**age, to the owner's public key.**
- Backups are encrypted with [age](https://age-encryption.org/v1) to X25519 recipients. The owner
  sets `OPENKEDAI_BACKUP_AGE_RECIPIENT` to one or more public keys (`age1…`, comma-separated).
  The hub can encrypt but never decrypt; the private key (`AGE-SECRET-KEY-1…`) is never stored in
  the data folder or the settings.
- The files are standard age files, so the owner can open them with the `age` command on any
  platform (`age -d -i key.txt`), years from now, without OpenKedai.
- Not GPG (large, hard to use well), not a symmetric key in the settings (it would sit on the hub
  next to the S3 keys), not a sealed box of our own (no standard tool to open it).
- A recipient that isn't valid stops the hub at start. A private key given by mistake is refused
  with a message that doesn't repeat it.
- Only X25519 recipients: no passphrases, SSH keys, armor, plugins or post-quantum recipients.

**Built on node:crypto, no dependency.**
- `apps/server/src/backup/age/`: X25519 (via DER-wrapped keys), HKDF-SHA-256, HMAC-SHA-256 and
  ChaCha20-Poly1305 from `node:crypto`; Bech32 written here.
- The payload is streamed in age's 64 KiB STREAM chunks, so a database of any size goes through
  without being loaded into memory (ADR 0012).
- Checked against the C2SP CCTV age test vectors that apply (vendored under `testdata/`), and in
  both directions against the real `age` when it is installed.

**What is encrypted.**
- **S3 needs a recipient.** `OPENKEDAI_BACKUP_S3_URL` without `OPENKEDAI_BACKUP_AGE_RECIPIENT`
  stops the hub at start with a clear message, and the upload refuses a snapshot that isn't
  encrypted. This breaks an S3 setup without a key. OpenKedai is a pre-release, so that is
  accepted.
- **Snapshots** in `<data>/backups/` are encrypted when a recipient is set, gzip only when not.
  They sit on the same disk as the live data, so encrypting them by default would add a key to
  lose without protecting against much. The guide says to set a key before copying them anywhere.
- **Compressed, then encrypted:** `hub.sqlite.gz.age`. Ciphertext doesn't compress.
- **The manifest stays plain.** It lists paths, sizes, the SHA-256 of each file as written, and
  the recipients (public keys): nothing secret, and enough to check a download before opening it.
- **Pre-migration copies are encrypted too** when a recipient is set: `shop.sqlite.gz.age` with a
  manifest, the same format as a snapshot. They hold the same data, they sit in the same
  `backups/` folder that owners copy elsewhere, and one format means one restore path. Without a
  recipient they stay plain SQLite files, as before. The plain copy exists only while it is
  compressed and encrypted.
- `plugin-secrets.key` and `guest-codes.key` stay out of backups, as before.

**Commands shipped with the server.**
- `node apps/server/dist/main.js keygen` prints a new key file in `age-keygen`'s format (private
  key on stdout, public key on stderr), so owners need not install age. `age-keygen` works too.
- `node apps/server/dist/main.js restore <snapshot> [--identity <file>|-] [--data <dir>]` puts a
  snapshot back, with the hub stopped. The private key is read from a file or stdin for the
  restore only.
- They are subcommands of the server's own bundle, so the image, the tarballs and the installer
  ship nothing new.

**How restore works.**
- It checks every file against the manifest's SHA-256, then decrypts and unzips them all next to
  where they go. Nothing in the data folder changes until every file has opened.
- It then moves the databases it replaces, with their `-wal`, `-shm` and `-journal` files, to
  `<data>/backups/before-restore/<time>/`.
  - A full snapshot (one with `hub.sqlite`) replaces every database, as moving the data folder
    aside did before.
  - A pre-migration copy replaces only the shops it holds.
- It puts the snapshot's files in place, giving them the data folder's owner when run as root.
- It reads the old `.gz` snapshots too.
- The log id after a restore is unchanged from ADR 0023: every copy got a new one when it was
  taken.

## Consequences

- **Losing the private key loses the encrypted backups.** That is the point; the guide asks for a
  password manager and a second copy. Devices still hold every sale.
- **Existing S3 setups stop the hub until a key is added.** The log says what to set. It is a
  pre-release, and the docs say so.
- **The hub can't check that its backups open,** since it doesn't hold the key. The manifest's
  checksums catch damage; only the owner can try a restore.
- **Going back to an older version** with an encrypted pre-migration copy needs it decrypted
  first: with the current version's `restore`, or with `age` and `gunzip`.
- **Restoring is now a command,** not a shell loop. The guide still explains doing it by hand
  with `age` and `gunzip`.
- **The bucket still sees the metadata:** the manifest, file sizes, times and shop ids in paths.
- **Encryption costs little.** ChaCha20-Poly1305 runs at hundreds of MB per second, about a 64 KiB
  chunk is in memory at a time, and the code adds a few KB to the bundle. The resource budget
  stays green.
