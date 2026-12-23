# A report as a package

A downloaded report needs no lab: it opens without a server, offline, with
all its pictures — the page and workflow screenshots and the pictures of
each flagged element (fail and can't tell). The pictures stay files, which
whoever gets the report can open, reuse and share on their own.

## The downloads

In the run workflow and open report sections, the report's download button:

| Option | What you get |
|---|---|
| **Download report** (zip) | The whole report: `<name>.html`, `styles/report.css`, `images/`, `<name>.a11y-report.json` and `<name>.a11y-config.json`, with how to read it (`HOW-TO-READ.html`, `AGENTS.md`, `agent/`). Open the HTML in any browser; load the zip in the app (open report, compare). |
| Download all scans (zip) | The same, with the scans the tag, context and profile filters hide. A merged scan still holds only the contexts picked in the context filter, and each scan the profiles shown. |
| Download as a single file | One `.html` with its styles and pictures inline, and how to read it as its last section. Above 50 MB it asks first, as a browser is slow to open a file that large, and offers the zip instead. |
| Conformance report | An Accessibility Conformance Report in the layout of the VPAT 2.5 (WCAG and EU edition), as one `.html`: a table per WCAG level and the EN 301 549 chapters, drafted from the report. The draft never says "Supports": a failure is "Does Not Support", nothing to apply to is "Not Applicable", and the rest "Not Evaluated" until a person decides ([design](design/conformance-report-design.md)). |
| Conformance report (Word) | The same report as a `.docx`, for teams that edit and sign it in Word: headings for its parts, a caption before every table, header rows that repeat on every page. |

Each download lists its steps in the activity panel as it goes, with
Cancel; a single file over 50 MB asks there first (`docs/design/activity-panel.md`).

There is no JSON-only download: the zip holds the report's JSON, for scripts
and tools as well as for the app, so every download a report has is complete.

## The package

```
Checkout.zip
├── Checkout.html               the report, to read
├── styles/report.css
├── images/
│   ├── 3f2a…e1.jpg             a page screenshot
│   └── 9c04…7b.png             an element picture
├── Checkout.a11y-report.json   the report, to load in the app
├── Checkout.a11y-config.json   the configuration it ran
├── HOW-TO-READ.html            how to read it, for someone new to accessibility
├── AGENTS.md                   where an agent starts
└── agent/                      what an agent or a tool needs to read it
```

`HOW-TO-READ.html`, `AGENTS.md` and `agent/` are written for the report they
go with, from the lab's report guide (`src/shared/report-guide/`,
`report-kit.js`): what the report means and does not say, what to do next,
the report in words (`agent/report.md`), its criteria in plain words, where
everything is in its JSON, and the JSON's schema
([design](design/report-guide-design.md)).

Each picture is stored once, named by its content (the first 20 hex digits
of its SHA-256) and its type, so a picture the report shows a hundred times,
or in its HTML and its JSON, is one file. The JSON names it by its path in
the package wherever the report held it: a screenshot's `dataUrl` or
`publicUrl`, an occurrence's `elementScreenshot.url` and, for a finding
made with the text spacing applied, `elementStateScreenshots[].url`, and so
on, e.g.
`"elementScreenshot": { "url": "images/9c04…7b.png" }`.

Packing (`src/js/report-package.js`, `packPayloadImages`) turns into such a
path every string in the report that is a picture: an inline data URL (a page
screenshot), a link the lab serves (`/reports/...`, an element picture,
fetched once) or a link the app made from a package it loaded (`blob:`). A
`/reports/` link to something that is not a picture (an HTML report) is left
as it is. A picture the lab no longer has keeps its link and is logged.

## One format wherever a report is saved

A report saved anywhere is in this format, and loads anywhere: the open
report section, Compare, or a package's own HTML.

- **Download report**, in the run workflow and open report sections: the package
  above.
