# Contributing

Thank you for helping. This explains how to set up, how the code is
organised, and what a change needs before it is merged.

## Proposing a change

- **A bug or an idea:** open an issue; the forms ask for what helps.
- **A wrong finding, or a problem missed:** that is surea11y's, the engine
  the lab runs: report it to [SureA11y/core](https://github.com/SureA11y/core/issues).
- **A security problem:** report it privately ([SECURITY.md](SECURITY.md)).
- **A change of some size:** open an issue first, to agree on the approach
  before the work.

A pull request says what it changes and why, comes with its tests, and keeps
the whole suite passing; the template lists what to check. The lab is not
open source ([LICENSE](LICENSE)), so a contribution is accepted only with the
right to use it as part of the lab: by sending one, you grant Jorge Rumoroso a
perpetual, worldwide, irrevocable, royalty-free license to use, change,
distribute and sublicense it under any terms, including a later open-source
license, and you confirm you have the right to grant it.

## Setting up

Node.js 24 or later, and npm.

```bash
npm ci
npm run dev        # builds the assets, then starts the server, restarting it on changes
```

`npm run dev` restarts the server whenever a server file changes, which
interrupts a batch in the queue; `npm start` does not restart. The watcher
polls modification times (`legacyWatch` in `nodemon.json`): on Windows, the
default watcher also reports files that were only read.

The demo shop (`node examples/serve-demo-site.js`) is a site to try changes
on; [the examples](examples/README.md) run against it.

## Tests

```bash
npm test             # every unit and DOM test (jsdom), without a browser
npm run test:dom     # the tests that drive a real browser
```

A change comes with tests for what it changes, and the whole suite passes.
For a change to the app, check it in a browser too: the tests do not see
layout, focus or what a screen reader announces.

For a change to how the app looks, or to its CSS, see what it changed:

```bash
npm run visual:diff          # the working tree against HEAD
npm run visual:diff -- main  # against another branch or commit
```

It captures every view and dialog of the app (light, dark, phone width,
forced colours) and the exported report, at both versions, on this machine,
and lists the views that differ; `dist/visual-diff/index.html` shows each one
before, after, and where it changed. A refactor should change nothing; a
design change, only the views it meant to. `--fail` exits 1 when anything
differs. It takes a few minutes.

For a change that should leave what the lab produces as it is, such as a
refactor, see that it does:

```bash
npm run output:diff          # the working tree against HEAD
npm run output:diff -- main  # against another branch or commit
```

It runs the same workflows with both versions, on this machine and with the
same engine and browser, and compares all they give: payloads with their
findings and scores, exports, conformance reports, comparisons (with a
baseline the other version saved, too), logs, exit codes, and what the server
says of the engine and the steps. It lists the files that differ, and
`dist/output-diff/changes.diff` shows how. `--fail` exits 1 when anything
differs. It takes about a minute. It does not run the app's queue or the
saved library, and leaves how things look to `visual:diff`.

## How the code is organised

| Folder | What lives there | Loads as |
| --- | --- | --- |
| `src/workflow/` | The workflow engine (`workflow-engine.js` runs a list of steps), what each step does (`steps/`, one module per kind of step, a handler per step type), the helpers they share (`engine/`), and `action-definitions.js`, the one definition of every step | Node |
| `src/server-side/` | Running scans in a browser, the engine facade and surea11y's adapter, metrics, the queue | Node |
| `src/cli/` | The command-line runner | Node |
| `src/shared/` | Code the server, the app, the runner and the extension all use: reports, diffs, run specs, schemas | Node and browser (UMD) |
| `src/js/` | The app | Browser (ES modules) |
| `src/report/` | The downloadable report and comparison | Browser |
| `extension/` | The browser extension; its copies of shared modules come from `npm run build:extension-shared` | Browser |

`src/shared/tier-boundaries.test.js` keeps the tiers apart: browser code does
not reach into the server, and the server does not reach into the app.

Some files are generated, and their tests fail when they are out of date.
Starting the app builds only the report's assets, which are not committed;
the others are committed, so they are built by their command, not by
starting the app:

| Run | When you change | It writes |
| --- | --- | --- |
| `npm run build:action-docs` | A step's definition, or a schema's source | `docs/step-definitions.html`, `docs/configuration_contract.json`, `schemas/*.json` (the same on every machine: a scan step lists the lab's own profiles and its own packs', not the other packs installed or named in `A11Y_PACKS`) |
| `npm run build:extension-shared` | A shared module the extension uses, or the packs installed | `extension/*.js` copies; the packs' script and standards in `extension/engines/vendor/` (not committed: they come from the packs installed, the lab's and `A11Y_PACKS`') |
| `npm run build:report` | The report's styles or script | `src/report/*.min.*` (not committed) |

### Styles the app and the report share

The downloadable report draws much of what the app draws (the scans, their
tables and screenshots, the metrics), so its stylesheet must carry the same
rules. Write such a rule once, in the app's stylesheet (`src/css/`), between
markers, and `npm run build:report` copies it into the report's styles:

```css
/* report:shared:start - what it is for */
.screenshot-preview--contexts { ... }
/* report:shared:end */
```

Rules only the report needs (its page, its header, its theme switch) stay in
`src/report/report.css`. `src/report/report-style-parity.test.js` fails when a
block is left open, when a shared rule is also copied into `report.css`, and
when the app styles a class the report's markup uses without the report getting
the rule. A rule that is only for the app's own screens (editing, the live run)
goes on that test's `APP_ONLY_ON_REPORT_CLASSES` list, with the reason.

## Writing

Code comments, documentation and messages say what something does and why,
in plain words. The app's messages say what happened and what to do about it.
User-facing text follows the same accessibility the lab checks for: labels
for every control, text alternatives, no meaning carried by colour alone.

## Design notes

A feature of some size starts with a note in `docs/design/`: the problem, the
options, what was chosen and why, and what was left out on purpose. They stay
as the record of how it came to be.

## The engine

The lab runs one engine: surea11y, [`@surea11y/core`](https://github.com/SureA11y/core).
What a scan finds, and how, is core's: a change there belongs in core, not
in the lab. The lab's side of it is its adapter,
`src/server-side/engines/a11y-labs-engine.js`.

The rest of the lab does not know which engine it runs. The server, the
runner, the workflows and the app talk only to the engine facade,
`src/server-side/a11y-engine.js`, which hands them the canonical result
model (`src/server-side/canonical-model.js`) whatever the engine.

## Adding a standard

A standard besides WCAG comes as a pack for surea11y core (core's
[`docs/PACKS.md`](https://github.com/SureA11y/core/blob/main/docs/PACKS.md)):
EN 301 549's is `@surea11y/pack-en301549`. The lab loads every
`@surea11y/pack-*` package it depends on, and any named in `A11Y_PACKS`
(`src/server-side/standard-packs.js`), and learns each standard from its
pack: its profiles become scan targets and options of the scan step's
Profile field, and, with a core that has test procedures, its requirements
become sections of Review conformance and of the manual review checklist,
each with how to check it by hand. A requirement that restates a WCAG
criterion is reviewed as that criterion. Reports show any standard's
requirements from the findings' `standards.normativeMappings`: pills,
groupings, the criteria table and comparisons; EN 301 549's and an older
report's RGAA criteria keep the fields they have always had (`en301549`,
`rgaa`). So adding a standard is adding its
pack to `package.json`; nothing else in the lab changes. A document of the
standard's own (France's accessibility statement for RGAA, say) is the one
part that would be new code; the VPAT stays WCAG's and EN 301 549's.

`test-fixtures/pack-sample` is the pack core's generator writes
(`surea11y-pack new --kind standard`), and `src/js/standard-packs.browserspec.js`
installs it and goes through the app with it: a standard the lab has no code
for. `src/shared/standards-baseline.test.js` holds WCAG's and EN 301 549's
outputs (the VPAT, the review's rows, the profiles) to what they were before
the standards came from packs, and
`src/js/standards-display-baseline.dom.test.js` how reports show WCAG, EN 301
549 and RGAA. Neither holds the procedures' content, which is core's and
the packs': a procedure reworded, added or removed there is shown by the lab
once its dependencies are updated, and no test of the lab fails for it.

## Adding an engine

An engine is an adapter: a file in `src/server-side/engines/` whose name
ends in `-engine.js`. The facade finds every adapter there when it loads,
and runs the one `engineId` names in `a11y-engine.config.json`. Adding an
engine is adding its adapter and naming it there; nothing else in the lab
changes. `src/server-side/a11y-engine.new-adapter.test.js` shows it, with
the least adapter there can be (`src/test-support/stub-engine.js`).

An adapter must export:

- `engineId`: its id, lowercase letters, digits and dashes;
- `runOnPage(page, options)`: scans a Puppeteer page and returns
  `{ canonical }`, the findings in the canonical model. `options` holds
  what the scan step asks for: `selection` (the conformance target),
  `runOnly`, `wcagLevel`, `contextSelector`, `excludeSelectors` and
  `engineOptions`;
- `capabilities`: `selectsBy`, how it is told what to check (`standard`
  when it applies a standard in full, as surea11y does, `tags` when it is
  given the standard's tags), and `actions.a11yScan`, the scan step fields
  it takes.

It may also export, and the facade has a default for each it leaves out:

| Export | What it does | Without it |
| --- | --- | --- |
| `engineName`, `engineVersion` | Its name and version, in reports | its id, no version |
| `getRulesCatalog()` | Its rules, for the catalog and the step editor's rule id check | no catalog, no check |
| `getSelectableRuleIds()` | Rule ids a step may name that the catalog leaves out | |
| `ensureInjected(page)` | Puts its script in the page before a scan | |
| `getRulesForRunOnly(page, runOnly, options)` | The rules a scan ran | none listed |
| `preparePage(page, { hooks })` | Readies a page before its first navigation | |
| `pageHooksFrom(value)` | Reads `A11Y_CORE_HOOKS` for `preparePage` | |
| `ownResult(native)` | Its own result, which the SARIF, JUnit and EARL exports and baselines are built from | no exports |
| `saveHtmlReport(model, meta)` | Its HTML report for a scan | no HTML report |
| `capabilities.namesEn301549Clauses` | It names EN 301 549's clauses itself | the clauses of the version the scan targeted |

The SARIF, JUnit and EARL exports and the baselines are made with core's
renderers from core's own result, so an engine without `ownResult` has
none of them. The browser extension is surea11y's alone: it does not take
other engines.
