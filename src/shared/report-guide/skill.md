---
name: read-accessibility-report
description: Read the accessibility report in this folder and act on it - what it found and what it means, what it cannot say, what to fix first, a plan or tickets, what a person has to check, and whether a later report shows a fix. Use it for any question about the report or its files.
---

# Reading this accessibility report

**{{title}}**: {{address}}, scanned on {{date}}, checked against
{{checkedAgainst}}. {{scans}}, {{failures}}, {{cantTell}} for a person to
decide.

## The files

| File | Read it for |
|---|---|
| `report.md` | The report in words: what was scanned, each failing rule, and the findings. Start here. |
| `criteria.md` | Each criterion that fails or needs a person here, in plain words, with who it affects and its W3C Understanding page. |
| `explain-results.md` | Putting the results to a given reader: a manager, a developer, a designer, a content author, someone new to accessibility. |
| `prioritise-fixes.md` | What goes first, and what is one fix. |
| `next-steps.md` | A plan, tickets, fixing it in the code, checks by hand, checking a fix, and passing the report to other tools. |
| `reading-the-json.md` | Where everything is in the JSON, and how to count. |
| `report.schema.json` | The JSON Schema of `../{{reportJson}}`. |
| `../{{reportJson}}` | The whole report as data. |
| `../images/` | Pictures of the pages and of the elements found, where the report has them. |
| `../HOW-TO-READ.html` | The guide for people, to send to someone who reads the report themselves. |

## Rules

{{rules}}