- **Compare → Download with the reports (zip)**: the comparison's HTML,
  `comparison.json`, and each report under `reports/` as a package's JSON,
  their pictures in one shared `images/` folder (`writeComparisonZip`), and
  how to read the comparison: `HOW-TO-READ.html`, `AGENTS.md` and `agent/`,
  with `comparison.md` (the comparison in words) and the schemas of both
  JSON files (`buildComparisonKit`). A
  report Compare loaded from a package shows its pictures from `blob:`
  links that only live in the page; saved as they were, it would load back
  broken, so they are packed again. The open report section loads such a zip's
  reports too.

- **Queue → Download all**: the batch's folder, which the lab keeps as a
  package (`src/server-side/batch-package.js`): each run's result, its
  `images/` shared by all of them, `batch.json` and `metrics.jsonl`, and how
  to read the batch: the runs in a table, the criteria they fail together,
  and the report guide's sections for reading each result, read one result
  at a time (`batchKitFiles`). Compare leaves the kit's `agent/` folder out
  when it loads such a zip. **A run's
  Download** is its own package: its result and only the pictures it names,
  and how to read it (`HOW-TO-READ.html`, `AGENTS.md`, `agent/`), unless its
  result is too large to read whole.

What a comparison or batch zip does not have is each report's own HTML: that
is drawn from the report view, one report at a time. A report in either opens
in the app, and downloads from there as a whole package.

## What the JSON says

The report's JSON (`*.a11y-report.json`, and a CLI run's `payload.json`) is
described by `schemas/report.v4.schema.json` (`schemas/report.v3.schema.json` for one saved before version 4), so something outside the lab (a
dashboard, a script, a tool that files tickets) can read it without reading
the lab. It is strict on what such a reader relies on and open on the rest
(metrics, diagnostics, engine detail), which grows with the lab.

- `reportVersion` is `4`. A report without one is version 1, saved before.
- Each finding is written once, in its scan (`scans[].canonical.findings`).
  A merged scan says in `scans[].contexts[]` what each rule came to in each of
  its contexts (`outcomes`) and their scores (`metrics`), so the app can show
  one alone or unmerge it. From a Merged scan step told to keep them, it has
  each context's whole scan instead (`scans[].contexts[].scan`): their findings
  are the merged scan's again, so do not count them. A context marked `filteredOut`
  was not picked in the context filter when the report was downloaded: the scan
  has only its name, address and tags.
  The findings by outcome across scans, one rule merged across them, are not
  saved: whoever needs them builds them from the scans, as the app and the
  CLI's summary do. Version 2 also saved them, as `findings` (and the app's
  copy as `a11yGlobalFindings`): two thirds of a large report.
- An occurrence does not repeat itself: `summary` is left out when it is its
  `failureSummary`, and `evidence.engineNode` (an engine's own record of the
  element) holds only what the occurrence does not say, so it is gone for
  surea11y's findings and keeps an older report's extra detail from another
  engine. Read
  `failureSummary`, and `summary` only when there is no `failureSummary`.
- Each scan says what it was checked against: `profile` (`{ id, label }`,
  e.g. `{ "id": "en301549-v4.1.1", "label": "EN 301 549 V4.1.1" }`, or a WCAG 2.2 level
  as `wcag22-aa`) and `wcag` (`{ version, level }`, what that came to).
  A scan of several profiles at once also has `profiles`, every one in the
  order they ran, its WCAG level first (`[{ "id": "wcag22-aa", … }, { "id":
  "wai-aria-1.2", … }]`), with `profile` the first standard among them; and
  `profilesNotRun` (`[{ id, label, reason }]`) when some did not run. Each
  of its rule findings (`findingsSource` `atomic` or `both`) has `verdicts`,
  what each profile makes of it (`{ "wcag22-aa": "cantTell", "wai-aria-1.2":
  "fail" }`), its `outcome` being the worst, and `checkOutcome`, the rule's
  own. A scan of one profile has none of these.
