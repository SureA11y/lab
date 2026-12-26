# Engine Capsule: Design Notes

> Status: **proposed**. Step 0 of §8 is built. The trial adapters of §3
> (axe-core, HTML_CodeSniffer, Alfa) are on the `engine-trials` branch.
>
> One API between the lab and whichever engine it runs. All that is specific
> to an engine lives in its **capsule**; the rest of the lab knows only the
> API.

## 1. Motivation

The lab scans with surea11y (`@surea11y/core`). Most of what the lab does has
nothing to do with which engine that is: it drives a page through a
workflow, asks for a scan, and reports, compares and keeps the results.

There is already a facade (`src/server-side/a11y-engine.js`) and an adapter
for surea11y. Scans go through them. Parts of what comes before and after a
scan do not: they read surea11y's own result, or assume every engine reports
as surea11y does.

## 2. Goals

- **G1** Nothing changes for whoever uses the lab with surea11y: what it does,
  how it is used, its files, commands, exit codes, reports and scores.
- **G2** The lab has one API for everything it needs of an engine. Adding an
  engine is adding its capsule.
- **G3** What an engine cannot do is said, never hidden or guessed.
- **G4** surea11y is the lab's engine: the default, and the one the lab
  gets the most from (§6).

Not goals:

- Several engines in one run, or a choice of engine in the app. The lab runs
  one engine at a time, named in `a11y-engine.config.json` as today.
- The same findings or scores from every engine. They check different things.
- Another engine in the browser extension.
- Renaming the lab. *surea11y* names the family; `@surea11y/core` is the
  engine.

## 3. What the trial showed

axe-core and HTML_CodeSniffer were added as adapters, with no change to the
rest of the lab but one test's list of engines. Workflows, scopes, EN 301 549
V4.1.1, live runs, the runner, reports, the conformance report and comparing
two runs of one engine worked with both. These did not:

| Gap | Seen |
| --- | --- |
| Reports of two engines compare as if they were one's | the same pages, surea11y then axe-core: 7 new, 8 fixed, exit code 3, no warning |
| Findings are grouped by WCAG criterion for surea11y only | "78 criteria met" counts axe-core's rules |
| An engine without a list of rules reads as one that checks nothing | the conformance report says "Only a person can check this" of criteria HTML_CodeSniffer checks |
| SARIF, JUnit, EARL and their baselines read core's result | none for another engine |
| The app does not read what the engine supports | it offers RGAA, WAI-ARIA and EN 301 549 V3.2.1, and the run then stops |
| A field the engine cannot apply is dropped in silence | element screenshots (axe-core), rule ids and tags (HTML_CodeSniffer) |

### Alfa

Alfa checks a snapshot of the page in Node. Its adapter needed one thing the
lab did not give: the scan's time limit, now passed to every adapter as
`timeoutMs`. An audit keeps its thread busy to the end and can take half a
minute on a large page, so it runs in a worker the adapter can stop. It has
its adapter's tests and no more: no workflow has been run with it.

### QualWeb, not tried yet

What to know before writing its adapter:

- Run its ACT rules (`@qualweb/act-rules`, with `qw-page` and `util`) in the
  open page. Its own runner, `@qualweb/core`, opens the address again in
  another browser and loses the login and the steps taken.
- It writes `qw-*` attributes into the page, to be removed after the scan.
- It fails on ids with an apostrophe and on pages that require Trusted Types.
- A result's criteria are in `metadata['success-criteria']`, each name
  starting with its number, with its level beside it. Findings above the
  scan's level have to be left out by the adapter.

## 4. The model

```
 the lab ── engine API ── capsule ── the engine
 workflows                surea11y    @surea11y/core, its binding, its packs
 reports                  axe         axe-core
 comparisons, exports     ...
```

The lab owns the API, and the capsule does the translating, both ways. The
lab never reads an engine's own result, names an engine in a condition, or
imports anything from a capsule.

Today's adapter becomes the capsule: a folder for each engine, holding its
adapter and all it needs.

## 5. The API

### 5.1 What the capsule says of itself

- Its id, name and version.
- The standards it checks, one by one. Today it gives `level`, `version` or
  `standard`, which cannot say that an engine has RGAA and not WAI-ARIA.
- The scan step's fields it applies, and the options each one takes.
- What its results hold: passes, can't tell, severities, confidence.
- Its rules, and the criteria each one checks, or that it has no such list.

The app offers what the capsule says. A saved workflow that asks for more
still opens; the run says what the engine cannot apply. A standard it cannot
check stops the run before it starts, as today.

