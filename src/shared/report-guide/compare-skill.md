---
name: read-accessibility-comparison
description: Read the comparison of accessibility reports in this folder and act on it - what is new, what came back, what was fixed, what still fails, what a person has to check, and what to do first. Use it for any question about the comparison or its files.
---

# Reading this accessibility comparison

**{{title}}**: {{reportCount}} reports, {{contextWords}}. {{headline}}

## The files

| File | Read it for |
|---|---|
| `comparison.md` | The comparison in words: the reports, the cautions, each rule, and every failing element with what became of it. Start here. |
| `explain-results.md` | Putting the results to a given reader. |
| `prioritise-fixes.md` | What goes first, and what is one fix. |
| `next-steps.md` | A plan, tickets, fixing it in the code, checks by hand, checking a fix, and passing it to other tools. |
| `reading-the-json.md` | Where everything is in each report's JSON, and how to count. |
| `report.schema.json`, `comparison.schema.json` | The JSON Schemas of each report and of `../comparison.json`. |
| `../comparison.json` | The reports' order, and what they are. |
| `../reports/` | Each report as data. |
| `../HOW-TO-READ.html` | The guide for people. |

## Rules

{{rules}}

{{comparisonRules}}
