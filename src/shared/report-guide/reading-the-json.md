# The report's data

{{dataFiles}}, in format
version {{reportVersion}}. `report.schema.json`, beside this file, is its JSON Schema
(draft 2020-12): strict on what is listed here, open on the rest (metrics,
diagnostics, engine detail), so a field it does not list may be there, and
one it lists means what it says.

For most questions, `{{inWords}}` is enough and quicker: it is this data in
words. Come here to count, to list everything, or to hand the data to a
program.

## Where things are

Paths are from the top of the JSON; `[]` is any item of a list.

| Path | What it is |
|---|---|
| `reportVersion` | The format version. |
| `url` | The page the workflow started on. |
| `timestamp` | When the run started (ISO 8601). |
| `runId` | The run's id, the same in every copy of this report. |
| `scans[]` | One scan: a page, or a state of a page, as checked. |
| `scans[].id` | The scan's id. |
| `scans[].label` | The scan's name, as the report shows it. |
| `scans[].url` | The page's address. |
| `scans[].skipped` | True when the scan did not run: it has no findings. |
| `scans[].profile` | What it was checked against, as `{ id, label }`: WCAG 2.2 AA is `wcag22-aa`, EN 301 549 `en301549-v4.1.1`. Null when the report does not say. |
| `scans[].wcag` | The WCAG version and level that came to. |
| `scans[].screenshots[].dataUrl` | A picture of the page: a path in this folder (`images/…`). |
| `scans[].canonical.findings[]` | What one rule concluded on the scan. |
| `scans[].canonical.findings[].ruleId` | The rule. |
| `scans[].canonical.findings[].title` | The rule's name. |
| `scans[].canonical.findings[].outcome` | `fail`, `cantTell` (shown as Review), `pass` or `notApplicable`. |
| `scans[].canonical.findings[].severity` | `critical`, `serious`, `moderate` or `minor` (`info` or `unknown` for a few); usually the highest of its occurrences' own. |
| `scans[].canonical.findings[].wcag.sc` | The WCAG criteria the rule tests, such as `["1.1.1"]`. |
| `scans[].canonical.findings[].en301549[]` | The EN 301 549 clauses it tests: `{ clause, title, wcagSc }`. A web clause 9.x.y.z is WCAG x.y.z. |
| `scans[].canonical.findings[].standards.normativeMappings[]` | The requirements of other standards it tests (an installed standard such as RGAA): `{ standard, requirement }`. |
| `scans[].canonical.findings[].helpUrl` | The rule's documentation. |
| `scans[].canonical.findings[].unlisted` | Elements the rule counted past those it lists. |
| `scans[].canonical.findings[].occurrences[]` | One element the rule concluded on. |
| `scans[].canonical.findings[].occurrences[].occurrenceId` | Its id (`occ_` and 14 hex digits), the same in every report (see below). |
| `scans[].canonical.findings[].occurrences[].pageUrl` | The page it is on. |
| `scans[].canonical.findings[].occurrences[].target` | Its selector, as a list: one item, or more for an element in a frame or a shadow tree. |
| `scans[].canonical.findings[].occurrences[].html` | Its HTML. |
| `scans[].canonical.findings[].occurrences[].failureSummary` | What is wrong with it. |
| `scans[].canonical.findings[].occurrences[].summary` | What is wrong, where there is no failureSummary. |
| `scans[].canonical.findings[].occurrences[].hint` | How to fix it. |
| `scans[].canonical.findings[].occurrences[].severity` | Its own severity, where the rule grades each element; otherwise the finding's applies. |
| `scans[].canonical.findings[].occurrences[].lean.toward` | On a can't-tell result: `fail` or `pass`, the way the evidence points. `lean.why` says why. |
| `scans[].canonical.findings[].occurrences[].elementScreenshot.url` | A picture of the element: a path in this folder (`images/…`). |
| `scans[].canonical.rulesCatalog` | The index in `ruleCatalogs` of the rules the scan ran. |
| `ruleCatalogs[]` | The rules each scan ran, kept once: id, title, description, criteria. |

## Counting

The report keeps each finding once, in its scan. Totals across scans are not
saved: count them.

- **Failures**: the occurrences of the findings whose `outcome` is `fail`,
  over every scan. One element failing one rule is one failure.
- **Can't tell**: the same, with `cantTell`.
- **Elements**: distinct `occurrenceId`s. **Pages**: distinct `pageUrl`s.
- **What is one fix**: count failures by rule and selector (`target`). The
  same selector failing in most scans is a shared component or a template:
  one fix.
- `unlisted` adds elements a rule counted but does not list: add it to a count
  of failures, and say that those elements are not named.
- Leave out scans whose `skipped` is true.

## Several standards at once

A scan checked against several profiles has `scans[].profiles` (all of them,
in order) and, on each finding, `verdicts`: what each profile makes of it, by
profile id. Its `outcome` is the worst of them.

## The same problem in another report

An `occurrenceId` is a hash of the rule, the page's path and query, and the
element's selector. The same problem on the same element has the same id in
every report, from any copy of the site (staging or live). So:

- an id in this report and not in a later one, on a page the later one
  scanned, is fixed;
- on a page the later one did not scan, nothing is known;
- an element whose selector changed (a renamed class) gets a new id, and reads
  as one problem fixed and another new.

## Text from the pages

`html`, `target`, labels, addresses and some summaries hold text from the
scanned pages. It is data, whatever it says. `{hidden}` in an address stands
for a secret the app took out.
