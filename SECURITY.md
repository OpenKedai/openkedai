# Security policy

## Reporting a vulnerability

Please report security problems privately, through GitHub's private vulnerability reporting: on
the repository's **Security** tab, choose **Report a vulnerability**. Don't open a public issue,
pull request or discussion for them.

Include what you can of:

- what the problem is, and what someone could do with it;
- the version (the release tag, or the commit) and how the hub is run (Docker, the Linux
  installer, a cloud service), or the app's device and OS;
- steps to reproduce it, or a proof of concept;
- anything you know about a fix or a workaround.

Leave out real customer data, credentials and secrets; made-up data is enough to show a problem.

OpenKedai is a small project. Reports are read and handled as quickly as the maintainer can,
and you'll hear back in the report's thread. Please give a fix time to ship before you publish
details. There is no bug bounty.

## Supported versions

While OpenKedai is alpha software, fixes go into the newest release only. Update to it before
reporting, if you can.

## Scope

In scope:

- the hub (`apps/server`): its API, the back office, the kitchen display, the customer display,
  the guests' QR ordering page, pairing, sync, backups and the built-in plugins;
- the POS app (`apps/pos`) and the back office's web app (`apps/web`);
- the shared packages under `packages/`, including the plugin SDK (`@openkedai/plugin-sdk`);
- the deploy files and installer under `deploy/`.

Out of scope:

- a shop's own deployment choices that the docs already warn about, such as the hub speaking
  plain HTTP on the shop's network ([HTTPS](docs/self-hosting/https.md)), or a security setting
  turned off on purpose;
- third-party plugins, and other software OpenKedai doesn't ship (report those to their
  authors); problems in a dependency go to its project, but tell us if OpenKedai needs an update
  for one.
