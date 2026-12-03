# 0010. App-store distribution and the CLA

- Status: Accepted; amended by [ADR 0037](0037-cla-and-licence-permissions.md)
- Date: 2026-10-27

## Context

Apple's App Store terms conflict with GPL-family licenses, which would stop us distributing the POS app through the stores shops actually use. We also want to keep a hosted version or future relicensing possible without asking every past contributor.

## Decision

`LICENSE` adds an additional permission under AGPL section 7 that allows distribution through the Apple App Store, Google Play and similar stores, as long as the Corresponding Source stays available under the AGPL. Outside contributions require a licence-grant Contributor License Agreement in the style of the Apache ICLA; contributors keep their copyright. The CLA is collected by the CLA Assistant bot once the repository is public. The README promises that OpenKedai will always be available under the AGPL-3.0.

## Consequences

- The POS app can be published in the App Store and Google Play.
- Maintainers can offer a hosted version or relicense in future; the AGPL promise keeps community trust.
- The app-store permission and the CLA text were reviewed before the repository was published.
