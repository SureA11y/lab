# How to read this comparison

**{{title}}**: {{reportCount}} accessibility reports compared, {{contextWords}}.

**In short.** {{headline}} It compares automated checks: they find many
problems, not all of them, so fewer failures does not mean the site is
accessible. To act on it, start with [What to do next](#what-to-do-next).

## What this is

Each report is an automated accessibility check of a site, made by surea11y
scanner: a workflow opened pages, acted on them, and checked each page or
state it reached against a standard, such as WCAG (the Web Content
Accessibility Guidelines). This comparison puts the reports side by side and
<ordered>follows each failing element from one to the next.</ordered><variants>says, for each failing element, which of them it fails in.</variants>

The reports<ordered>, in order</ordered>:

{{columns}}

The files:

| File | What it is |
|---|---|
| `{{comparisonHtml}}` | The comparison, to read in any browser. |
| `HOW-TO-READ.html` | This page. |
| `comparison.json` | How the reports go together: their order and what they are. |
| `reports/` | Each report as data, for programs and for opening the comparison again in surea11y scanner. |
| `images/` | The pictures the reports show. |
| `AGENTS.md`, `agent/` | Everything an agent needs to read the comparison for you. |

## How to read it

{{contextHow}}

An element is matched across reports by its rule, its page's address (path
and query) and its selector, the address of the element in the page's code. So
an element whose selector changed (a renamed class) reads as
<ordered>one failure fixed and another new.</ordered><variants>two elements, each failing in some variants.</variants>

**<ordered>What became of each failing element</ordered><variants>Where each failing element fails</variants>:**

{{changeWords}}

A **Review** result (*can't tell*) is a question a person has to decide, not a
failure<ordered>: an element that went from failing to Review is not fixed until a
person says so</ordered>.

**Cautions.** The comparison says when its numbers are less comparable than
they look: reports that scanned different pages, used different engine
versions, or were checked against different standards. Read them first.

## What it does not say

- **That the site is accessible, or conforms**, in any report: automated
  checks cover part of each standard.
- **Anything about pages a report did not scan**: a failure on such a page is
  neither fixed nor still there.
<ordered>
- **Why** something changed: a fix, a redesign, different content, or a page
  that was not reached.
</ordered>
<variants>
- **Which variant is better**: there is no order and no winner, only where
  each one fails.
</variants>

## What to do next

<ordered>
- **New and came back** first: they show a change that broke something, and
  whoever made it still knows it.
- **Still failing**: plan them as in a single report, one fix per shared
  component or template.
- **To review** and **not scanned**: have a person check them; neither is a fix.
- **Fixed**: nothing to do, unless a new failure looks like the same element
  with a new selector.
</ordered>
<variants>
- **In all**: a fix in what the variants share fixes every one of them: these
  usually go first.
- **In some** and **in one**: look at what those variants do differently; the
  fix is often in that difference.
- Review results in any variant: have a person check them.
</variants>

## Using it with other tools

Give an agent the whole folder and point it to `AGENTS.md`: it explains the
comparison, writes a plan or tickets, and lists what a person has to check,
following the same rules as this page. Each report in `reports/` is described
by `agent/report.schema.json`, and `comparison.json` by
`agent/comparison.schema.json`.
