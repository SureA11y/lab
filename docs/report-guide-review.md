# Keeping the report guide true

The report guide (`src/shared/report-guide/`) says in prose what the code
does: what a download holds, what the report shows, what its JSON means. The
tests hold it to what can be checked mechanically: every JSON path it names,
the outcomes and severities, the chat's tool names, its fields and marks
(`src/shared/report-guide.test.js`, `src/shared/report-kit.test.js`). The rest
is read: a change below can make a sentence false while every test passes.

Before a change in one of these places is committed, read the guide files it
names against the changed code, and list each sentence that is no longer true,
quoted, with the fix. A rename or a refactor that changes nothing a reader sees
needs nothing.

| A change to | Can make untrue |
|---|---|
| `src/shared/report-schemas.js`, `src/shared/report-format.js`, `src/js/report-fields.js` (what a report's JSON holds) | `reading-the-json.md`; the files and the JSON in `how-to-read.md`; `next-steps.md` |
| `src/shared/report-identity.js`, `src/shared/report-diff.js`, `src/shared/comparison-digest.js` (occurrence ids, what "fixed" and "new" mean) | "Checking a fix" in `how-to-read.md`; "The same problem in another report" in `reading-the-json.md`; `next-steps.md`; `comparison-rules.md`; `compare-how-to-read.md` and the change words in `report-kit.js` |
| `src/js/report-view.js`, `src/js/a11y-ui.rendering.js`, `src/shared/overview-view.js`, `src/shared/occurrence-view.js` (what the report shows and calls things: Fail, Review, View details, severities, scores) | "How to read it" and "Words" in `how-to-read.md`; `explain-results.md` |
| `src/js/export.js`, `src/js/report-package.js`, `src/js/comparison-bundle.js`, `src/server-side/queue-routes.js`, `src/server-side/report-kit-files.js`, `src/server-side/saved-library.js`, `src/cli/run-guide.js` (what a download or run folder holds) | the file lists passed to the kit; `agents.md`, `skill.md` and their `compare-*.md` and `batch-*.md` counterparts; `docs/report-package.md` |
| `src/shared/report-digest.js`, `src/shared/digest-text.js`, `src/shared/report-kit.js` (the report in words) | `rules.md`; `skill.md`; the outline's spread in `prioritise-fixes.md` |
| `src/server-side/run-queue.js`, `src/server-side/queue-files.js` (a batch's runs and their statuses) | `batch-how-to-read.md`, `batch-skill.md`; the statuses in `report-kit.js` |
| `src/server-side/agent/report-tools.js`, `src/server-side/agent/chat.js` (the chat's tools and panel) | the `<chat>` parts of `rules.md`, `explain-results.md` and `prioritise-fixes.md` |
| `src/shared/plain-language.js`, `src/shared/wcag-criteria.js`, `src/shared/shared-profiles.js` (criteria, standards, profiles) | the standards in `how-to-read.md`; `criteria.md`; "Several standards at once" in `reading-the-json.md` |
| the conformance report, the manual checklist, `src/cli/export-formats.js` (what else can be made from a report) | "What it does not say" and "Using it with other tools" in `how-to-read.md`; "Checks by a person" and "Passing it on" in `next-steps.md` |

Read the text as each reader gets it: the chat's with
`readGuide(name, 'chat')`, the kit's as `buildReportKit` writes it for a report
(`src/shared/report-kit.js`). What the kit says must hold for any report, not
only the one at hand.

The guide never says or suggests that a site conforms, is compliant or is
accessible, whatever the change.
