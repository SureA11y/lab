# How to read this report

**{{title}}**, scanned on {{date}}, checked against {{checkedAgainst}}.

**In short.** surea11y scanner checked {{address}} in {{scans}}. It found
{{failures}}, and {{cantTell}} that a person has to decide. It is an
automated check: it finds many problems, not all of them, so a report with
few or no failures does not mean the site is accessible. To act on it, start
with [What to do next](#what-to-do-next).

## What this is

An accessibility check of a website, made by a program. A workflow opened
the site's pages, acted on them as a visitor would (opening a menu, filling
in a form) and checked each page or state it reached: each check is a
**scan**. Only what the workflow reached was checked: a page or a dialog it
did not open is not in this report.

Each scan was checked against a standard, here {{checkedAgainst}}. WCAG (the
Web Content Accessibility Guidelines) is the standard most laws and policies
point to; EN 301 549 is the European one, which includes WCAG.

<zip>
The files:

| File | What it is |
|---|---|
| `{{reportHtml}}` | The report, to read in any browser. |
| `HOW-TO-READ.html` | This page. |
| `{{reportJson}}` | The report as data, for programs and for opening it again in surea11y scanner. |
| `images/` | The pictures the report shows: pages, and the elements it found problems on. |
| `AGENTS.md`, `agent/` | Everything an agent needs to read the report for you (see [Using it with other tools](#using-it-with-other-tools)). |
</zip>
<single>
This page is the report as one file, its pictures inside it. The report's zip
holds the same report with its data, its pictures as files, and what an agent
needs to read it for you (see [Using it with other tools](#using-it-with-other-tools)).
</single>

## How to read it

The report has a summary first, then one section per scan.

**A scan** is one page, or one state of a page, at one screen size. Its
section shows a picture of the page and what was found on it, and counts its
results: so many fail, so many can't tell, so many pass.

**A rule** is one automated check, such as "images have a text alternative".
Each rule tests part of one or more **criteria** of the standard: WCAG 1.1.1,
Non-text Content, for that one. A result names both.

**Results.** Each rule ends with one of these on a scan:

- **Fail**: the rule found elements that do not meet the criterion. These are
  problems to fix.
- **Review** (*Needs review* in the summary, counted as *can't tell*): the rule found something it cannot
  decide alone, such as whether a text alternative fits its image. A person
  has to look. It is not a failure and not a pass. Where the evidence points
  one way, the report says which way it *leans*.
- **Pass**: the rule found nothing wrong in what it could check.
- **Does not apply**: nothing on the page for the rule to check.

**Severity** says how badly a failure stops someone where it is: critical,
serious, moderate or minor. It is not how hard it is to fix, or how many
people it reaches. Each element has its own, and a result usually shows the
highest of its elements': "critical" on a result of 25 elements can mean one
critical element and 24 serious ones.

**Occurrences.** **View details** on a result lists the elements it is about,
grouped by page: each with its HTML, a picture, what is wrong with it, how to
fix it and, where a person has to look, how to check it by hand.

**One fix, many failures.** A report counts failures: one element failing one
check is one failure. A team does fixes. A broken component on 40 pages is 40
failures and one fix, and one element can fail several criteria for one cause.
So a large number does not always mean a lot of work.

**Scores.** The summary gives scores. They are most useful for comparing this
report with another of the same site and the same pages. Between different
sites, or after the pages checked changed, they say little.

## What it does not say

- **That the site is accessible, or conforms.** Automated checks cover part of
  each standard. Many criteria need a person: whether a video's captions are
  right, whether a page makes sense with a screen reader, whether instructions
  are clear.
- **Anything about what was not scanned**: other pages, other states, other
  screen sizes, or the site as it is now.
- **The final word on Review results**: a person decides those.

For a statement of conformance, the app that made this report also drafts a
conformance report (in the layout of the VPAT), which a person then completes.

## What fails here, in plain words

{{criteriaList}}

## What to do next

### If you decide what gets fixed

1. Read the summary and the list above: who is affected, and how badly.
2. Ask for the failures to be grouped into fixes, the ones that stop people
   on the main tasks first (sign-in, search, checkout, forms), and the ones on
   every page next. An agent can draft this from the report (see below).
3. Plan time for the Review results: someone checks them by hand.
4. When fixes are done, have the same workflow scanned again and the two
   reports compared.

### If you fix the code

Open **View details** on each failure: it shows the element's selector, its
HTML, what is wrong and how to fix it. Fix the shared component or template
when the same element fails on many pages. Each problem on each element has an
id (`occ_…`) that stays the same in every report while the element's selector
does, so a ticket can name it and a later report can show it fixed.

### If you design

Colour contrast, states shown only by colour, targets too small to tap, and
focus that cannot be seen are fixed in the design system first.

### If you write the content

Text alternatives for images, link text that says where it goes, headings
that describe their section, and the language of each part of a page are
yours to write.

### Checking a fix

Scan again with the same workflow and compare the reports. A problem whose id
is gone from a page the new report scanned is fixed. One on a page the new
report did not scan is unknown. An element whose selector changed (a renamed
class) reads as one problem fixed and another new.

## Using it with other tools

<zip>
- **Agents.** Give an agent the whole folder and point it to `AGENTS.md`: it
  explains the report, writes a plan of fixes or tickets, and lists what a
  person has to check, following the same rules as this page.
- **Programs.** `{{reportJson}}` is described by a JSON Schema,
  `agent/report.schema.json`, and `agent/reading-the-json.md` says where
  everything is. A dashboard, a script or a tool that files tickets can read
  it without surea11y scanner.
</zip>
<single>
- **Agents and programs** need the report's zip, from whoever sent this page:
  it holds the report as data, with its JSON Schema, and a folder an agent
  reads to explain the report, write a plan of fixes or tickets, and list what
  a person has to check, following the same rules as this page.
</single>
- **More from whoever ran the scan**: the conformance report, a checklist of
  what to check by hand, and the formats CI tools read (SARIF, JUnit, EARL).

## Words

| Word | Meaning |
|---|---|
| Accessibility | Whether people with disabilities can use the site: blind people with screen readers, people who use only a keyboard, people with low vision, colour blindness, hearing loss, or cognitive disabilities. |
| WCAG | Web Content Accessibility Guidelines, from the W3C: the criteria most laws and policies point to, at levels A, AA and AAA. AA is the usual target. |
| EN 301 549 | The European accessibility standard. For the web, it includes WCAG's A and AA criteria. |
| Criterion | One requirement of a standard, such as WCAG 1.4.3, Contrast (Minimum). |
| Rule | One automated check. It tests part of one or more criteria. |
| Scan | One check of one page, or one state of it. |
| Occurrence | One element a rule found something on. |
| Fail | The element does not meet the criterion. |
| Review, can't tell | A person has to decide. |
| Severity | How badly a failure stops someone: critical, serious, moderate, minor. |
| Selector | The address of an element in the page's code, such as `main > form > button`. |
| Screen reader | Software that reads the screen aloud, or in braille, for people who cannot see it. |
| Text alternative | The text a screen reader says in place of an image or an icon. |
