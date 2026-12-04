# 0037. The CLA, its AGPL promise and the licence permissions

- Status: Accepted
- Date: 2026-10-30

## Context

[ADR 0010](0010-app-store-distribution-and-cla.md) chose an Apache ICLA-style CLA and an
app-store permission, and [ADR 0018](0018-plugins.md) a plugin exception, all to be reviewed by a
lawyer. A review of the licence files before that found:

- There was no CLA text, and "the OpenKedai project" isn't a legal person that can hold a
  licence.
- The promise that OpenKedai stays AGPL was planned only as a sentence in the README, which binds
  no one.
- The Android app always bundles Sunmi's printer libraries, which are Apache-2.0 but published
  only as binaries. Their source is part of the Android build's Corresponding Source, so nobody
  distributing the build could fully comply, including through the app-store permission.
- The app-store permission mentioned digital rights management but didn't lift section 3, and
  didn't deal with section 6's Installation Information or the store operator's own copying.
- The plugin exception didn't say whether a plugin may import other OpenKedai packages, or
  whether section 13 asks for a plugin's source.
- Nothing let network users of a modified hub find its source (section 13), and nothing
  protected the name.

## Decision

- **The CLA** (`CLA.md`, and `CLA-entity.md` for employers) grants the licences to the
  maintainer, Tan Kai Hong, and can be transferred to a company the maintainer sets up or a
  successor. Contributors keep their copyright and grant broad copyright and patent licences,
  including for other licence terms. It covers moral rights (Malaysia's Copyright Act, s.25),
  electronic acceptance as writing (s.27 and the Electronic Commerce Act 2006), contributions
  made with AI tools, and Malaysian law.
- **The AGPL promise is binding, in the CLA.** Every published source version containing a
  contribution is licensed under the AGPL-3.0 (or a later AGPL), released source stays available,
  and the public code never moves to a licence that isn't open source. Other terms stay possible
  alongside, for a hosted version or separately licensed builds; whoever receives the CLA is
  bound by the promise.
- **`LICENSE` has three section 7 permissions:** app stores (now also lifting section 3,
  Installation Information, and covering the store operator), plugins (a plugin may handle the
  data passed to it but may not import other OpenKedai packages; section 13 doesn't ask for a
  plugin's source), and the Sunmi printer libraries (included unmodified without their source).
- **The CLA is collected by the CLA Assistant GitHub Action** (`.github/workflows/cla.yml`),
  storing signatures on a `cla-signatures` branch. It checks each commit's author, and a person
  accepts, never a tool: an AI agent's account stays off its allowlist, and commits such an
  account made are put under the contributor's own account before they are merged. Pull requests
  the maintainer opens skip the check.
- **The hub tells its pages where its source is:** `OPENKEDAI_SOURCE_URL`, defaulting to the
  public repository, shown as a **Source code** link in the back office, the kitchen display and
  the guest page.
- **The name is covered by `TRADEMARKS.md`**: unmodified copies keep the name; modified versions,
  including app-store builds, need their own name, icon and app identifier.

## Consequences

- Before the first outside pull request is merged, the CLA must be live; until then only the
  maintainer contributes.
- The hosted version and future relicensing stay possible, but the public code can't leave the
  AGPL, and the project has said so in a way contributors can hold it to.
- A closed-source plugin can't import `@openkedai/core` or `@openkedai/events`. If plugin authors
  need helpers from them, the way out is to add those helpers to the MIT SDK.
- Anyone running a modified hub sets `OPENKEDAI_SOURCE_URL` to their own source.
- The CLA, the additional permissions and the trademark policy were reviewed before the repository was
  published.