- Each occurrence in `scans[].canonical.findings` has an `occurrenceId` (`occ_` and 14 hex digits): the same
  issue on the same element of the same page has the same id in every
  report, whatever the site's origin, so a staging run and a live one name it
  alike. It is a hash of the rule, the page's path and query (with a hash
  that routes a single-page app, such as `#/cart`), and the
  element's target, which is what comparisons match occurrences on, and
  compared occurrences carry it (in `diff.json` too). Its limit: an element
  whose selector changes (a renamed class) gets a new id, and reads as one
  issue fixed and another new.

A version 3 report kept each scan's rule catalogue in the scan
(`canonical.rules`), the same one again in every scan: half of a long run's
report. Version 4 keeps each catalogue once, in `ruleCatalogs`, which each
scan names by index (`canonical.rulesCatalog`), and the engine's raw rollups
(`canonical.diagnostics.engine.rulesResults`, which the findings hold) only
in a debug run. The app opens a version 3 report as it is, and saves it as
version 4.

A version 1 report recorded `wcagLevel`, `wcagVersion` and
`conformanceProfile` instead, and no ids. The app opens it as version 4
(`src/shared/report-format.js`, `upgradeReport`), giving its occurrences the
ids they would have had, so it shows, merges and compares like a new one; a
report merged from it, or saved again, is version 4. A version 2 report
opens the same way: its `findings` are dropped (the scans hold them) and its
occurrences lose what they repeat (`upgradeReport`).

The other files the lab writes for other software have schemas beside it:
`schemas/comparison.v1.schema.json` for a comparison zip's `comparison.json`,
and `schemas/diff.v1.schema.json` for a CLI run's `diff.json`. All of them are
generated from `src/shared/report-schemas.js` by `npm run build:action-docs`.

## The configuration it ran

A report run from the app keeps the configuration it ran, as "Save
configuration" writes it (URL, workflow, custom steps; masked values
removed): in its JSON as `config`, and in its package as
`<name>.a11y-config.json`. A queue batch keeps its own, with every Batch
row, in its folder (`docs/design/workflow-queue-batch-design.md` §6), so Download
all carries it.

**Load config** takes a zip or a report as well as a configuration:

- a zip: its `.a11y-config.json` (the one nearest the top); failing that,
  one rebuilt from its `batch.json` (a batch saved before batches kept
  theirs); failing that, the `config` of a report in it;
- a report's JSON: its `config`. A report saved before reports kept it says
  so.

Hidden values, such as passwords, are never saved: the status asks to type
them again.

## Loading it

The open report section takes a zip as well as JSON, picked or dropped. Each
report in the zip is staged on its own, named "zip › report". Compare reads
zips the same way (`readCompareZip`), and a comparison bundle's reports too.

Before a report's JSON is parsed, each `"images/<name>"` in it that the zip
has becomes a `blob:` link to that picture's bytes (`imageUrlsFromZip`,
`resolveImageRefs`). The links live as long as the page. Downloading a
report loaded this way packs its pictures again: `blob:` links are fetched
like the lab's.

Reports saved before packages load as they always did: pictures inline, or
links the lab serves.

A JSON opened without its zip is named, in the list of files and in the
status once loaded, with how many pictures it lacks and that its zip has them
(`countUnpackagedPictures`).

## A picture that cannot be shown

A picture a report names but the page cannot show says why, in place of the
browser's broken-image icon (`src/js/missing-pictures.js`), "No picture:"
and:

- *it is not included with this copy of the report* — an `images/...` path
  with no package around it (the JSON taken out of its zip);
- *it was kept by the lab that ran the scan, which does not have it now* — a
  `/reports/...` link the lab cannot serve;
- *it could not be loaded* — anything else.

A picture that is a button (a screenshot that opens full size) is replaced
with its button.

## Not yet covered

- **Evidence captures** (the `evidenceCapture` step's PNG and MHTML) are
  written to `reports/evidence/<run>/` but no report names them, so no
  download carries them.
- **Batches saved before** batches were packages hold their results as the
  lab saved them then: page screenshots inline, element pictures as links to
  the lab, which open only where the lab still has them.
