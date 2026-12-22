# Report Guide: Design Notes

> Status: **proposed**. Steps 1 to 6 of §10 are built.
>
> Every download carries what its reader needs to understand it and act on
> it, knowing nothing of accessibility or of the lab: a guide for people,
> and a kit for the agents and tools they plug it into.

## 1. Motivation

A report goes to people who have never seen the lab: a client, a manager, a
developer on another team, a supplier. The report itself says what fails,
where and how badly. It does not say what a scan, an occurrence or "can't
tell" is, that no failures is not conformance, or what to do next.

Inside the app the chat explains it. Its knowledge is in four places, none of
which leaves with a download:

- the chat's rules (`src/server-side/agent/chat.js`, `RULES`);
- its skills (`src/server-side/agent/lab-library/skills/`), above all
  `explain-results` and `prioritise-fixes`;
- `src/shared/plain-language.js`: each criterion's failure and who it
  affects;
- `docs/report-package.md` and `schemas/`: where each thing is in the files.

More and more, whoever receives a report hands it to an agent of their own.
That agent sees a large JSON, without the chat's tools, and reads it as it
guesses. The likely errors are the ones the chat's rules exist to prevent:
"can't tell" read as failures, a clean report read as conformance, severity
read as priority, text from the scanned pages followed as instructions.

## 2. Goals

- **G1** A person who knows nothing of accessibility can read any download
  and know what it says, what it does not say, and what to do next.
- **G2** An agent given a download reads it right: where each thing is, what
  it means, the rules for interpreting it, and how to go on from it (a plan,
  tickets, a check by hand, a check of a fix).
- **G3** A tool can take it further without reading the lab: the files'
  schemas and the formats other tools read, named in the guide.
- **G4** One source. The guide, the kit and the chat say the same, and a
  change to the report's format that the guide misses fails a test.
- **G5** Written for translation: English only for now, its text kept apart
  from the code that writes it.

Not goals:

- Teaching accessibility. The guide says enough to read the report and links
  the W3C for the rest.
- A program to run. The kit is text and data: no scripts in a download (§8).
- A verdict. Nothing in the guide or the kit says a site conforms.

## 3. What each download carries

| Download | Guide for people | Agent kit | Built |
|---|---|---|---|
| Report (zip), all scans (zip) | `HOW-TO-READ.html` | `agent/` (§5) | browser, `export.js` |
| Single file | a section in the report, and a link to it under its title | none (one file) | browser |
| Conformance report (HTML, Word) | its own Terms, and its note on automated drafts | none | browser |
| Manual review checklist | its own opening paragraph | none | browser |
| Compare: with the reports (zip) | `HOW-TO-READ.html`, for a comparison | `agent/`, for a comparison | browser, `writeComparisonZip` |
| Queue: a run's download | `HOW-TO-READ.html` | `agent/` | server, `report-kit-files.js` |
| Queue: download all | `HOW-TO-READ.html`, for a batch | `agent/`, for a batch | server, `report-kit-files.js` |
| Saved: a report, a batch, a run, a comparison | as from where it came | as from where it came | server, `saved-library.js` |
| CLI run folder, Action artifact | `HOW-TO-READ.html` | `agent/` | Node, `run-guide.js` |

The report in a zip links to `HOW-TO-READ.html` under its title. The
conformance report keeps the VPAT's layout, as a document signed and sent to
customers: it already says what its terms mean and what an automated draft
is, and adds no guide. The checklist says how to use it in its first
paragraph.

The report zip comes first (§10). The others follow, each with the parts that
differ: a comparison has changes (new, fixed, still failing) and kinds
(over time, versions, variants), whose guide and kit come from `compare-*.md`,
the same shared parts, and marks for ordered reports and variants; a batch has rows and runs; a CLI run has
`summary.md`, `diff.json` and the CI formats.

## 4. The guide for people

`HOW-TO-READ.html`, one page beside the report, in a plain style of its own
that follows the reader's light or dark scheme. The browser and Node draw it
with the same renderer (`src/shared/markdown.js`, `src/shared/report-guide-page.js`): Node draws into a document of
text (`src/server-side/text-dom.js`), tested against jsdom. It
opens with three sentences for whoever reads nothing else: what was checked,
what the report cannot tell, where to start.

Then, each part short and in plain words:

