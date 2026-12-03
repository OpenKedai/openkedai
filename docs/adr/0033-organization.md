# 0033. The organization above the outlet

- Status: Accepted
- Date: 2026-10-29

## Context

The business profile that MyInvois names as the supplier (ADR 0029) was a column on the outlet,
next to its POS settings. It describes the legal entity, though: the company or sole proprietor
that is registered with SSM and LHDN. Payroll, planned for later, has the same employer: its EPF,
SOCSO and LHDN employer numbers belong to the legal entity, not to a branch. One legal entity can
own several outlets, and later a shop may hold outlets of more than one.

The maintainer decided the scope: the legal entity only, now. There is still exactly one outlet
per shop; several outlets are a later milestone with their own ADR. Payroll isn't being built.

`v0.1.0-rc.1` is out, so adjacent releases must keep working together in both directions (ADR 0036). Older apps and hubs read the profile from the outlet, a hub
refuses fields it doesn't know in what devices send, and an app drops fields it doesn't know in
the hub's answers (`lenient()`).

## Decision

**An organization record.**
- A new catalog table, `organizations` (migration `0014_organizations`): id, tenant, the business
  profile as JSON (null until the owner fills it in), and the usual `version`, `updatedAt` and
  `archivedAt`. The outlet points to it with `organization_id`.
- It carries its tenant but no outlet. CLAUDE.md asks every row for its tenant and outlet so code
  never assumes one of each; an organization sits above the outlet and can own several, so naming
  one outlet would be wrong. The outlet row itself carries only its tenant for the same reason.
- **A tenant's first organization takes the tenant's id.** The migration, the setup wizard, a POS
  set up on its own, and a hub taking a shop from its device each make it, and they all make the
  same row without exchanging it. Later organizations, with several outlets, take a new ULID.
- The migration makes one organization per tenant with the profile its outlet had (the first
  outlet's with one, by id), and links every outlet, without a new version: every device and the
  hub do the same, so there is nothing to sync.
- `createOutlet` links a new outlet to the tenant's first organization unless it is given one.
- The phone and the SST number stay on the outlet, as in ADR 0029; whether they move is for the
  multi-outlet ADR. Employer numbers come with payroll, as new optional organization fields.

**Who changes it.** Only an owner, on the back office's E-invoicing page, as before. The page and
its route are unchanged for the browser; the route reads and writes the organization. The POS
can't change it (ADR 0029: that comes with the single-device export).

**Older releases.**
- **The outlet keeps a copy.** Saving the profile writes the organization and copies it to each of
  its outlets, both with a new version, so older apps and hubs, which read the outlet, see it.
  New code reads the organization's (`getOutletWithProfile`) and the outlet's only for an outlet
  without one.
- **Catalog sync** gets an `organizations` list and the outlet's `organizationId`, both optional
  in what a hub or device reads. Higher versions win as for every catalog row (ADR 0019).
- **The hub owns them.** Devices never send organizations or the outlet's link (`catalogForHub`,
  used by the api-client when moving a shop to a hub and when pushing changes), because a hub from
  before this would refuse them as unknown fields. The hub ignores any a device sends, keeps the
  outlet's link, and keeps its own organization's profile in the outlet's copy whatever the
  device sent. Before, an older device that changed a setting offline could overwrite a newer
  profile with the copy it had.
- **An older app with this hub** drops the organization and the link, and reads the profile from
  the outlet's copy as before.
- **This app with an older hub:** the hub sends no organizations and no link. The app keeps its
  own link and copies the outlet's profile, which that hub still keeps, to its organization.
- **No API version step.** ADR 0030's rule is for events, and this adds none; catalog rows follow
  the additive rule for catalog rows. The profile changes no total, tax, payment or receipt.
- **How long the copy stays:** it is written and read as a fallback until the hub-and-app version
  range (ADR 0035) lets a hub turn away apps from before this release. A release
  after that stops writing it, and a later migration drops the column.

**MyInvois** reads the supplier from the organization; nothing else in the plugin changes.

## Consequences

- E-invoicing, and later payroll, have one place for the legal entity, and adding outlets later
  doesn't copy it.
- The profile is stored twice for a while. Only the organization's counts; the copy can only be
  out of date on an older device until it next syncs.
- A future release that lets the POS change the organization must also make the hub take it, and
  needs the hub's `features` list (ADR 0035) to know whether the hub does.
- One more catalog table on every device and hub, with one row per shop.
