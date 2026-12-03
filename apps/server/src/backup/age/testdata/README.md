# age test vectors

The age v1 test vectors from the C2SP CCTV project (`age/testdata` in
https://github.com/C2SP/CCTV, commit `50a8ecf2a220f4c8bdc4f085789b8e85c26829e7`), as
published: 0BSD, CC0 1.0 or Unlicense, at our choice.

Only the vectors that apply to OpenKedai's age code are copied: X25519 recipients, the header,
the MAC and the STREAM payload. Armor, passphrase (`scrypt`) and post-quantum (`hybrid`) vectors
are left out, since backups use none of them. The keys in them are public test keys.

`../cctv.test.ts` runs every file here. To update, copy the same files from a newer commit.