### 5.2 What the lab asks

One scan request, the same for every engine: the standard, best practices,
rules and tags to include or leave out, scope, iframes, language, time limit.
Options of one engine alone go under that engine's name, as the
`engineOptions` of the config file do.

### 5.3 What the capsule gives back

The canonical model (`src/server-side/canonical-model.js`), checked on every
scan: findings with an outcome, the criteria they bear on, and the elements
found, each with its selector, iframes and shadow hosts. What an engine does
not know is left out, not filled in: no severity is *unknown*, not *moderate*.

### 5.4 What the lab does with it

The same for every engine, from the canonical model alone:

- **Grouping by criterion.** Done after the capsule, for an engine that gives
  findings by rule. surea11y gives its own grouping, which is kept as it is.
- **Scores, coverage and the conformance report.** With no list of rules, a
  criterion with no finding is *not known to be checked*.
- **Comparisons.** Two engines' reports are not compared as one's (§8).
- **Exports and baselines.** core's renderers took axe-core's findings once
  put in their shape. SARIF names its tool `surea11y` with no option to
  change it, so core needs one. surea11y's exports go on being made from
  core's own result.
- **Pictures of elements.** Taken by the lab from an element's selector where
  the capsule takes none. Not tried yet.

### 5.5 What stays shared

Some surea11y packages serve the lab whatever the engine: the test procedures,
the wait for a page to be ready, EN 301 549's table of clauses, the export
renderers. They are libraries, not the engine, and stay outside the capsule.

## 6. surea11y's place

surea11y is part of the family, and the lab may make the most of that, by one
rule: **the lab asks what a capsule offers, never which engine it is.**

The API has a required part, which any engine can meet, and optional features.
surea11y's capsule offers all of them, and new ones can be added for it as
core grows:

- the steps to check a can't tell finding, and which way it leans;
- margins, and a severity for each finding;
- standards applied in full, and several in one scan;
- the hooks put in a page before its own scripts;
- results in several languages.

Another engine that offers one gets the same treatment. So surea11y leads by
what it does, the lab has one path through its code, and a feature that only
surea11y has still has its place in the API.

surea11y is also the engine the lab installs, starts with and documents. Any
other is a choice someone makes on purpose. Its brand mark in reports stays
its own. A report never makes another engine look worse than it is: a missing
feature is stated as missing.

## 7. Keeping surea11y as it is

This is the main risk, so it comes before any change.

1. **What the lab produces**, compared with `npm run output:diff`: the example
   workflows, every scan option, a batch, a merged scan and comparisons, run
   with the version before and the version after, with their payloads,
   exports, conformance reports, summaries, logs and exit codes. Every step
   must give the same. The version before is the record: files kept as a
   reference would change with each engine, browser or machine.
2. **The app's views**, compared with `npm run visual:diff`.
3. **Saved files**: reports, workflows, baselines and the saved library made
   before still open, compare and run.
4. **One set of tests for every capsule**, surea11y's first.
5. **A test of the boundary**: no file outside surea11y's capsule imports the
   engine or names it in a condition. §5.5's packages are listed as allowed.

A step that changes any of it is wrong, unless the change was agreed first.

## 8. Order of work

Each step stands alone, and can be the last one.

| Step | What | Changes with surea11y |
| --- | --- | --- |
| 0 | The comparison of what two versions produce (§7) | none |
| 1 | Comparing reports of two engines warns, or is refused | none |
| 2 | Capsules say what they support, and the app and runner follow | none |
| 3 | surea11y's code moves into its capsule, and the boundary test holds it there | none |
| 4 | Grouping by criterion, coverage and wording for engines that need it | none |
| 5 | Exports and baselines from the canonical model | none |
| 6 | Pictures of elements for engines that take none | none |

Steps 1, 2 and 4 are the ones that stop a wrong result. The trial adapters are
the test of each.

## 9. Open points

- **Two engines' reports: warn or refuse?** A warning in the app, where a
  person reads it, and a refusal in the runner, whose exit code decides a
  build, is the proposal.
- **Do the trial engines ship?** Either as capsules the lab supports, or only
  as test material that proves the API.
- **Capsules from outside.** The facade only finds adapters in the lab's own
  folder, and the lab's license does not allow changing it. For others to add
  an engine, a capsule would have to load from a package of its own, and the
  API be kept stable for them.
- **The name.** *Capsule* here; the code and CONTRIBUTING.md say *adapter*.
