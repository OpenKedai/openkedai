## What and why

<!-- What this changes, and the issue it fixes (Fixes #…). For anything bigger than a small fix,
an issue agreeing the approach should come first. -->

## Checklist

- [ ] `pnpm check` passes locally (and `pnpm check:full` if `apps/pos` or its dependencies changed)
- [ ] Anything touching money, tax or rounding has its test written first, and amounts are
      integer sen (no floating point)
- [ ] Every user-facing string is in the i18n catalog, in English, Bahasa Melayu and Chinese
      (`en`, `ms`, `zh-Hans`), and receipt labels fit a 32-column line
- [ ] Commits follow [Conventional Commits](https://www.conventionalcommits.org/)
- [ ] No real customer data, credentials or secrets anywhere in the change
- [ ] If an AI tool wrote a substantial part, I've said so here and reviewed what it produced;
      any code I didn't write has its source and licence stated
- [ ] I've accepted the [contributor licence agreement](https://github.com/OpenKedai/openkedai/blob/main/CLA.md) (the bot asks on your first
      pull request)