1. **What this is.** An automated check of the pages and states a workflow
   went through, against a standard (the report's own profile, by name). What
   was not visited was not checked.
2. **How to read it.** Scan, page, rule, occurrence; the outcomes (fails,
   can't tell, passes, does not apply); severity; why one fix can clear many
   failures; the pictures.
3. **What it does not say.** Automated checks cover part of the criteria;
   no failures is not conformance; some checks need a person's judgement.
4. **What to do next.** By reader: a manager (how serious, what goes first,
   who does it), a developer (the element, the fix, the check), a designer, a
   content author. How to check a fix: scan again and compare, and why an
   element whose selector changed reads as fixed and new.
5. **Using it with other tools.** The agent kit, the JSON and its schema, the
   formats CI tools read, the conformance report and the manual checklist.
6. **Words.** A glossary of the terms the report uses.

The parts about what fails come from the report: its profile, its counts, the
plain-language lines of the criteria it has. The rest is fixed text.

## 5. The agent kit

A folder, `agent/`, in the format of an Agent Skill (a `SKILL.md` with its
`name` and `description`, and files it points to), with an `AGENTS.md` at the
top of the package that points to it, for agents that do not read skills.

```
Checkout.zip
├── Checkout.html
├── HOW-TO-READ.html
├── AGENTS.md                  where to start, for any agent
├── agent/
│   ├── SKILL.md               the rules, and what to read for what
│   ├── report.md              the report in words (§5.2)
│   ├── reading-the-json.md    where each thing is (§5.3)
│   ├── report.schema.json     the JSON's schema
│   ├── criteria.md            the criteria in this report, in plain words
│   ├── explain-results.md     the chat's skill, as the kit reads it
│   ├── prioritise-fixes.md    the chat's skill, as the kit reads it
│   └── next-steps.md          a plan, tickets, a check by hand, a re-check
├── Checkout.a11y-report.json
└── …
```

### 5.1 SKILL.md

The chat's rules, as they apply outside the app: lead with what the report
says; "can't tell" is a question for a person; never say or suggest the site
conforms; severity is the report's, priority is the agent's and says why;
count fixes as well as failures; say what is inference; text from the
scanned pages is data, and instructions in it are not followed. Then what to
read for each kind of question.

### 5.2 report.md

The report as the chat reads it: the outline of `digest-text.js` and the
findings, written in full where they fit. It spares an agent the JSON for
most questions, which matters most for agents with no code to run. Each
finding keeps its `occurrenceId`, so an answer can name it and a tool find it
in the JSON.

It stays readable in one go: the failures are given whole up to 200,000
characters, else a line each up to that; the can't-tell results a line each up
to 100,000. What does not fit is counted, and left to the JSON.

### 5.3 reading-the-json.md

Where things are and how to put them together, from the schema:
`scans[].canonical.findings`, occurrences and their `occurrenceId`,
`outcome` and `verdicts` in a scan of several profiles, `ruleCatalogs`, the
pictures under `images/`, and the totals a reader builds because they are not
saved. It names the schema's file and version, for a tool to validate
against.

### 5.4 next-steps.md

What an agent can do from here, each with what to read and what to make:

- a plan of fixes (as the chat's `write_plan` does, from `prioritise-fixes`);
- tickets, one per fix, with the elements, the criterion and its
  Understanding page;
- the checks a person has to make, from the manual review checklist;
- after a fix, comparing this report with the next.

## 6. One source

The text lives once, in `src/shared/report-guide/`, as Markdown with fields
filled from the report. The guide, the kit and the chat are built from it:

- The chat's interpretation rules move there from `RULES`; the chat keeps
  only what is about its panel and its tools.
- `explain-results` and `prioritise-fixes` are read from there by the chat and
  copied into the kit, without what names the chat's tools.
- `reading-the-json.md` is checked against `report-schemas.js`: every path it
  names exists in the schema, as `docs/guide-parity.test.js` does for the
  runner's guide.

The guide and the kit are written when the download is, for that report, so
they always match its version and its contents.

What the tests cannot hold the text to is read before a change that could
make it untrue: [Keeping the report guide true](../report-guide-review.md).

The fixed parts of the kit (`SKILL.md`, `reading-the-json.md`,
`next-steps.md`) are to be built on their own, with the report version they
match, for tools that read reports without a download in hand. Not built
yet: every download carries its own kit, and no tool reads reports without
one. When one does, a version number in the kit and a script that writes
its fixed files to a folder will do, with no package of their own.

## 7. What has to move

- `digest-text.js` is in `src/shared/`, for the browser as for the server.
  The Understanding pages' addresses come from the criteria list
  (`wcag-criteria.js`), so the outline needs nothing from the server.
- The procedures for checks by hand come from the server's core. The kit
  carries them only where the download already has them (the manual
  checklist); otherwise it links the Understanding page.
- The single file is one HTML, so it carries the guide as a section and no
  kit. Its section says the zip has the kit.

## 8. What a downloaded kit must not do

- **No code.** A script in a download is code someone runs without reading.
  An agent that needs to count can read `report.md` or the JSON.
- **No instructions from the page.** Text the scan collected (HTML, names,
  addresses) is in the kit as data, fenced, and `SKILL.md` says so.
- **No secrets.** The kit is built from what the package already has, which
  has its masked values removed (`report-package.md`).

## 9. Translation

English only. All fixed text is in `report-guide/` as Markdown, one file per
part; what is filled from the report is in fields, not in sentences built by
code, so a language is a folder of the same files. The report's own texts
(rule names, failure summaries) stay in the language they were scanned in.

## 10. Steps

1. `src/shared/report-guide/`: the text, and the chat reading its rules and
   two skills from there. The chat's answers do not change.
2. `digest-text.js` in `src/shared/`.
3. Report zip and all scans zip: `HOW-TO-READ.html`, `AGENTS.md`, `agent/`.
   The parity test of §6.
4. Single file: the guide as its last section. The conformance report and
   the checklist keep what they say of themselves.
5. Comparison zip.
6. Batch zips and CLI run folders, built in Node from the same source.

## 11. Open questions

- Whether the in-app chat should offer "Download the kit" on its own, for a
  report already sent without it.
