# How to read this batch

**{{title}}**: {{runCount}}, started on {{date}}.

**In short.** {{inShort}} It is an automated check: it finds many problems,
not all of them, so a run with no failures is not proof that its site is
accessible. To act on it, start with [What to do next](#what-to-do-next).

## What this is

A batch runs one workflow several times, once for each row: each row a site,
a page, a version or a setting. surea11y scanner opened its pages, acted on
them, and checked each page or state it reached against a standard, here
{{checkedAgainst}}. Each run that completed has its result, which is a report
of its own.

The runs:

{{runsTable}}

The files:

{{filesTable}}

Each run's result opens in surea11y scanner, which shows it as a report. The
rest of this page is how to read one, and what the runs found together.

{{reportSections}}

## Using it with other tools

- **Agents.** Give an agent the whole folder and point it to `AGENTS.md`: it
  explains the runs, compares them, writes a plan of fixes or tickets, and
  lists what a person has to check, following the same rules as this page.
- **Programs.** `batch.json` names each run and its result file. Each result
  is described by `agent/report.schema.json`, and
  `agent/reading-the-json.md` says where everything is in it.
