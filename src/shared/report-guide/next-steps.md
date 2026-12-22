# Next steps from the report

What can be made from the report, and how. Each keeps to the rules in
`SKILL.md`: counts and severities are the report's, priorities are yours and
say why, and nothing says the site conforms.

## A plan of fixes

Read `prioritise-fixes.md` first. Then, for each item:

- **Title**: an action ("Give the icon buttons a name").
- **Why**: who it stops, where, and how far one fix goes, for this site.
- **Fix**: what to change, from the findings' "how to fix it", and the
  criterion's Understanding page.
- **Elements**: the findings it clears, by `occurrenceId`, with their pages.
- **Done when**: something a person who did not write it can check.

Group items as Now, Next and Later. Put what the plan leaves out in a list of
its own, with the reason.

## Tickets

One ticket per fix, not per failure. Each has the plan item's title, why, fix
and done when, then:

- the criterion (number and name) and its Understanding page;
- the severity, as the report gives it for each element, since one fix can cover
  elements of several severities;
- each element: page, selector (`target`), what is wrong, and its
  `occurrenceId`, so the next report can show it fixed;
- the picture of an element (`images/…`) where it helps.

As data, for a tool that files tickets: one object per ticket with those
fields, and `occurrenceIds` as a list.

## Checks by a person

Can't-tell results (shown as Review) are questions, not failures.

1. Count them by rule and by selector: they are often a few kinds of question
   asked many times.
2. For each kind, say what to look at and how to decide. Each element's
   `howToCheck` gives the steps, and when it passes or fails; its
   `uncertainty` says what a person has to judge. Where those are absent, use
   the finding's text and its criterion's Understanding page. Where the
   evidence leans one way, say which, and that a person still decides.
3. Whoever ran the scan can download a checklist of what to check by hand,
   criterion by criterion, with the steps for each.

## Checking a fix

Compare this report with a later one of the same workflow, by
`occurrenceId` (`reading-the-json.md` says how): fixed, still failing, new,
and unknown where the later report did not scan the page. A fixed element
next to a new one that looks the same may be one element whose selector
changed.

## Passing it on

- **To a person**: `../HOW-TO-READ.html` explains the report to someone new
  to accessibility. For a summary, read `explain-results.md`.
- **To a program**: the JSON and its schema. For a table (a spreadsheet, a
  dashboard), one row per occurrence: scan, page, rule, criteria, outcome,
  severity, selector, what is wrong, how to fix it, `occurrenceId`.
- **Other formats**: whoever ran the scan can export the formats CI tools read
  (SARIF, JUnit, EARL) and a conformance report (in the layout of the VPAT)
  for a person to complete.
