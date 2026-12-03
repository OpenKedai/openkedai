# Third-party notices

OpenKedai is licensed under the AGPL-3.0 (see `LICENSE`). It uses open-source packages from npm
and Maven, each under its own licence, listed in their package metadata. This file notes
components that are bundled in a way worth calling out.

| Component | Used for | Licence | Notes |
| --- | --- | --- | --- |
| `com.sunmi:printerlibrary` 1.0.24 (Sunmi) | Printing on Sunmi built-in printers (Android) | Apache-2.0, per its Maven POM | Distributed as a binary AAR from Maven Central; source not published. `LICENSE` has an additional permission so Android builds can include it without its source |
| `com.sunmi:printerx` 1.0.20 (Sunmi) | Printing on newer Sunmi devices (e.g. P-series) | Apache-2.0, per its Maven POM | Distributed as a binary AAR from Maven Central; source not published. `LICENSE` has an additional permission so Android builds can include it without its source |
| npm packages bundled into the server and the back office | The hub and the back office as shipped (Docker image, release tarballs) | Mostly MIT, also ISC, BSD and Apache-2.0 | Bundling drops their own licence files, so the build writes them to `THIRD_PARTY_LICENSES.txt` next to the server and in the back office's files (`scripts/package-server.ts`). The image also contains Node.js and a Debian base, under their own licences |
| `qrcode-generator` (Kazuhiko Arase) | QR codes printed as images | MIT | |
| Plus Jakarta Sans (The Plus Jakarta Sans Project Authors) | The typeface of the POS app and the back office | SIL OFL 1.1 | Font files bundled into the back office from `@fontsource-variable/plus-jakarta-sans` (its licence goes into the back office's `THIRD_PARTY_LICENSES.txt`) and into the POS app from `@expo-google-fonts/plus-jakarta-sans` (its `LICENSE_FONT`). Not modified, not sold on their own |
| GNU Unifont 17.0.03 (Roman Czyborra, Paul Hardy et al.) | Chinese characters printed as images (ADR 0021) | SIL OFL 1.1 (dual-licensed with GPL-2.0+ and the font embedding exception) | A subset of glyphs is embedded in `packages/escpos/src/cjk/font.generated.ts`; licence and notice in `packages/escpos/fonts/` |
| age v1 test vectors (C2SP CCTV) | Tests of the backups' age encryption | 0BSD, CC0 1.0 or Unlicense, at our choice | Copied as published from `age/testdata` in https://github.com/C2SP/CCTV (commit `50a8ecf2a220f4c8bdc4f085789b8e85c26829e7`) into `apps/server/src/backup/age/testdata/`, which lists what was copied. Test data only; not shipped in the server |
| MyInvois code lists (LHDN) | The consolidated e-invoice's codes (ADR 0029): tax types, payment modes, classification codes, units, state codes, the general TINs and the MSIC list | No licence stated by LHDN | Copied from LHDN's MyInvois SDK (https://sdk.myinvois.hasil.gov.my/codes/) into `packages/country-my/data/myinvois.json` and `msic.json` |
