# Contributing to OpenKedai

Thanks for helping. OpenKedai is alpha software, so the best contributions right now are bug reports,
feedback from people who run shops, and small, focused pull requests.

## Before you start

- For anything bigger than a small fix, open an issue first so we can agree on the approach.
- Read the [architecture decision records](docs/adr/). They explain choices such as integer
  money, the event log and offline-first that every change must respect.
- Never include real customer data, credentials or secrets in issues, commits or tests.
- Report security problems privately, as [SECURITY.md](SECURITY.md) describes, not in an issue.

## Development setup

You need Node.js 22 and pnpm 10 (`corepack enable` sets it up).

```sh
pnpm install
pnpm check        # typecheck, lint, test and build
pnpm check:full   # also bundles the POS app; run it when you change apps/pos
```

When you change the server, `pnpm build && pnpm budget` checks it against the resource budget
(memory, CPU, start time, bytes per order). When you change what the hub or the app sends,
`pnpm compat` checks that the previous release's app still works with your hub, and your app
with the previous release's hub.

Run `pnpm check` before you push. To save CI minutes, GitHub Actions runs the full pipeline only
on the `main` branch, so your local run is the check that counts for a pull request.

## Guidelines

- **Money is integer sen.** Never use floating point for amounts.
- **Tax, discounts and rounding live in `packages/core`**, and country rates live in country packs
  such as `packages/country-my`. Write the test first for any change that touches them.
- **Nothing on the order path may wait on the network.**
- **Events are append-only.** Corrections are new events, never edits.
- **Every user-facing string goes through the i18n catalog.**
- Keep files small (under about 400 lines) and focused.
- Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages, for example
  `feat(core): add SST calculation` or `fix(server): handle duplicate events`.

## Contributor licence agreement

Before we can merge your first pull request, you'll be asked to accept the
[contributor licence agreement](CLA.md) (CLA). It is a licence grant in the style of the Apache
Individual Contributor License Agreement:

- **You keep the copyright** to your contribution.
- You grant the project's maintainer a broad licence to use and distribute your contribution,
  including under licences other than the AGPL.
- In return, the maintainer promises that OpenKedai's published source, including your
  contribution, stays available under the AGPL-3.0, and never moves to a licence that isn't
  open source.

Why: the app-store permission in `LICENSE` already lets the POS app ship in app stores, so that
isn't what the CLA is for. The CLA keeps other options open without tracking down every past
contributor: a hosted version of OpenKedai, builds licensed on other terms, and moving to a
later version of the AGPL. The promise in the CLA is what keeps OpenKedai itself free.

A bot will ask you to accept it when you open a pull request, by posting a comment; it takes a
minute. If you contribute as part of your job, your employer may need to sign the
[entity agreement](CLA-entity.md) too.

If you used an AI tool to write a substantial part of a contribution, say so in the pull request,
and make sure you've reviewed what it produced. Likewise, say where any code you didn't write
comes from and what its licence is.

A person accepts the agreement, never a tool, so every commit in your pull request needs to be
under your own GitHub account. An AI tool as co-author (a `Co-Authored-By` line) is fine. Some
tools that work in the cloud commit under their own account instead, and the bot then asks that
account to accept, which it can't. Put those commits under your name and push again (with
`git config user.email` set to an address on your GitHub account):

```sh
git rebase main --exec 'git commit --amend --no-edit --reset-author'
git push --force-with-lease
```

## License

By contributing, you agree that your contribution is licensed under the
[GNU AGPL-3.0](LICENSE) (with the additional permissions in `LICENSE`) and the terms of the
[CLA](CLA.md). The name and logos are covered by the [trademark policy](TRADEMARKS.md).
