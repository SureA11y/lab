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
- the picture of an element where it helps, as {{picturePath}}.

As data, for a tool that files tickets: one object per ticket with those
fields, and `occurrenceIds` as a list.

## Fixing it in the code

When you can change the site's code:

1. **Find where the element comes from.** The report shows the page as the
   browser built it; the fix goes where it is written. Search the code for
   what the element's HTML holds that is unlikely to change: its id,
   classes, visible text, `name` or `href`. {{inWords}} shortens the HTML;
   the JSON's `html` is fuller. Where the same selector fails on
   many pages, it is a shared component or template: fix it there, once.
2. **Make the change its "how to fix it" describes** (`hint` in the JSON),
   and only that, updating anything the change makes untrue, such as a
   comment. Where it has none, work from what is wrong and the criterion's
   Understanding page. Keep what people see and hear the
   same, unless changing it is the fix. If the code says a fault is there on
   purpose, ask before you change it.
3. **Do not make the scan pass by hiding the problem.** Each of these can
   clear a finding and leave the page worse for the people it is about:
   - hiding something people use, or that carries information, from
     assistive technology (`aria-hidden="true"`, `role="presentation"`,
     `role="none"`);
   - giving an image that carries information `alt=""`;
   - giving a control an `aria-label` that leaves out its visible text:
     people who use speech say what they see, so the name must contain it;
   - removing a role, an attribute or an element only because a rule
     flagged it, without giving what it was for another way;
   - adding a script or an overlay that changes the page after it loads.
4. **Where the fix needs knowledge you do not have, propose one and mark it
   for a person**: the words of a text alternative or of a link, from what
   the image or the page shows (its picture, where the report has one); a colour that fits
   the brand and reaches the ratio; the order of the page. Say so in your
   answer or the ticket, not in the code. Do not settle these alone: the next
   scan may ask a person to confirm a new text alternative.
5. **Leave can't-tell results** until a person has decided them (below).
   Where one leans toward fail, you may propose its fix, for a person to
   approve.
6. **A fix is done** when a new scan shows its elements fixed, or to review
   and then confirmed by a person ("Checking a fix"), and, where the
   criterion needs a person (a keyboard, a screen reader, zoom), a person has
   checked it. Unless you have been given a way to run the scan, ask whoever
   ran it to run the same workflow again, and say what to check by hand.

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
`occurrenceId` (`reading-the-json.md` says how): fixed; to review, where a
person now has to decide, as after a new text alternative; still failing;
came back; new; and unknown where the later report did not scan the page, or
leaves out the context it was in. A fixed element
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
