# 0030. Events across versions

- Status: Accepted
- Date: 2026-10-29

## Context

`v0.1.0-rc.1` is the first release, so from now on devices and hubs can run different versions:
a shop updates its hub when it chooses, store updates arrive on their own, and app review delays
a release by days. The project's policy is that adjacent releases work together in both directions.

Hub answers are already read leniently (the api-client's `lenient()`), but events were checked
strictly both ways. A newer device's event with a field an older hub didn't know was refused and
never retried, and an event an older device didn't know stopped its sync. Events are the
permanent record, so they can't be read the way answers are, by dropping what isn't known: a
field dropped on the hub would be lost to every device after it. ADR 0017 said payload changes
after the first release need a new schema version, but nothing read `schemaVersion`.

## Decision

**Two ways to check an event.**
- Events a device or the hub writes itself are checked strictly (`parseEvent`, `parseAnyEvent`),
  as before, to catch its own mistakes.
- Events from elsewhere are read with `readEvent`: the hub reading what devices push, and a device
  reading what it pulls from the hub.

**What `readEvent` accepts.**
- **Unknown payload fields are kept,** at any depth, exactly as received. The event store keeps the
  payload as JSON, so they are stored and passed on unchanged, and a newer device further along
  gets them. Projections read only the fields they know. Known fields are checked as strictly as
  before.
- **Unknown envelope fields are dropped.** The store keeps the envelope in fixed columns. A new
  envelope field is a change to the sync protocol and needs an API version step (below).
- **Unknown event types are stored and passed on,** but never applied. They need a well-formed type
  (dotted lowercase words, like `order.tip_added`), a valid envelope (ULID, ids, times, device
  sequence) and an object payload of at most 16 KB. Core's order and shift replays skip types they
  don't know (`isKnownEventType`); every other reader already picks out the types it wants.
  Extension events (`ext.*`) are unchanged.
- **A higher `schemaVersion` is accepted.** The fields the reader knows are checked as usual.

**How events may change.**
- **Informational additions ship in any release:** a new optional field or a new event type that
  changes no total, tax, payment, refund, shift cash or anything a receipt must show (for example
  a note, a label, a timing). Older readers keep them and ignore them.
- **Changes to money need an API version step:** a new event type or field that changes what a
  bill, tax, payment, refund or shift adds up to. An older app would ignore it and show wrong
  totals without knowing it. Such a change ships together with the hub-and-app version range (ADR 0035):
  `HUB_API_VERSION` goes up, the hub stops serving apps older than it needs ("Update the app"),
  and the event type's `schemaVersion` goes up (ADR 0017). That range is built with the first such
  change, not before.
- **Tolerance comes first.** It ships in `v0.1.0-rc.2`. Devices on rc.1 still read strictly, so
  no event changes until every test device has moved off rc.1. That's easy now, with only test
  devices, and it's why this is done before any pilot.

## Consequences

- An older hub keeps a newer device's events whole, and an older device keeps syncing when it
  meets an event it doesn't know.
- The hub stores and relays event types it can't apply. A paired device could fill a log with
  them, but no more than with valid events: they are size-limited, checked per device sequence,
  and come only from devices the shop paired.
- Plugins see unknown core event types in their event feed as they see any other type; they act
  on the types they know.
- Whether a change touches money is a judgement call made when the change is designed, recorded
  in that change's ADR. When unsure, treat it as touching money.
