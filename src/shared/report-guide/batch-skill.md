---
name: read-accessibility-batch
description: Read the accessibility results of the batch in this folder and act on them - what each run found, what the runs share, what to fix first, what a person has to check, and how one run compares with another. Use it for any question about the batch or its files.
---

# Reading this accessibility batch

**{{title}}**: {{runCount}}, started on {{date}}. {{inShort}}

## The files

| File | Read it for |
|---|---|
| `batch.md` | Each run in words: its status, its file, and the outline of its report. Start here. |
| `criteria.md` | Each criterion that fails or needs a person in any run, in plain words, with who it affects and its W3C Understanding page. |
| `explain-results.md` | Putting the results to a given reader. |
| `prioritise-fixes.md` | What goes first, and what is one fix. |
| `next-steps.md` | A plan, tickets, fixing it in the code, checks by hand, checking a fix, and passing it to other tools. |
| `reading-the-json.md` | Where everything is in a result's JSON, and how to count. |
| `report.schema.json` | The JSON Schema of each result. |
| `../batch.json` | The runs: `items[]`, each with its `name`, `url`, `status` and result `file`. |
| `../images/` | Pictures of the pages and of the elements found, shared by the results. |
| `../HOW-TO-READ.html` | The guide for people. |

## Rules

{{rules}}

The batch is several reports, not one.
- Each run is its own report: read a finding in its run's file, found by its `occurrenceId`. A result too large to read whole, read a piece at a time.
- Do not add scores across runs, and say when runs scanned different pages or were checked against different standards.
- A rule that fails in many runs on the same component is usually one fix in what they share: say so, with the runs it is in.
- Only completed runs have results. Say which runs did not complete, and that they found nothing only because they did not run.
