# surea11y-lab

[![CI](https://github.com/SureA11y/lab/actions/workflows/ci.yml/badge.svg)](https://github.com/SureA11y/lab/actions/workflows/ci.yml)
[![License: PolyForm Strict 1.0.0](https://img.shields.io/badge/license-PolyForm%20Strict%201.0.0-blue)](LICENSE)

Tools around [surea11y](https://www.npmjs.com/package/@surea11y/core) for
checking the accessibility of websites: not one page at a time, but the way
people use them, through logins, forms, menus and carts, and over time, so you
see what a release fixed and what it broke.

- **The lab app.** Build a workflow in the browser (open a page, accept the
  cookie banner, log in, add to cart, scan each state on the way), run it,
  read the report, and compare reports: two side by side, or up to 24 as a
  dashboard of what changed between them.
- **The runner.** The same workflow from the command line, with no window:
  for a nightly run that compares itself with the last one, a check on every
  pull request, or a batch over a list of pages.
- **Conformance reports.** An Accessibility Conformance Report (VPAT 2.5,
  WCAG and EN 301 549) as HTML and Word, drafted from the runs and finished
  by a person in the app, criterion by criterion; the review carries on to
  the next release. The draft never says "Supports": that is a person's
  call ([how](docs/use-cases/write-a-conformance-report.md)).
- **Formats you can build on.** Workflows, reports, comparisons and diffs are
  JSON with published schemas, so other tools can write the workflows and read
  the results: an issue tracker, a dashboard, a script.
- **Ways to run it anywhere.** The app, a command line, an HTTP API and a
  GitHub Action.

![The lab's compare section: release 2 of the demo shop against release 1, accessibility improved, 9 failures down to 2](docs/assets/screens/app-compare.png)

<details>
<summary>Watch a run, its report and a comparison (a 22-second animation)</summary>

![The lab app loads the demo shop's shopping flow and runs it: the log fills, a live preview shows each scan as it finishes, and the run ends with 8 failures in 8 elements across 4 scans. Then a report of the shop's tour, each page's failures and questions with a screenshot, and the comparison of release 2 with release 1: accessibility improved, 9 failures down to 2.](docs/assets/screens/demo.gif)

</details>

[Example reports](docs/gallery/README.md): two reports and a comparison of
the demo shop, each one file that opens in any browser.

Scans check against WCAG 2.2 (A, AA, AAA) and EN 301 549 (V4.1.1 and
V3.2.1), with surea11y applying each standard in full.

## How far to trust it

What the lab finds, surea11y finds, and surea11y is checked against the
W3C's own test cases for accessibility rules
([ACT](https://www.w3.org/WAI/standards-guidelines/act/rules/)). On the 957
cases of the 60 rules it implements, it flags none that the W3C marks as
passing or not applying. It misses 18 of the cases the W3C marks as failing,
most of them judgement calls. Where it cannot decide, it says so ("can't
tell") and gives the steps to check by hand, rather than guessing.

Those are results on those cases, not a promise for every page. Automated
checks cover only part of WCAG, so a report with no failures is not a claim
that a site conforms.

These figures are from 26 October 2026. The current ones are in
[core's README](https://github.com/SureA11y/core#checked-against-the-act-corpus).
The [EARL implementation report](https://surea11y.github.io/act-report/act-report.jsonld)
has the outcome of every case, and
[ACT_RULE_MAPPING.md](https://github.com/SureA11y/core/blob/main/docs/ACT_RULE_MAPPING.md)
lists each miss with the reasoning. Every report and comparison links there
too, beside the engine's name.

## Quick start

Requires Node.js 24 or later.

```bash
npm ci
npm start
```

Open http://127.0.0.1:3000, type a page's address, and press **Run**: the
default workflow scans the page. [Getting started](docs/getting-started.md)
goes from there to a workflow of your own, a run from the command line, and a
comparison.

To try everything on a site made for it, the examples come with a small demo
shop that has accessibility problems on purpose:

```bash
node examples/serve-demo-site.js &
node src/cli/run-workflow.js examples/specs/shopping-flow.spec.json
```

## Documentation

| Start here | |
| --- | --- |
| [Getting started](docs/getting-started.md) | Install, a first scan in the app, a first run from the command line |
| [Use cases](docs/use-cases/README.md) | Some of the things the lab is good for, each step by step: auditing a flow, nightly regression runs, a pull-request check, comparing releases, many pages at once, standards, issue trackers, dashboards, running it as a service |
| [Examples](examples/README.md) | Runnable workflows, a demo site, integration scripts, a CI workflow |
| [All the documentation](docs/README.md) | Every guide and reference, by what you want to do |
| [Roadmap](docs/roadmap.md) | What is planned and not built yet |

## What is in the repository

```
server.js            The lab app's server and its HTTP API
src/js/              The app: workflow builder, report view, Compare, Queue
src/workflow/        The workflow engine and the step definitions
src/server-side/     Running scans in a browser, surea11y, metrics, the queue
src/shared/          Code the app, the server, the runner and the extension share
src/cli/             The command-line runner
src/report/          The downloadable report and comparison
extension/           The browser extension
schemas/             The published JSON Schemas
examples/            Runnable examples and the demo shop
docs/                Guides and references; docs/design/ holds the design notes
```

## Contributing and security

[CONTRIBUTING.md](CONTRIBUTING.md) covers setting up, testing and how the code
is organised. [SECURITY.md](SECURITY.md) explains what the lab trusts (its
server has no login) and how to report a vulnerability. Changes are listed in
[CHANGELOG.md](CHANGELOG.md).

## License

Copyright (C) 2026 Jorge Rumoroso. The lab is source-available under the
[PolyForm Strict License 1.0.0](LICENSE): you may read it, and run it as it is
for any noncommercial purpose, such as personal study, testing and research,
or in a charity, school or public body. You may not change it, build on it,
redistribute it, publish it (to npm or anywhere else) or use it commercially.
For any other use, ask for a license. The engine it is built on,
`@surea11y/core`, is under the Mozilla Public License 2.0.
