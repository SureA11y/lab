# AI support, phase 2: a summary for review

Phase 2 of the AI support raises problems **where no rule looks**: success
criteria that the engine cannot settle by rule. This page sums it up for a
reviewer: what was built, how each criterion finds its places, what was
measured, how far to trust it, and what is left. The details are in the
[evaluation README](ai-cant-tell-eval/README.md) (one section per
criterion, in the order built), the [roadmap](ai-cant-tell-roadmap.md)
(the decisions) and the [user guide](../ai-answers.md#raised-by-the-ai-raise).

Branch: `design-ai-cant-tell` (no pull request yet). State on 2026-11-29.

## In one paragraph

For each criterion a **finder** in the page (or a **walk** that acts on
the page, then puts it back) picks the places the criterion could be
failed; the AI is asked one question about each, with the evidence and,
where allowed, a picture; it may only **raise**: a sure "fail" with a quote
the lab finds in the place becomes an item **raised by the AI, not
confirmed**, shown apart in the review. It counts towards nothing until a
person confirms it (then it is a fail found by that person, marked as
raised by the AI) or dismisses it. "No problem" from the AI passes nothing.
**24 criteria** are built, in five groups; on the demo shop every one of
its **263 questions** gets the labelled answer; on **210 real pages** the
raised items checked against labels were real in every case but one
judgement.

## The design, as the user decided it

- **Separate and unconfirmed** (decision 1): raised items have their own
  section in **Review AI answers**, apart from the engine's results.
- **The AI only flags** (decision 2): it never passes a criterion.
- **A finding with its source marked**: a confirmed item becomes a fail of
  its criterion, found by the person, raised by the AI, with the person's
  reason in the conformance remarks.
- **Trust bar**: a criterion's raised items are trusted only after **30
  raised items, 90% real** (see "How far to trust it").
- **Pictures** only where a step asks (`pictures: true`) and the server
  allows (`A11Y_AI_PICTURES`); a picture that shows a value in a field is
  never sent.
- **Forms** used only where a step asks (`forms: true`) and the host is a
  test host (`A11Y_AI_FORM_HOSTS`); every request that would leave the page
  or change data is stopped.
- **Walks put the page back** and are checked (a fingerprint before and
  after); a page left changed is said in the log and the summary.

## What is built

| Group (`raise` shortcut) | Criterion | How the places are found |
|---|---|---|
| Reading (`"reading"`) | 3.1.2 language of parts | text whose script or common words do not fit its part's language; parts that declare a language (is it right?); quoted phrases |
| | 1.3.3 sensory characteristics | English instructions that point by colour, shape, size, position or sound |
| | 3.3.2 labels or instructions | fields that expect a format (a pattern, a date, a number of digits) with none stated |
| | 1.3.1 info and relationships | lists made of text and grids of boxes not marked up as lists or tables |
| Pages compared (`"pages"`) | 3.2.3 consistent navigation | a navigation repeated in another order than on an earlier page of the run |
| | 3.2.4 consistent identification | the same destination and kind named differently |
| | 3.2.6 consistent help | help that moved region or changed order |
| | 2.4.5 multiple ways | a page with fewer than two ways to reach other pages |
| Measurements (`"measure"`) | 1.4.13 content on hover or focus | hover walk: dismissable, hoverable, persistent, covers other content |
| | 3.2.1 on focus | context walk: Tab through; a new window, navigation, focus moved, dialog |
| | 3.2.2 on input | context walk: change selects, checkboxes, radios; the same |
| | 2.2.2 pause, stop, hide | watch: what changes by itself over six seconds, with its controls |
| | 3.3.1 error identification | submit walk (test hosts): fields empty or wrong, submit pressed, requests stopped |
| | 3.3.3 error suggestion | the same walk |
| | 1.4.4 resize text | narrow walk at 200% zoom (half the width): content lost, text over text |
| | 1.4.12 text spacing | narrow walk with the criterion's spacing applied |
| Seeing the page (`"seeing"`) | 1.4.1 use of colour | items told apart only by text colour, background, or a field's border |
| | 1.4.5 images of text | images that may show text; text hidden over a background image (asked only with a picture) |
| | 1.4.10 reflow | narrow walk at 320 CSS pixels: content lost, text over text |
| AAA reading (`"aaa-reading"`) | 3.1.4 abbreviations | abbreviations in capitals expanded nowhere on the page |
| | 3.1.3 unusual words | idioms and figurative jargon from a list, with no definition beside them |
| | 2.4.10 section headings | long runs of text with no heading |
| | 3.1.5 reading level | the main text's Flesch-Kincaid grade, 12 or more |
| | 3.1.6 pronunciation | heteronyms from a list (the commonest left out) |

2.4.9 (link purpose from the link alone) is not built as a raise: the
engine's own "can't tell" questions ask it at AAA.

## How it was measured

- **The demo shop** (`examples/demo-site/ai/`, `examples/specs/ai-answers.spec.json`):
  a page per criterion with known failures and look-alike passes; the
  correct answers in `expected.json`, written before any answer.
- **Real pages**: the 210 pages of the earlier evaluations (GOV.UK's
  accessibility audit test pages, the GOV.UK Design System, W3C's
  before/after demo, WAI tutorials, APG examples, UW's AU demo), plus
  Able Player and europa.eu for some criteria; one spec per criterion or
  group (`examples/specs/ai-raise-*.spec.json`).
- **The method, every time**: a preview run (nothing sent); the places
  **labelled before any answer is read**; the questions answered **blind**
  (a session that sees only each question and its picture); the statuses
  recomputed as the lab would; scored. Where a first run showed the finder
  picking wrong places, the finder was fixed and the run repeated; the
  first run's numbers are kept in the README.
- **Caveat on the answers**: they were produced offline by blind sessions,
  not by the provider a deployment would configure. The prompts are exactly
  those the lab would send (the preview writes them), but another model's
  answers must be measured again (the trust table does this per check).
- **Caveat on the labels**: one labeller, the evaluator. Where a label was
  shown wrong by an answer (the W3C demo's "WAI", expanded in an acronym
  title), it was corrected and said so; judgement calls were left
  unlabelled rather than forced.

## Results

### The demo

**263 of 263** questions get the labelled answer (phase 1's questions on
the same pages included), with the pictures where the criterion uses them
([demo/score.txt](ai-cant-tell-eval/demo/score.txt)).

### Real pages

| Criterion | Places | Labelled | Agree | Raised | Raised and real |
|---|---|---|---|---|---|
| 3.1.2 language of parts | 39 | 39 | 39 | 4 | 4 |
| 1.3.3 sensory characteristics | 11 | 11 | 10 | 1 | 0 (UW's CAPTCHA instruction; a judgement) |
| 3.3.2 format instructions | 14 | 14 | 13 (1 left open) | 4 | 4 |
| 1.3.1 structure shown visually | 1 (after a fix) | 1 | 1 | 1 | 1 |
| 3.2.3, 3.2.4, 3.2.6 | 0 | | | | |
| 2.4.5 multiple ways | 8 (W3C demo) | 0 (judgement) | | | |
| 1.4.13, 3.2.1, 3.2.2, 2.2.2 | 4 (after fixes) | 4 | 4 | 3 | 3 |
| 3.3.1, 3.3.3 | 8 (4 forms) | 8 | 8 | 2 | 2 |
| 1.4.4, 1.4.12 | 0 | | | | |
| 1.4.1 use of colour | 1 | 1 | 1 | 1 | 1 |
| 1.4.5 images of text | 66 | 61 | 61 | 22 | 22 |
| 1.4.10 reflow | 0 (after a fix) | | | | |
| 3.1.4 abbreviations | 80 (after a fix) | 80 | 79 | 62 | 62 |
| 3.1.3, 2.4.10, 3.1.5, 3.1.6 | 18 | 9 | 9 | 1 (+1 unlabelled) | 1 |

Over all 228 labelled places: **the AI's answer matched the label on all
but three**: 1.3.3's CAPTCHA (raised), and two left unresolved (a 3.3.2
field whose value the lab blanks, 3.1.4's "HM" at low confidence). **Every raised item checked against a label was real, except
the one CAPTCHA judgement.**

### What the real-page runs fixed

Most of the work on real pages was the finders and walks, not the AI. Each
fix is in the README with its before and after:

- 3.1.2 picked whole pages in the wrong language (3.1.1's problem), then
  nothing; now it compares parts with the page's evident language, and
  checks declared parts and quotations.
- 1.3.1 read radio groups as grids. 3.3.2 matched "dd" inside "address".
- The hover walk took a scroll's "back to top", a rotating slide and
  hidden text for content on hover. The context walk named the last
  element focused, not the first.
- 3.2.6 compared positions one by one (one moved item flagged all after
  it); it now uses the longest common order.
- 1.4.10's first run gave 82 false overlaps (a wrapped link's box, clipped
  text); it now compares line boxes and what is drawn.
- 1.4.5 asked about 18 photographs for their alt alone; JPEGs so picked are
  left out. 3.1.4 picked words in capitals, codes, date formats and the
  halves of compound names. 3.1.5 measured list items and breadcrumbs as
  one long sentence, and example captions.

## How far to trust it

The agreed bar is **30 raised items, 90% real**, per criterion. Measured
so far:

- **3.1.4 abbreviations meets it**: 62 raised, all real.
- **1.4.5 images of text** is close: 22 raised, all real.
- Every other criterion has **fewer than 30 raised items** on these pages,
  so it is **not yet trusted**, however clean its record: the test sites
  have few real failures of most of these criteria. More sites with real
  failures are needed (the user chooses the hosts).
- **Recall is unmeasured** everywhere: a finder's misses are only counted
  by a person reading the pages. Several criteria found **no place** on the
  real pages (3.2.3, 3.2.4, 3.2.6, 1.4.4, 1.4.10, 1.4.12): their demo
  places are found, but on real sites they are untested.

## Known gaps and limits

- **1.4.1**: colour in tables (header rows and stripes differ by
  background) and an icon's colour are not picked.
- **1.4.13**: Shoelace's documentation page lays an element over its
  examples where the pointer goes, so they are not measured there (the
  component's mechanism is, in a browser test).
- **3.3.1, 3.3.3**: only what the page itself checks is seen; errors a
  server returns are not (the request is stopped). Messages the page shows
  stay after the walk (the page is reported changed).
- **3.1.3**: a list of idioms and jargon; technical jargon needs a
  dictionary. **3.1.6**: a list of heteronyms, English only.
- **3.1.5**: a formula; technical tutorials measure 12 to 14 and are a
  judgement (the AI answers "unsure" there, so they are not raised).
- **3.1.4**: strict by the letter (WCAG, ARIA, PDF unexpanded all fail);
  a reviewer may want common abbreviations treated otherwise.
- **2.4.5**: the W3C demo's 8 places are a judgement, left unlabelled.
- **Walks and moving pages**: a page that changes by itself (WAI's
  carousel) is reported as left changed by whichever walk ran.

## How to run it

In a workflow, on a scan step: `"ai": { "raise": "reading" }` (or any
group, or a list such as `["3.1.2", "1.4.1"]`), with `"pictures": true`
for the seeing group and `"forms": true` for 3.3.1 and 3.3.3 on a test
host; AAA criteria on a scan at `wcag22-aaa`. Preview first
(`A11Y_AI_PREVIEW=on`): nothing is sent, and `ai-sent.json` holds every
question. Then **Review AI answers** in the app: the section "Raised by the
AI, not confirmed", each item with its criterion, the quote, why, the
picture, what the lab found, and Confirm or Dismiss. The user guide has
the details: [Raised by the AI](../ai-answers.md#raised-by-the-ai-raise).

## For a reviewer to decide

1. Whether to open a pull request now, or first measure the AI a
   deployment would use on the same labelled places.
2. Which sites to add to reach the trust bar for more criteria (sites with
   real failures of 1.3.3, 1.4.1, 3.2.x, 1.4.4, 1.4.10, 1.4.12).
3. Whether 3.1.4 should stay strict by the letter.
4. Whether the walks that leave a page changed (submit, on pages whose
   scripts show messages) should reload the page after, on test hosts.
