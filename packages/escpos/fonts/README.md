# Fonts

`src/cjk/font.generated.ts` holds glyphs from **GNU Unifont 17.0.03**, used to print Chinese
characters as images on printers that have no Chinese font of their own (ADR 0021). It is a
subset (ASCII, Latin-1 and the GBK character set), packed by `scripts/build-cjk-font.ts`; the glyphs
themselves are unchanged.

Copyright (C) 1998-2025 Roman Czyborra, Paul Hardy, Qianqian Fang, Andrew Miller, Johnnie Weaver,
David Corbett, Ælla Chiana Moskopp, Rebecca Bettencourt, Minseo Lee, Ho-Seok Ee, et al.

Unifont is dual-licensed under the SIL Open Font License, Version 1.1 (`OFL-1.1.txt` in this
folder) and the GNU GPL version 2 or later with the GNU Font Embedding Exception. OpenKedai uses it
under the SIL Open Font License. Source: <https://unifoundry.com/unifont/>.
