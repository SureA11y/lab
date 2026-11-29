# Evaluating the AI answers

How well the AI answers the questions a scan leaves to a person, measured
against known answers, and how to repeat it. The user guide is
[../../ai-answers.md](../../ai-answers.md); the design,
[../ai-cant-tell-design.md](../ai-cant-tell-design.md).

## The method

1. **A run as a preview** (`A11Y_AI_PREVIEW=on`): the lab asks every question
   but sends none. Its `ai-sent.json` holds each question exactly as it would
   be sent: masked, pictures left out.
2. **A model answers blind.** `answer-offline.js prompts` turns `ai-sent.json`
   into one prompt per line; a model answers each from that prompt alone (not
   the page, not the expected answers), one line per answer.
3. **The answers go back into the run** (`answer-offline.js apply`), as the lab
   would have attached them: the same confidence threshold (0.6), keyboard
   never passed by the AI.
4. **Scored** against the known answers: for the demo,
   `examples/ai-demo-score.js`; for any other site, a person's labels in
   **Review AI answers** and `npm run ai:agreement`.

With a key, steps 1 to 3 are one run without the preview: the lab asks the
model itself. The offline way is for evaluating a model before giving the lab
a key, or a model the lab has no provider for.

## The demo (2026-11-25)

[examples/demo-site/ai/](../../../examples/demo-site/ai/): three pages of the
demo shop built to make the scan ask every question the AI answers, each with
its correct answer and why in `expected.json`.

| Page | Questions |
| --- | --- |
| `reading.html` | Page title, alt text (a file name, a good one), images hidden as decorative (a "−50%" badge, a divider), a bold paragraph as heading (and the site name that is not one), "Learn more" alone, fields labelled only by `title` or `placeholder` |
| `focus.html` (WCAG 2.2 AAA) | Focus visible (page and per link), focus appearance and non-text contrast (1.4.11) per link, a link whose outline is removed but which shows focus from a script (all three pass), focus order (a `tabindex="1"` link far down comes first), keyboard (page, a clickable menu, a `role="button"` tile), focus not obscured per sticky box (the sticky header hides two links once the page has scrolled) |
| `measure.html` (AAA, added 2026-11-27) | The measure lane: contrast over gradients measured from pixels, text spacing, a replaced viewport tag |
| `keyboard.html` (best practices on, added 2026-11-27) | The walk lane answered by reading: tab order, focus taken by a script, mouse-only handlers, hidden focus, state mismatches, a skip link, nested controls, a server-side map, a scrolling box |
| `text.html` (AAA, added 2026-11-27) | "Is it text": low-contrast symbols that carry information or not, content hidden in one orientation |
| `structure.html` (best practices on, added 2026-11-27) | Structure: form groups, two labels, tables (a title row, a header with no cells, an empty corner), heading order, a header made of a div, a focusable card, a presentation conflict, shared access keys |
| `labels.html` (AAA, best practices on, added 2026-11-26) | Names and labels: a placeholder heading, two fields sharing a label, label in name, a generic link (2.4.9), same-name links and frames, a control named only by its tooltip, unnamed landmarks |
| `dialog.html` (`open: true`, added 2026-11-26) | Keyboard and focus order from the open walk: a modal "Size guide" dialog a keyboard user cannot close (its close control is a span, Escape does nothing) and that does not take focus; a working disclosure beside it; the site name and the title |

**Result:** 36 questions, 36 answered, **36 agree** (38 of 38 since the SVG cases, below); no "pass" where the answer
is "fail", none the other way (earlier runs, on 25 questions before 1.4.11 and
the Help link and on 31 before the dialog page, also agreed on all). On the
dialog page the model failed keyboard because "the dialog's only close control
is a non-focusable span and Escape does not close it", and focus order because
"focus stays on the link instead of moving into the dialog": the open walk's
evidence, read as intended. The model: Claude, run as a
separate agent that saw only the prompts file. The files:
[demo/questions.jsonl](demo/questions.jsonl) (the 36 prompts as the lab writes
them), [demo/answers.jsonl](demo/answers.jsonl)
(its answers, with confidence and reasoning) and [demo/score.txt](demo/score.txt).

**What it shows, and what not.** The demo's cases are clear on purpose: it
shows that every question is asked, that the evidence each needs reaches the
model (the walk's stops, what changed on focus, the pixels measured, what
covers what, what Tab never reaches) and that a model can settle them from it.
It does not show how accurate the AI is on real sites, where cases are less
clear: that needs real pages and a person's labels, below.

What the demo found in the lab while it was built, all fixed: the focus walk
skipped links with a positive `tabindex` (it now follows the page's own Tab
order); elements in a sticky header were not matched to their questions (now
matched by their place in the page, not their position); the log of what was
sent named the scanner's check instead of the question asked (so 2.4.7 and
2.4.13 about the same link looked alike); and a page-level 2.4.12 question had
the same name as the scanner's per-box one.

### Replicate the demo

```bash
node examples/serve-demo-site.js &
```

With a Claude API key (or `A11Y_AI_ENDPOINT`):

```bash
ANTHROPIC_API_KEY=... node src/cli/run-workflow.js examples/specs/ai-answers.spec.json --out runs/ai-demo
```

```bash
node examples/ai-demo-score.js runs/ai-demo/payload.json --why
```

Without one, with any model answering the prompts:

```bash
A11Y_AI_PREVIEW=on node src/cli/run-workflow.js examples/specs/ai-answers.spec.json --out runs/ai-demo
```

```bash
node docs/design/ai-cant-tell-spike/answer-offline.js prompts runs/ai-demo/ai-sent.json runs/ai-demo/questions.jsonl
```

Have the model answer each line of `questions.jsonl` into `answers.jsonl`
(`{"id", "verdict", "confidence", "rationale"}` a line), then:

```bash
node docs/design/ai-cant-tell-spike/answer-offline.js apply runs/ai-demo/payload.json runs/ai-demo/questions.jsonl runs/ai-demo/answers.jsonl runs/ai-demo/answered.json "the model's name"
```

```bash
node examples/ai-demo-score.js runs/ai-demo/answered.json --why
```

To see the answers in the app instead: **Open report** with `answered.json`,
then **Review AI answers**.

## Real websites: the W3C's Before and After Demonstration (not yet run)

The [Before and After Demonstration](https://www.w3.org/WAI/demos/bad/) (BAD)
of the W3C's Web Accessibility Initiative is a site made for evaluation: an
inaccessible version ("before") and a repaired one ("after") of the same four
pages (home, news, tickets, survey), with every problem of the "before"
version documented by the W3C (its pages show them with **Show annotations**).
So the AI's answers can be checked against a published answer rather than
the author's.

`examples/specs/ai-answers-w3c-bad.spec.json` scans the eight pages with
`{ "focus": true }`. **It has not been run here:** this session could not
reach www.w3.org. The URLs follow the site's layout as published; check them
on the first run.

```bash
A11Y_AI_PREVIEW=on node src/cli/run-workflow.js examples/specs/ai-answers-w3c-bad.spec.json --out runs/w3c-bad
```

Then, as for the demo, have a model answer `questions.jsonl` (or run it with a
key and no preview), apply the answers, and:

1. Open `answered.json` (or the run's `payload.json`) in the app's **Open
   report**, then **Review AI answers**.
2. Answer each question yourself from the page and the W3C's annotations
   (pass, fail or unsure, with why when you differ). Tick **Show the AI's
   answer before I decide** off, so it does not steer you.
3. **Download report**, then measure:

```bash
npm run ai:agreement -- "AI answers on the W3C's Before and After Demonstration.zip" --preview
```

`--preview` scores the answers the report holds without asking again; without
it (and with a key) the questions are asked again, to compare models or
lessons. What to look at first: how often the AI says pass where you said
fail, per check (`agreement.md`). The "after" pages are a check of the other
side: there the AI should find little to fail.

Record the result here as the demo's is: the run's `questions.jsonl` and
`answers.jsonl` (they hold only the W3C's public demo content), the labels
(the downloaded report's `aiReview`) and `agreement.md`.

Before running it on a customer's site, read
[../ai-cant-tell-data-and-agents.md](../ai-cant-tell-data-and-agents.md).

### Result (2026-11-25)

All eight pages loaded at the URLs in the spec. 77 questions; a model (Claude,
a separate agent that saw only the prompts) answered them blind. The labels
are **not a person's**: the same assistant wrote them from the W3C's
annotations (the Annotations page of each "before" page) and the pages' code,
with the source in each note; where neither settled it, "unsure". The
"after" pages are labelled pass, as the W3C's accessible versions. Treat the
numbers as a first reading, to be redone with a person's labels. Files:
[w3c-bad/](w3c-bad/) (`questions.jsonl`, `answers.jsonl`, `labels.json`,
`agreement.md`); the first run, before the walk was fixed, is in
[w3c-bad/first-run/](w3c-bad/first-run/).

61 cases (a question about the same logo on many pages is one case); 4 unsure
labels are not scored.

| | First run | After the walk fix |
| --- | --- | --- |
| Agree | 36 of 57 (63%) | **46 of 57 (81%)** |
| Of those answered | 88% | **98%** |
| Pass where the label says fail | 5 | **1** |
| Unresolved (low confidence, or unsure) | 16 | 10 |
| Focus visible | 3 of 7 | **7 of 7** |
| Keyboard | 0 of 8 | 4 of 8 (4 unresolved) |

- **Fixed by the walk:** every "before" page has links with
  `onfocus="blur()"` (14 on the home page; the W3C does not itemise it, the
  code does). The walk used to read "nothing has focus" as leaving the page and
  stopped at the first, so the model never saw them and passed focus visible.
  It now records an element that took focus and lost it at once as a stop with
  `lostFocus`, goes on, and lists it in `unreachable`. On the home page it
  finds 15 of them within the 40 stops.
- **The one pass where the label says fail:** the news photo whose alt carries
  information the page does not show (the W3C's Note 10).
- **Unresolved are mostly confidence:** for instance "Click here" and "Read
  More..." were answered fail at 0.55, under the 0.6 threshold (0.7 and 0.8
  in the first run). A blind model's confidence varies from run to run, so
  read small differences with care.
- **Focus order:** 3 of 5 labelled cases, the rest unresolved; only the survey
  is a labelled fail (Note 06). Keyboard: the 4 unresolved are to look at in `answers.jsonl`.

A model's run-to-run variation and my own labels are the two limits of this
reading. Next: a person's labels (Review AI answers on `answered.json`), and
a run with a key through the lab's own call.

**Third run, with whole walks** (`focusStops: 80` in the spec: every page has 48
to 57 stops, and the default of 40 cut each walk short). Files:
[w3c-bad/run3-full-walks/](w3c-bad/run3-full-walks/). **48 of 57 agree (84%),
96% of those answered**; focus order 4 of 5 (was 3), focus visible 7 of 7,
keyboard 4 of 8 (the rest are "after" pages, where the AI may not pass). Two
"pass" where the label says fail: the news photo (Note 10) and now one of the
generic links ("Click here"/"Read More..."), which the model failed in the
other two runs: the same questions vary from run to run. **A caveat on this
run:** its blind agent found the prompts too large to read whole and
summarised them with a script (counting lost-focus, hidden and unchanged
stops) before answering. That is a model's workaround, not the lab's
behaviour, but it shows that prompts for a page with 50 or more stops are
large. Worth measuring (tokens per question) before a customer run.

**Fourth run, with the current code** (2026-11-25, later: compact evidence
before the question, `registry-4`; whole walks). Files:
[w3c-bad/run4-current-code/](w3c-bad/run4-current-code/); same labels
(`labels.json`, still the assistant's, not a person's). All eight walks ended
by leaving the page and put the page back (46 to 57 stops). The same 77
questions (on these pages the scanner asks no per-element focus question, so
1.4.11 does not come in). The prompts, 693,000 characters (about 173,000
tokens; a walk question about 22,500 characters), were split into four
batches, each answered blind by a separate model that read every prompt
itself (no summarising script, unlike run 3).

| | Run 3 | **Run 4** |
| --- | --- | --- |
| Agree | 48 of 57 (84%) | **47 of 57 (82%)** |
| Of those answered | 96% | **98%** |
| Pass where the label says fail | 2 | **0** |
| Fail where the label says pass | 0 | 1 |
| Unresolved | 7 | 9 |
| Focus order | 4 of 5 | **5 of 5** |
| Focus visible | 7 of 7 | 7 of 7 |
| Keyboard | 4 of 8 | 4 of 8 (the 4 "after" pages: the AI may not pass) |
| Decorative images | 10 of 10 | 7 of 10 |

- **No pass where the label says fail**, the costly mistake: the news photo
  (Note 10) and the generic link are now left open rather than passed.
- **The fail where the label says pass is the model's mistake, and shows a
  gap in the evidence.** On the survey page, blank spacer images sit between
  the radio buttons and their labels, stretched to different widths (5, 10,
  17 px). Seeing the widths change row by row in 350 characters of code, the
  model took them for a results bar chart; the live page shows a question
  (radio buttons), not results. The page gives it the image's file name and
  size, not what it shows. **A next step:** say whether an image is blank or
  transparent (read in the page from a canvas), so a spacer reads as one.
- Run-to-run variation stays the main noise: the same questions move between
  agree and unresolved from run to run (the news photo, the "after" home
  thumbnail). A person's labels, and more cases per check, are what make
  these figures more than a first reading.

**Fifth run: images say what they show** (2026-11-25, later). The cause of
run 4's wrong fail is fixed: for an image question the page now reads the
picture's pixels from a canvas it never adds to the page, and the evidence
says what it shows (`image.look`: `blank` when fully transparent, the number
of colours and the main one; "could not be read" for an image from another
site, whose pixels the browser keeps from the page). Prompt version
`registry-5`. On the W3C pages the five survey spacers now read
`"blank": true`; photos read as hundreds of colours. Files:
[w3c-bad/run5-blank-images/](w3c-bad/run5-blank-images/); answered blind by
four separate models as in run 4; same labels (the assistant's).

| | Run 4 | **Run 5** |
| --- | --- | --- |
| Agree | 47 of 57 (82%) | **47 of 57 (82%)** |
| Of those answered | 98% | 98% |
| Pass where the label says fail | 0 | 1 |
| Fail where the label says pass | 1 | **0** |
| Unresolved | 9 | 9 |
| Decorative images | 7 of 10 (1 wrong fail) | **8 of 10, none wrong** |

- **The spacers:** all five agree now, each answered "decorative" from
  `blank: true`.
- **The wrong pass is the news photo again** (Note 10: its alt carries
  information the page does not show). Run 3 passed it, run 4 left it open,
  run 5 passed it: the same hard question moving from run to run, not a
  change in what the model is given (its evidence is the alt text and the
  text around it, not the picture). Over runs 3 to 5 the wrong answers are
  each a different case: variation, which only more cases and a person's
  labels will measure.

**What a run costs in prompt size** (measured on the third run's 77 questions,
characters ÷ 4 as tokens): 964,000 characters, about 241,000 tokens. The 24
page-level focus questions (keyboard, focus order, focus visible: one each per
page) are about 8,400 tokens each and carry the same walk three times, so they
are about 200,000 of it; the others are 500 to 700 tokens. Sending the
evidence compactly and without null fields (prompt version `registry-3`; same
information) cuts it to 693,000 characters, about 173,000 tokens (-28%; a walk
question 33,500 to 22,500 characters). Then the evidence was put before the
question and marked for the Claude API's prompt cache (`registry-4`,
`A11Y_AI_PROMPT_CACHE`): the three focus questions about a page share their
start, so the second and third read the walk from the cache, at a fraction of
the price (not fewer tokens sent). Not measured with a real key yet: the cached
tokens show in the API's usage. Not done: one call for the three questions (it
would break the endpoint's one-question contract), or a shorter record per stop.

## More real sites: UW Accessible University and the GOV.UK audit (2026-11-25)

Two more public sites built with documented accessibility problems, scanned
with the current code (`registry-6`) and answered blind as before (five
separate models; changed prompts answered again by a sixth, unchanged ones
reused). Labels: the assistant's, written as rules from each site's own
documentation and the page source before any answer
([label-rules.js](label-rules.js), with [list-cases.mjs](list-cases.mjs) to
list a run's cases); not a person's.

- **[UW Accessible University](https://projects.accesscomputing.uw.edu/au/)**
  (University of Washington; it moved from www.washington.edu): a university
  home page, inaccessible ("before") and repaired ("after"), with every
  problem listed on its [info page](https://projects.accesscomputing.uw.edu/au/info.html).
  Spec: `examples/specs/ai-answers-uw-au.spec.json`. Files: [uw-au/](uw-au/).
- **[GOV.UK accessibility tool audit](https://alphagov.github.io/accessibility-tool-audit/test-cases.html)**
  (the Government Digital Service): about 140 small test pages, each with one
  documented problem, built to test tools. 23 of them, those the AI's
  questions concern (titles, headings, images, links, labels, focus,
  keyboard); for the page-title and keyboard-trap cases, the example pages they
  link to. Spec: `examples/specs/ai-answers-govuk-audit.spec.json`. Files:
  [govuk-audit/](govuk-audit/).

| | UW AU | GOV.UK audit |
| --- | --- | --- |
| Questions sent | 45 | 79 |
| Labelled cases | 47 | 98 (1 unsure, not scored) |
| Agree | 38 (81%) | 60 (61%) |
| **Of those answered** | **38 of 38 (100%)** | **60 of 62 (97%)** |
| Pass where the label says fail | 0 | 2 |
| Fail where the label says pass | 0 | 0 |
| Left open | 9 | 36 |

- **Left open is mostly by design.** UW: 5 keyboard questions on the
  repaired page (the AI may not pass keyboard), 3 alt-text questions on the
  divider images ("horizontal line graphic"), 1 link. GOV.UK: 11 keyboard
  questions the AI may not pass, 22 focus questions on test pages with nothing
  to focus, and 3 real hesitations ("Read more", the invisible-focus button,
  one keyboard case).
- **The two wrong passes are WCAG readings the audit is stricter than.**
  "Click here" in the sentence "...for more information on the Rocky
  Mountains" (the model: it meets 2.4.4, AA, from its sentence, not 2.4.9,
  AAA); and a search field with only a placeholder before a "Search" button
  (the model: the button tells what the field is for, as WCAG's technique G167
  accepts). The labels, written from the audit's list, were kept as they were;
  both readings are recorded here.
- **What these sites found in the lab, fixed before the final scoring:**
  - The focus walk stopped at a `<video>` with its own controls (focus moves
    into the player's controls while the video stays the focused element), so
    it never reached the UW form below it. It now treats video, audio and
    embedded objects as it treats an iframe: Tab on inside them, as one stop,
    and calls it stuck after 20 presses (`stuck-inside`). The UW walk went from
    27 stops to 41.
  - Keyboard was not asked on a page where Tab reaches nothing, though what a
    mouse can use there (a fake button, concertina items) is the answer: it is
    asked now (the four concertina items and the fake button are now failed).
  - The focus order question now says to judge the order only: the model had
    failed UW's order for its unreachable controls and invisible focus, which
    other criteria cover.
  - The page-title label rule passed the GOV.UK example titled "Insert title
    here"; corrected (the model had failed it, rightly).

### Replicate

```bash
A11Y_AI_PREVIEW=on node src/cli/run-workflow.js examples/specs/ai-answers-uw-au.spec.json --out runs/uw-au
```

```bash
A11Y_AI_PREVIEW=on node src/cli/run-workflow.js examples/specs/ai-answers-govuk-audit.spec.json --out runs/govuk
```

Then for each: `answer-offline.js prompts`, a model answers, `answer-offline.js
apply`; `list-cases.mjs` and `label-rules.js` (au or gov) for the labels, put
into the answered report as its `aiReview`; and `npm run ai:agreement --
<report> --preview`. With a key, run without the preview and skip the offline
steps.


## More of the GOV.UK audit: 42 more pages (2026-11-25)

The next 40 test pages the AI's questions could concern (images, image
buttons, links, form labels, headings, keyboard, lightboxes, iframes) and the
empty- and missing-title example pages, scanned with the same code
(`registry-6`), answered blind by three separate models (one per batch), and
labelled the same way before any answer was read: new rules in
[label-rules.js](label-rules.js), checked to leave every label of the first
GOV.UK run unchanged. Spec: `examples/specs/ai-answers-govuk-audit-more.spec.json`.
Files: [govuk-audit-more/](govuk-audit-more/).

| | 42 more GOV.UK pages |
| --- | --- |
| Questions sent | 149 |
| Labelled cases | 167 (5 unsure, not scored) |
| Agree | 107 (66%) |
| **Of those answered** | **107 of 107 (100%)** |
| Pass where the label says fail | 0 |
| Fail where the label says pass | 0 |
| Left open | 55 |

Per check: page title 40 of 40, focus visible 31 of 31 answered, focus order
29 of 29 answered, the image, link and heading questions 7 of 7; keyboard 0
of 32 answered, by design (the labels are mostly passes, which the AI may not
give).

- **Left open:** 32 keyboard questions; 20 focus questions on pages with
  nothing to focus (`no-focus-stops`); 3 questions about lightboxes and 1
  role=button keyboard case (below); 1 real hesitation: the BBC logo with an
  empty alt and a title, whose rationale argues for a fail ("the title
  attribute does not count") but whose verdict is unsure.
- **What the walk cannot see:** it only presses Tab. A lightbox's problems
  (its close button cannot take focus, Esc does not close it, focus is not
  moved into it or kept there) and a link with role=button that ignores the
  space bar appear only once a control is used. The model said so and left
  them open, rightly; a walk that opens what it finds would be needed to
  answer them.
- **One label corrected after scoring:** the rule passed focus visible on the
  "blank link text" page; the link there is empty (`<a href="…"></a>`), has
  no size, and the walk recorded it hidden while focused, so focus cannot be
  seen. The model failed it, rightly; the rule now fails it, and its note
  says it was corrected.
- **Left unsure in the labels:** focus visible on the two iframe pages (the
  framed page has nothing to focus; the model failed both, as the iframe
  showed no change) and three lightbox cases whose WCAG reading depends on
  the opened lightbox.

With this run there are 369 labelled cases over the three sites (W3C 57, UW
47, GOV.UK 98 and 167); page title, focus visible, focus order and keyboard
now have more than 30 each.

```bash
A11Y_AI_PREVIEW=on node src/cli/run-workflow.js examples/specs/ai-answers-govuk-audit-more.spec.json --out runs/govuk-more
```

Then as above, with `label-rules.js … gov`.

## Correct markup: the W3C WAI tutorials (2026-11-26)

The sites above are built with problems; this one tests the other side,
whether the AI fails markup that is right. The W3C's
[WAI tutorials](https://www.w3.org/WAI/tutorials/) (Images: informative,
decorative, functional, text, complex, groups, image maps; Forms: labels,
instructions, grouping; Page structure: headings, content; Menus; the
Carousels working example): each example carries the alt text, empty alt or
label the tutorial recommends, so it is labelled pass from the tutorial's own
text. Reading questions only (no focus walk), the same code (`registry-6`),
answered blind by two separate models. Labels: the `wai` rules in
[label-rules.js](label-rules.js), written before any answer. Spec:
`examples/specs/ai-answers-wai-tutorials.spec.json`. Files:
[wai-tutorials/](wai-tutorials/).

| | WAI tutorials |
| --- | --- |
| Questions sent | 102 (the site's header and footer repeat on every page: 63 cases) |
| Labelled cases | 63 (3 unsure, not scored) |
| Agree | 58 of 60 (97%) |
| **Of those answered** | **58 of 58 (100%)** |
| Fail where the label says pass | 0 |
| Left open | 2 |

Per check: alt quality 25 of 26, decorative images 18 of 18, page title 13
of 14, the label and the site name (bold as heading) 1 of 1 each.

- **Left open, both reasonable:** the Headings tutorial's diagram, whose
  long alt text is cut off in the evidence ("…including the footer which –"),
  so the model could not judge the rest; and the title "Working Example" of
  the Carousels example, which the model read as generic (fail, 0.55, under
  the threshold).
- **Unsure in the labels:** the bold "Techniques:" and "Success Criteria:"
  lines over the link lists in the related-resources box: a label or a small
  section title, as people read it. The models called them labels (0.6).
- **Found in the offline tool, fixed:** when several elements ask the same
  question with the same evidence (the same icon on every page), the lab asks
  once and reuses the answer (`reused`). `answer-offline.js apply` gave the
  answer only to the one asked, so the others stayed open as `preview`; it
  now copies it to them, as the lab's own call does. Here that was 106
  entries and one case (57 of 60 before). UW and both GOV.UK runs are
  unaffected: every open case there has its own reason. W3C run 5 was not
  re-checked.

With this run: 432 labelled cases over four sites. Reading questions: alt
quality 56, decorative images 33, page title 87, bold as heading 8 (5 scored), link
text 6, field labels 3. Link text and field labels need other sources: the
scanner settles most of them itself.

```bash
node src/cli/run-workflow.js examples/specs/ai-answers-wai-tutorials.spec.json --out runs/wai
```

(With `A11Y_AI_PREVIEW=on` for the offline steps, then `label-rules.js … wai`.)

## The open walk on the GOV.UK keyboard pages (2026-11-26)

The 42-page run left the lightbox and role=button cases open because the
walk only pressed Tab. With the open walk (`open: true`, built for them; see
the user guide), the 12 keyboard and focus order pages of the audit (four
lightboxes, a role=button link, a fake button, concertina, tooltips,
dropdown navigation, a keyboard trap, wrong order, tabindex above 0) were
scanned again with the same code otherwise (`registry-7`), answered blind by
a separate model, and scored against the same `gov` labels. Spec:
`examples/specs/ai-answers-govuk-open.spec.json`. Files:
[govuk-open/](govuk-open/).

| | 12 keyboard pages, open walk |
| --- | --- |
| Questions sent | 48 |
| Agree | 35 of 48 (73%) |
| **Of those answered** | **35 of 36 (97%)** |
| Pass where the label says fail | 0 |
| Fail where the label says pass | 1 |
| Left open | 12 |

**What the open walk recorded** (pressed on 6 pages): every lightbox opened
with Enter and left focus on its link; on two the close control is a `span`
that cannot take focus, and Escape closes them; on one Escape does not close
it, and its X link can take focus and closes it; the role=button link does
nothing with Space and leaves with Enter (stopped). The "focus not moved"
lightbox moves itself to the end of the page when it opens, so the page was
left changed (logged, answers kept).

**What the model made of it:** the facts, read right, and by WCAG they settle
less than the audit's list. Escape is a keyboard way to close, and an X link
is another, so none of the lightboxes is out of keyboard reach: keyboard
stayed open on all four (the AI may not pass it), with the reason stated
("the close X cannot take focus but Escape closes it"). The role=button link
was called a 4.1.2 problem (it works with Enter), not 2.1.1. On these small
pages the lightbox is the next Tab stop after its link and is not marked as
a modal dialog, so the model did not fail the order for "focus not moved" or
"not kept" (both under the threshold). The labels for "close button" and
"role=button" keyboard are the audit's (fail), kept as written before the
run; by WCAG 2.1.1 the model's reading is the better one.

- **The one wrong answer:** focus order failed on the keyboard trap page
  for the trap itself (2.1.2, not the order). Nothing was pressed there:
  run-to-run variation, not the open walk; the first GOV.UK run did not.
- **A limit:** the dropdown navigation opens on hover and its top link says
  nothing (`aria-haspopup` missing), so the open walk does not press it;
  keyboard stays open there, rightly unsure.
- **So:** the open walk makes the evidence complete for a person (the review
  lists each pressed control in a sentence) and lets the AI fail a dialog
  that truly cannot be closed or used with the keyboard; on these test pages
  there was none, so it moved no verdict.

```bash
A11Y_AI_PREVIEW=on node src/cli/run-workflow.js examples/specs/ai-answers-govuk-open.spec.json --out runs/govuk-open
```

## The open walk on working widgets: the W3C ARIA Authoring Practices (2026-11-26)

The GOV.UK pages test the open walk on problems; the W3C's
[ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/) examples test it
on widgets that work: their reference implementations of a modal dialog, an
alert dialog, two disclosures, two menu buttons, an accordion, a menubar and
a select-only combobox, on the W3C site. Scanned with
`open: "buttons"` (built for them: the modal dialog opens from a plain
button), answered blind by five separate models (the walks of 53 to 61 stops
make long prompts), labelled pass throughout (`apg` rules in
[label-rules.js](label-rules.js), before any answer). Spec:
`examples/specs/ai-answers-apg-open.spec.json`. Files: [apg-open/](apg-open/).

| | APG examples, open walk |
| --- | --- |
| Questions sent | 57 (55 cases) |
| Agree | 46 of 55 (84%) |
| **Of those answered** | **46 of 46 (100%)** |
| Fail where the label says pass | 0 |
| Left open | 9: keyboard on every page, which the AI may not pass |

Focus visible, focus order, page title, decorative images and site names
all agreed. On keyboard the model stayed unsure with the right reasons: "the
dialog opened with Enter, took focus, has a focusable Cancel button and
closes with Escape"; on the menubar, the three items Tab never reaches are "a
roving tabindex normally reached with arrow keys", not a fail.

**What these pages found in the lab, fixed:**

- Most dialogs open from a plain button, which the open walk never pressed:
  `open: "buttons"` now does, except a button whose name says it acts, and
  every mode now stops any request that could change something on a server.
- On every W3C page the Tab walk counted as a changed page (a skip-to-content
  element sets an attribute as focus passes), so all focus answers would have
  been dropped. The walks are now judged by what the page shows, not its
  markup; this run is the first with the fix.
- An accordion section open from the start was left closed; it is now
  pressed back. A dialog box whose text ends in "Close" was taken for its
  close control; real controls come first. "No" closes a confirmation, and a
  "Discard" button is not pressed.
- After this run: on the combobox, focusing it scrolled the page and the
  site's "Back to Top" button appeared, which was taken for what opened (the
  model rightly distrusted it). What shows is now noted after focusing and
  settling, and a control with `aria-controls` counts only what it controls.

```bash
A11Y_AI_PREVIEW=on node src/cli/run-workflow.js examples/specs/ai-answers-apg-open.spec.json --out runs/apg-open
```

## SVG text alternatives, and the combobox fix confirmed (2026-11-26)

The roadmap's first `read` check: `svg-text-alternative-quality`, the most
frequent unanswered "can't tell" in the runs (97 occurrences, from 5 distinct
SVGs: the W3C site's header and icons repeat on every page). The evidence
gives what an inline SVG draws without its path data (title, desc, the
symbol it uses, classes, text in it; `registry-8`).

- **Demo:** two cases added to `reading.html` (an icon named "Search
  products" in a link, pass; one titled "Layer 1" in a button, fail). The
  whole demo, answered blind again: **38 of 38**
  ([demo/score.txt](demo/score.txt)).
- **Real pages:** the 5 distinct SVGs of the W3C pages (the W3C and WAI
  logos linking home, the search button's magnifier "Submit Search", two
  external-link icons "External Site" and "External Link"), labelled pass
  before any answer: **5 of 5 pass**, each for the right reason ("its name
  says where the link goes"; "the link goes to GitHub, outside the site").
  Files: [svg-w3c/](svg-w3c/). Five cases only: more real SVGs, with some
  that fail, are needed before the check is trusted.
- **The combobox fix** (after the APG run): the APG combobox page scanned
  again, its keyboard and focus order questions answered blind: what opened
  is now its listbox alone (14 elements, none in the Tab order, Escape closes
  it); keyboard unsure (the only answer allowed), focus order pass. No more
  "Back to Top".

## Image map areas and image buttons (2026-11-26)

`area-alt-quality`, `input-image-alt-quality` and `input-image-alt-decorative`
(`registry-9`): the evidence now has the picture behind them (an area's map
image and its place on it, with the other areas; an image button's own
picture).

- **Demo:** six cases added to `reading.html` (a garden plan, its alt, two
  areas "Greenhouse" and "Area 2", three image buttons: "Check delivery", a
  file name, alt="" with aria-label "button"). The whole demo, answered blind:
  **44 of 44** ([demo/score.txt](demo/score.txt)). On the first run the last
  page was left open: the workflow's call budget (40 for the run) was used up
  by the new questions; the demo now allows 80.
- **Real pages:** scanned for these checks: three GOV.UK image-button test
  pages, the W3C demo's eight pages, UW's two. Only one question came up:
  GOV.UK's image button with alt "click", labelled fail: **failed**, "a
  generic word that does not say what the button does"
  ([image-buttons/](image-buttons/)). Real image maps and image buttons are
  rare on these sites; the checks need other sources of cases.

## Objects, embeds, canvas, video posters, redundant alt (2026-11-26)

The rest of the text alternatives (`registry-10`): the evidence has what an
object, embed or video embeds (`image.embedded`) and its picture when that is
an image; a canvas is read from its own pixels.

- **Best practices were never asked.** The AI pass, the review, the offline
  tool and the demo score read only `canonical.findings`; best-practice
  findings (`includeBestPractice`) live in `canonical.bestPractices`, and a
  rule with one check may leave its occurrence without an `atomicCheckId`.
  All now read both, and the rule names the check. This opens the 32
  `code`-lane and other best-practice checks to the AI when they are added.
- **Demo:** six cases added (an object with a bar chart, an embed titled by
  its file name, a canvas named "canvas", a cart icon whose alt repeats its
  link text, its alt quality, a video identified by its figcaption); the
  reading step now includes best practices. The whole demo: **50 of 50**
  (14 new or changed prompts answered blind; the 36 unchanged kept their
  answers).
- **Real pages:** four cases, labelled before any answer: GOV.UK's red panda
  image whose alt repeats its link text (fail), GOV.UK's
  `<object data="foo">` with fallback "Alternative text" (fail), UW's video
  before and after the repair, each named by the text "AU Video" just before
  it (pass, a styled div and an h2): **4 of 4**, for the right reasons
  ([media-alt/](media-alt/)). Too few to trust these checks yet.

## Names and labels (2026-11-26)

The roadmap's second family (`registry-11`): `heading-quality`,
`form-control-label-quality`, `label-in-name`, `control-name-title-only`,
`link-name-quality-link-only`, `identical-links-same-purpose`,
`identical-iframes-same-purpose`, `landmark-unique`. Their key facts are what
the checker itself reports for each occurrence (the fields sharing a label,
where same-named links go, the other landmarks), which never reached the
model: questions can now ask for it (`reported`).

- **Demo:** a page of its own, `labels.html` (AAA profile, best practices
  on), 14 cases. The whole demo: **64 of 64**.
- **Real pages:** scanned with the AAA profile and best practices: GOV.UK's
  pages for these problems, the W3C demo, UW, three W3C pages. 24 questions
  in four checks, labelled before any answer
  ([names-labels/](names-labels/), `labels.json` by question):

  | Check | Cases | Agree |
  | --- | --- | --- |
  | `form-control-label-quality` (GOV.UK: two fields "Name") | 2 | 2 |
  | `identical-links-same-purpose` (GOV.UK "lions", W3C "read more...", UW "click here") | 7 | 7 |
  | `landmark-unique` (the WAI forms tutorial: 14 unnamed asides) | 14 | 14 |
  | `link-name-quality-link-only` (UW's "Info" link) | 1 | 0 |

  The one difference is a reading: "Details about all known issues are on
  the Info page", where "Info" is the page's name in the site's navigation.
  Labelled pass (the text names the page it leads to); the model failed it
  at 0.6 ("out of context, 'Info' does not say what information"), a
  defensible reading of 2.4.9 (AAA). Kept for a person to settle. The 14
  landmark cases are one problem on one page, so they weigh less than
  their count. Headings, label in name, frames and title-only names had no
  real case here.

## Structure (2026-11-27)

The roadmap's third family (`registry-12`): form groups, multiple labels,
tables (a title row, no headers, headers with no cells, empty headers),
heading order, bypass blocks, page zones, region, focusable non-controls,
presentation conflicts, shared access keys. A person looks at more than the
element, so three evidence kinds are read from the page: `table` (caption,
first rows cell by cell), `outline` (the page's headings, the element marked)
and `landmarks` (landmarks with names and first text, skip links, what lies
outside them).

- **Demo:** a page of its own, `structure.html` (best practices on). The
  whole demo: **77 of 77**. One case was dropped: a "Notes" header over a
  missing cell, labelled fail, which the model passed as "an empty column",
  a reading the question itself allows; the case was ambiguous, not the
  answer. A table of header cells only, tried instead, is not asked about by
  the engine. `td-has-header` and `bypass-blocks-present` have no demo case
  (the engine takes a two-cell table for layout; the page has headings).
- **Real pages:** GOV.UK's pages for form groups, tables, headings, labels,
  access keys and presentation roles, the W3C demo, UW, with the AAA profile
  and best practices on. 37 questions scored in seven checks, labelled before
  any answer ([structure/](structure/)): **37 of 37**, no wrong answer
  either way.

  | Check | Cases | Agree |
  | --- | --- | --- |
  | `td-has-header` (the W3C demo's layout tables, pass; its concert table, fail; GOV.UK's table without headings, fail) | 11 | 11 |
  | `page-zones-landmark` (the W3C demo's header, nav and footer divs, UW's banner and menu, fail; an h2 classed "header", pass) | 14 | 14 |
  | `form-group-name-present` (GOV.UK's radios and checkboxes, the W3C survey) | 4 | 4 |
  | `heading-order` | 4 | 4 |
  | `empty-table-header` (corner cells over row headers, pass, though the GOV.UK audit lists one) | 2 | 2 |
  | `form-control-single-label` | 1 | 1 |
  | `bypass-blocks-present` (UW's inaccessible page) | 1 | 1 |

  Left out: `region`, 179 questions about the same few blocks outside
  landmarks on these pages, too many to label by hand and mostly one
  problem repeated; one table labelled unsure (a one-row table holding an
  empty header) not scored. Tables, `focus-order-semantics`,
  `presentation-role-conflict` and `accesskeys` had no real case here.

## "Is it text", and step 1 done (2026-11-27)

The last `read` family (`registry-13`): `contrast-minimum` and
`contrast-enhanced` for the reasons reading can settle (a symbol that may
not be text, logo text, a contrast switch, a placeholder; reasons that need
a measurement stay "unsure"), `symbol-graphic-contrast` (do low-contrast
symbols carry information) and `css-orientation-lock` (does a rotation or a
block hidden in one orientation restrict use). With it every check of the
inventory's `read` lane is answered: 46 of 132.

- **Demo:** a page of its own, `text.html` (AAA): a grey star rating with no
  text (fail), a grey arrow after "Next page" (pass), content hidden in
  portrait (fail). The whole demo: **81 of 81**, after the call budget was
  raised again (81 questions, 80 allowed: one left open; now 120). The two
  contrast checks get no demo case: the engine sends symbols to
  `symbol-graphic-contrast` and fails a light placeholder outright; their
  other reasons need engine settings (`logoText: 'ask'`,
  `contrastSwitch: 'ask'`) or a measurement.
- **Real pages:** 22 pages scanned with the AAA profile (GOV.UK's colour and
  contrast pages, the W3C demo, UW, W3C and APG pages): no question of this
  family came up. These checks have no real case yet.

## The walk lane: step 3 (2026-11-27)

Twelve checks (`tabindex`, `focus-not-removed-by-script`,
`iframe-focusable-content`, `scrollable-region-focusable`,
`mouse-only-event-handlers`, `css-hidden-focus`, the aria-expanded and
aria-checked mismatches, `skip-link`, `aria-hidden-focus`,
`nested-interactive-controls-absent`, `server-side-image-map-absent`). The
engine's own report (the handler's code, its runtime probe, the real state
against the announced one) settles most of them, so they are reading
questions (`registry-14`). Seven of them also take the element's own stop
from the focus walk when there is one (`walkStop`, `registry-15`): reached
or not, its neighbours in Tab order, hidden while focused, focus taken away.

- **Demo:** a page of its own, `keyboard.html` (best practices on), 16
  questions. The whole demo: **97 of 97**. Two corrections on the way: an
  image that is the only content of a link was labelled pass as a
  description; its alt is the link's name, and the model failed it, rightly
  (label corrected); a hover that only enlarged a picture was ambiguous (the
  model said "a visual effect": unsure); it now shows text said nowhere
  else.
- **Real pages, read only** ([walk-lane-read/](walk-lane-read/)): 18 questions
  (GOV.UK's tabindex page, the W3C demo, UW), labelled before any answer: 10
  answered, all agree; 8 unsure, for what only the walk can see: six skip
  links hidden by CSS (do they appear on focus?), what Tab passes before a
  positive tabindex, a menu's onmouseout.
- **Real pages, with the walk** ([walk-lane-walk/](walk-lane-walk/)):
  `focus: true` on the same kinds of page: **23 of 24**, none wrong; the
  skip links (12 of 12) and the tabindex link are now answered from the
  walk's facts; the one open is the menu's onmouseout, whose code is not in
  the evidence.
- **Found on the way:** the walk's `hidden` flag missed elements moved off
  the page to the left or above, clipped to nothing or fully transparent,
  which is how skip links hide; it counts them now (a skip link that comes
  into view on focus is not hidden). Skip links checked by hand in a
  browser: the W3C demo's come into view on focus.

## The measure lane: step 4 (2026-11-27)

Nine checks (`contrast-computable`, `link-in-text-block`,
`text-spacing-content-loss`, `avoid-inline-spacing`,
`reflow-horizontal-scroll`, `resize-text-content-loss`,
`target-size-minimum`, `target-size-enhanced`, `meta-viewport-zoom-enabled`;
`registry-16`). The engine measures most of these and reports what it
found, so they are reading questions on it; `link-in-text-block` also takes
what focus changes (`walkStop`). Contrast the engine cannot compute (text
over an image, a gradient, a blend, a filter) gets a measurement of its own,
`pixels`: a picture of the element as drawn, the contrast of the text colour
against the pixels unlike it, and `nearTextShare`, the share of the box drawn
almost in the text's colour (which is how a background close to the text
colour shows: the ratios cannot).

- **Demo:** a page of its own, `measure.html` (AAA): white text on a
  near-white gradient (fail) and on a dark one (pass), a teaser cut with the
  spacing applied (fail), a one-word label with forced spacing (pass), a
  zoom-blocking viewport tag replaced by one that allows it (pass). The
  whole demo: **103 of 103**. Reflow, resized text and target size raised
  nothing there.
- **Real pages** ([measure-lane/](measure-lane/)), with the focus walk:
  GOV.UK's colour, link, text size, zoom, layout and target pages, the W3C
  demo (background images behind most of its text), UW, three W3C pages.
  162 questions: 158 `contrast-computable`, 4 `link-in-text-block`; no other
  check of the lane came up. **Labels for contrast come from a reference
  measurement** ([contrast-reference.js](contrast-reference.js)), not by
  eye: in a browser of its own, the element's picture with its text and
  again with the text transparent, so the background under each glyph is
  read directly; fail when more than a tenth of it is below the ratio. 141
  pass, 1 fail, 16 not measurable (not scored). The links by reading: two
  with nothing but colour and no change on focus (fail), two whose only
  focus cue is an outline with hover unknown (unsure, not scored).
- **Result:** 144 scored, **137 agree, none wrong** (contrast 135 of 142,
  the one real failure among them, light text at 40px over an image; links
  2 of 2). The 7 left open are readable text the lab's measurement put at
  10 to 30% of the background below the ratio: telling text from background
  by colour counts antialiased edges as background, and the model rightly
  did not decide on it. The reference method (text made transparent for a
  moment) reads the background exactly; using it in the lab would settle
  these, at the cost of changing the page for a moment, which the walks'
  fingerprint check would have to cover. One answering model applied its
  readings with a script keyed on the measured values (it said so).

## Exact contrast, WCAG's reading, and trust (2026-11-27)

Three items of the work the user's decisions left (START-HERE, "Where to
pick up").

- **Exact contrast in the lab** (`registry-17`): `pixels` now reads the
  background under each glyph as `contrast-reference.js` does (a picture
  with the text, then with the text made transparent for a moment, every
  touched style attribute put back, a fingerprint before and after; the
  colour method as fallback). The measure lane's real pages again
  ([measure-lane-exact/](measure-lane-exact/)): all 158 contrast cases
  measured exactly, no page left changed; **144 of 144 agree, none open**
  (the 7 left open by the colour method are settled). The demo: 103 of 103;
  its near-white banner falls back to the colour method (the glyphs are
  invisible on it, so hiding them changes nothing), whose "nearly all the
  text colour" sign gives the fail.
- **Labels by WCAG's reading** (decision 7): 15 GOV.UK labels written by the
  audit's stricter reading were re-read (each note says so):
  "Read more" after the paragraph under its heading (2.4.4 by H80) and
  "Click here for more information on the Rocky Mountains" (G53) pass, the
  search field with a "Search" button beside it passes (G167), the
  lightboxes and the role=button link pass keyboard (Escape or an X link
  closes them, Enter works), and focus order on the non-modal lightboxes
  passes. Effect: the first GOV.UK run's two "wrong passes" were these
  readings, so its answered agreement is **62 of 62**; the other changed
  cases were left open by the AI and move nothing. `label-rules.js` writes
  them so.
- **Trust** (decision 8): `ai:agreement` has a Trusted column (30 labelled
  cases, 95% agreement when answered, no wrong pass), and
  [trust.md](trust.md) (`trust-table.js`) sums the real-site runs per check,
  one run per set of pages: **6 of 33 checks trusted**:
  `contrast-computable` (142 cases), `page-title-patterns` (96),
  `focus-visible` (81), `focus-order` (80), `keyboard` (67, but only 7
  answered: it may only fail), `img-alt-decorative` (50). `img-alt-quality`
  (56 cases, 98%) is held back by its one wrong pass (the W3C news photo).
  The rest have fewer than 30 cases. Labels are the assistant's: trust is
  provisional until a person labels the runs.

## Pictures to the model: decision 5 measured (2026-11-27)

With `ai: { pictures: true }` (and `A11Y_AI_PICTURES` allowing the site), the
image and text alternative questions and `image-of-text` also send the
element's picture. Measured, as decision 5 asks, before wider use: each set
answered blind twice, by one answerer with the pictures (opened from the
files `answer-offline.js prompts` now writes beside the questions) and by
another with the same prompts without them.

**The demo** (`examples/specs/ai-answers.spec.json`, `pictures` on its
reading step; four new `image-of-text` cases and their alt questions):
**114 of 114 agree** with pictures ([demo/score.txt](demo/score.txt),
pictures in [demo/pictures/](demo/pictures/)). Of the 26 picture questions,
without the pictures 24 agree and 2 stay open
([demo-pictures/](demo-pictures/)): the two image buttons drawn as PNGs, one
the word "Go" (fail), one a magnifier (pass). Neither the markup nor the
file name says what they show; the picture settles both at 0.9. The SVG
cases (the "Check" buttons, the logo, the text banner) are read from the
SVG's source either way.

**The W3C Before and After pages** (`examples/specs/ai-answers-w3c-pictures.spec.json`,
the eight pages, reading questions only): 200 questions, 41 with a picture
(31 `img-alt-quality`, 10 `img-alt-decorative`), all labelled by matching
the [w3c-bad](w3c-bad/) labels (by review key; 8 fail, 33 pass). In
[w3c-pictures/](w3c-pictures/):

| | Agree | Open | Wrong pass | Wrong fail |
| --- | --- | --- | --- | --- |
| With pictures | 40 | 1 | 0 | 0 |
| Without | 40 | 1 | 0 | 0 |

The one open is the **news photo** (Note 10) both times, but it moves the
right way: without the picture the answer leaned **pass** (0.55, "the alt
describes the story"), with it **fail** (0.55, "the photo shows a woman in
front of a canyon; the alt asserts an activity the image does not show").
Below the 0.6 threshold either way, so it stays a person's; the earlier runs
passed it outright twice.

**What it says.** Pictures change nothing where the text already settles the
question (alt text read against its context, SVG sources), and settle the
cases only a picture can: a raster image button's text, what a photo shows.
Few cases yet (2 picture-only on the demo, 1 hard photo on the W3C pages):
not enough to trust pictures more widely, enough to keep them opt-in as
decided. Next measurement: a site with raster image buttons or banners, and
photos whose alt claims more than they show.

This run is a re-run of the W3C pages already counted in
[trust.md](trust.md), so the trust table leaves it out.

### Replicate

```bash
node examples/serve-demo-site.js &
A11Y_AI_PREVIEW=on A11Y_AI_PICTURES=localhost node src/cli/run-workflow.js examples/specs/ai-answers.spec.json --out runs/ai-demo
A11Y_AI_PREVIEW=on A11Y_AI_PICTURES=www.w3.org node src/cli/run-workflow.js examples/specs/ai-answers-w3c-pictures.spec.json --out runs/w3c-pictures
node docs/design/ai-cant-tell-spike/answer-offline.js prompts runs/w3c-pictures/ai-sent.json runs/w3c-pictures/questions.jsonl
```

A question with a `picture` field names its file (`pictures/q7.jpg`, beside
`questions.jsonl`); the answerer looks at it with the prompt.

## Forms: decision 6 (2026-11-27)

The `interact` lane's three checks, answered (`registry-19`):

- `invalid-field-error-message` and `live-region-announcements` by
  **reading**: the page is in the state they ask about once the workflow put
  it there (a submission with errors; the live-region hook's record), so no
  option is needed. A field's texts are read for it (`field`: its labels,
  description and error message, each with whether it is shown and heard,
  the text of its row; whether it holds a value, never the value).
- `password-paste-enabled` from the paste handler, and with `ai: { forms:
  true }` on a host in `A11Y_AI_FORM_HOSTS` from a **paste tried** (`paste`:
  cancelled, filled by the page's script, an alert), every field of the form
  put back. The tries come after the reading questions; the pass never
  submits a form.

**The demo** gains a forms page (`examples/demo-site/ai/forms.html`): three
invalid fields (error text beside but not tied: pass; only a red border:
fail; a hidden message and nothing else: fail), three sign-in fields
(`return false`: fail; a handler that only notes the time: pass; a split
one-time code whose handler spreads the digits: pass), two live regions (a
basket status inside aria-hidden: fail; a decorative emoji ticker: pass),
and four incidental questions it raises. **128 of 128 agree**
([demo/score.txt](demo/score.txt)).

**What the paste adds**, the three sign-in questions answered blind again
without it ([demo-forms/](demo-forms/)): `return false` is failed either way
(0.9); the two handlers that call script are left **open** without the paste
("its code is not in the evidence") and answered **pass** at 0.85 with it.
As with pictures: the action settles only what reading cannot.

Not yet on real sites: the GOV.UK pages with errors (its design system's
error pattern) and a real sign-in form on a test system are next.

### Replicate

```bash
node examples/serve-demo-site.js &
A11Y_AI_PREVIEW=on A11Y_AI_PICTURES=localhost A11Y_AI_FORM_HOSTS=localhost node src/cli/run-workflow.js examples/specs/ai-answers.spec.json --out runs/ai-demo
```

## Media and moving content: step 5 done (2026-11-27)

The `media` lane's five checks answered by reading (`registry-20`), with a
`media` reader (`readMedia` in `evidence.js`): for an `<audio>` or `<video>`
its facts (duration when known, autoplay, muted, loop, controls, shown) and
text tracks (with the start of a track file of the same site); the links in
its own section, with the text a same-page link leads to (a transcript one
link away); and the page's controls named for pausing, stopping, hiding or
muting, with their `onclick`. Nothing is played: what only listening can
tell (do the captions match the speech) stays open or a person's.

The engine reports few details for these (its reason is in its summary), and
its transcript search missed an "Episode text" link to a transcript further
down; the section's links found it.

**The demo** gains a media page (`examples/demo-site/ai/media.html`): two
autoplaying sounds (birdsong with a stop button at the top: pass; a spoken
welcome looping with nothing: fail), a muted background video (pass), an
interview video (no captions, no transcript: fail), a podcast with its
"Episode text" (pass) and one without (fail), sliding offers with a pause
button (pass), a spinning decorative sun (fail), two marquees (a stop button:
pass; stops only on hover: fail), and the incidental questions they raise,
plus the reading page's how-to video now asked about. **148 of 148 agree**
([demo/score.txt](demo/score.txt)).

Not yet on real sites: pages with real video players (YouTube or Vimeo
frames are outside the page and not read), podcasts with transcripts, and
carousels.

## The new families on real pages: a survey, pictures sent (2026-11-27)

`examples/specs/ai-answers-survey-pictures.spec.json`: the 77 GOV.UK audit
pages not scanned before and 8 W3C pages chosen for the new families (the
APG carousels, the WAI forms tutorials on notifications and validation, the
image tutorials on text, functional and complex images, the WAI media
guide), with `pictures: true`. 326 questions; **only a few were for the new
families**, so the real pages say little about them yet:

- **Media:** 3 (GOV.UK's audio and video "missing text alternative" pages:
  2 transcripts, 1 captions) and 1 marquee. No autoplay, no moving content:
  the APG carousels rotate by a script timer, which the engine's
  `moving-content-pausable` (CSS and Web Animations) does not see.
- **Forms:** none. GOV.UK's error pages mark errors by colour or not at all,
  never with `aria-invalid`, so the engine has nothing to ask; the WAI
  tutorials' examples are static.
- **Pictures:** 1 `image-of-text` (the WAI functional-images search button)
  and 49 alt and SVG questions that send a picture.

The 54 (all the new-family questions and every question with a picture)
were labelled before any answer was read (5 fail: GOV.UK's object with
"Alternative text" as its fallback, the audio and video with no
transcript or captions, the marquee; 49 pass: W3C's own pages and the
tutorials' good examples), then answered blind twice. In
[survey-pictures/](survey-pictures/):

| | Agree | Open | Wrong |
| --- | --- | --- | --- |
| All 54, with pictures | **54** | 0 | 0 |
| The 50 picture questions, with pictures | 50 | 0 | 0 |
| The same 50, without | 47 | 3 | 0 |

The three the picture settles: the two carousel photos ("Walking Tour in
Amsterdam": without the picture "its accuracy cannot be checked"; with it
"an Amsterdam canal scene", pass at 0.6) and the search button (a
magnifier, no text: `image-of-text` pass at 0.9, unsure without). As on the
demo and the W3C pages: pictures change no answer the text settles, and
settle what only seeing can. These pages are new to the evaluation, so the
run counts in [trust.md](trust.md) (now 37 checks; `img-alt-decorative`
trusted with 82 cases).

Still needed for the new families: pages that use `aria-invalid` with their
errors (a design system's error pattern), live regions, autoplaying media
and animated content, on hosts the environment allows.

## The GOV.UK Design System's error examples (2026-11-28)

`examples/specs/ai-answers-govuk-design-system.spec.json`: the 26 example
pages of the Design System with errors (text input, date input, radios,
checkboxes, select, textarea, file upload, password input, error message,
error summary) and the character count's examples, with pictures; host
`design-system.service.gov.uk`, added to the environment for this. 118
questions.

**No `invalid-field-error-message` question:** every GOV.UK error message
is tied to its field (`aria-describedby`) and shown, so the engine passes
them itself. The forms lane still has no real case; it needs a site whose
errors are marked `aria-invalid` and not tied, or tied to a hidden message.

What it gives instead, all labelled **pass** before any answer was read
(`region`, 45 questions on the example pages' bare layout, left out as
before): 26 page titles, 19 error messages asked as "bold paragraph as
heading" (they are not headings), 17 custom checkboxes and radios whose
native input is hidden (focus shows on the drawn box), 6 one-component
pages with nothing to bypass, 1 live region (the character count's screen
reader status, `aria-hidden` until the threshold), and 4 logos and links.
In [govuk-design-system/](govuk-design-system/):

| Check | Labelled | Agree | Open |
| --- | --- | --- | --- |
| `page-title-patterns` | 26 | 26 | 0 |
| `p-as-heading` | 19 | 19 | 0 |
| `css-hidden-focus` | 17 | 17 | 0 |
| `bypass-blocks-present` | 6 | 6 | 0 |
| `live-region-announcements` | 1 | 0 | 1 (pass at 0.55: "kept aria-hidden while the count is below the threshold, so it carries no message users need until then") |
| logos, back link | 4 | 4 | 0 |
| **Total** | **73** | **72** | **1** |

None wrong. Every label here is pass, so the run says nothing about wrong
passes; it adds cases where the trust table was short: `css-hidden-focus` 29
and `p-as-heading` 26 of the 30 needed, `page-title-patterns` 122. Counted
in [trust.md](trust.md) (6 of 38 checks trusted).

## Topping up the checks short of trust; a walk fix; a question fixed (2026-11-28)

Three sets, each labelled before any answer was read and answered blind:

**The survey's other questions** ([survey-rest/](survey-rest/)): the
questions of the 85-page survey not evaluated before, leaving out `region`
and page titles (already trusted). `landmark-unique` fired 77 times on the
WAI pages' unnamed `<aside>` boxes ("Example", "Code"...): one per kind of
box per page kept (34), all labelled fail (best practice: many unnamed
complementary landmarks cannot be told apart). The 12 contrast cases
labelled by `contrast-reference.js` (8 pass; 4 carousel texts not
measurable, the slides move, left out). 62 cases in all, after one dropped
as a repeat of an earlier run's element and one label corrected.

- 34 of 34 `landmark-unique` fails agreed; contrast 8 of 8; links, tables,
  form groups, scrolling box, mouse handlers, placeholder headings agreed.
- **A label of mine was wrong:** GOV.UK's "table has an empty table header"
  page's empty `<th>` is the corner cell over row headers, which the
  question's own rule passes; labelled fail from the page's title, answered
  pass at 0.85. Corrected to pass.
- **A question was wrong:** `heading-order` said "fail when the jump breaks
  the outline", softer than the engine's own pass and fail (any gap, G141),
  sent in the same prompt; the AI passed two h1→h4 skips by the softer one.
  The question now follows the gap (`registry-21`); the six labelled
  heading-order cases (4 GOV.UK, the demo's, the survey's) answered again
  with it: all fail, as labelled.
- **A judgement:** WAI's bold "Techniques:" and "Success Criteria:"
  paragraphs above lists in its "Related resources" boxes, labelled pass (a
  label for a list, as WAI marks them); the AI failed four at 0.7 ("titles
  the list that follows") and left three open. Kept as labelled, for a
  person to settle; `p-as-heading` is now at 87% when answered.

**Hidden-input checkboxes and radios** ([govuk-design-system-choices/](govuk-design-system-choices/)):
the Design System's checkbox and radio examples
(`ai-answers-govuk-design-system-choices.spec.json`), and the error run
again, now with `focus: true`. Answered first without the walk, every
`css-hidden-focus` question was passed at 0.6, and the answerer said why:
from knowing GOV.UK's pattern, not from the evidence. With the walk the
evidence was misleading too: it recorded only an `outline` change on the
invisible input. **The walk now also compares the control's label and its
`::before`/`::after`** (where a custom checkbox draws its box and focus
ring: `input:focus + label::before`), with a browser test. Then 41 of 57
show "outline, box shadow, border (label::before)" and are passed at 0.75
from the evidence; the 16 radios after the first of their group are not Tab
stops (arrow keys move between them, which the walk does not press) and are
left open. The 17 earlier answers without the walk were taken out of
[govuk-design-system/](govuk-design-system/).

**Trust** ([trust.md](trust.md)): **8 of 40 checks trusted**, newly
`css-hidden-focus` (69 cases, 53 answered, all agree) and `landmark-unique`
(48; 34 of them the WAI asides, one per kind per page). `p-as-heading`
reached 34 cases but is at 87% for the judgement above.

## Phase 2 begins: 3.1.2 language of parts, raised by the AI (2026-11-28)

Built as the agreed design says (roadmap, "Phase 2 design"): a lab-side
finder (`raise.js`, `languageOfPartsInPage`) picks text whose script (three
or more letters of a script the part's language does not use) or common
words (at least two of another language's frequent words, half again as many
as its own) do not fit the language of its part, keeping the smallest
element that holds the passage; one question each through `askOne`; a
"fail" must quote words the lab then finds in that element. Every place
asked is kept in `canonical.aiRaised` with its status; only `raised` ones
are shown, in the review's "Raised by the AI, not confirmed".

**The demo** gains a language page (`examples/demo-site/ai/language.html`):
a French paragraph with no `lang` (raise), the same with `lang="fr"` (not
even picked), a nursery named in French inside an English sentence (picked,
not to raise: a name), a German quotation (raise), a Spanish review inside
`lang="en"` (raise: its language given wrongly), and "Русский" as a link to
the Russian page with no `lang` (raise). **All 5 places answered as
expected**, each raised with the exact words quoted; the demo is **155 of
155** with them ([demo/score.txt](demo/score.txt)).

Not measured yet: real pages. A run of `raise: ["3.1.2"]` over the survey's
85 pages and the WAI tutorials (which mark their own language changes, so
any raise there is likely false) is next, labelled first; the trust rule the
user chose for raised items is 30 labelled items per criterion and 90% of
them real. The review's new section is covered by unit tests of what it
reads and writes (`collectRaised`, `confirmedByCriterion`) and, since
2026-11-28, by a browser test of the dialog in the app
(`app-boot.browserspec.js`).

## 3.1.2 on real pages (2026-11-28)

`examples/specs/ai-raise-language.spec.json`: `raise: ["3.1.2"]` over the
171 pages of the evaluation sites (all the GOV.UK audit pages, the W3C
Before and After demo, the WAI tutorials, the APG examples, UW), as a
preview; [raise-language/](raise-language/) (`places.json`: every place the
finder picked, with its status; `labels.json` written before the answers).

**The finder, fixed on the way, in three rounds:**

1. The first run picked 52 places, nearly all ordinary English on pages
   with no `lang` or a wrong one for the whole page (3.1.1's problem, not
   3.1.2's), and spelled-out letters ("C-H-O-K-E") counted as Portuguese.
2. Skipping parts with no declared language found nothing at all: UW's
   unmarked Spanish paragraph sits on a page with no `lang`. A part with no
   declared language is now compared with the language the page is
   evidently written in (`langDeclared: false` in the facts), and a part in
   the page's dominant language is left out when only the page's `lang` is
   wrong. One-letter words are not counted.
3. GOV.UK's three 3.1.2 test pages were still missed: their French is one
   short quotation ("Allons, Madame plaisante!"), which no word count can
   tell. Two more kinds of place: **a part with its own `lang`** other than
   the page's, or an invalid one ("frrr", which names no language): is it
   right? And **a quoted phrase** of 2 to 12 words with none of its part's
   common words.

Then 39 places: 22 quotations, 13 parts with their own `lang`, 4 by word
count. **Labels** (before any answer): 4 fail (GOV.UK's quotation with no
`lang`, with `lang="frrr"` and with `lang="es"`; UW's Spanish paragraph), 35
pass (English quotations in the tutorials and APG pages, correctly declared
parts, a French photographer's name, and the W3C band "Les Garçons de la
Plage" unmarked: WCAG's Understanding excepts proper names, though W3C's own
repaired page marks it, a judgement noted).

**Answered blind: 4 raised, all 4 real; the 35 others not raised; every
quote found in its element; none open.** The demo's language page (now 6
places, the correctly declared French paragraph added, not raised) agrees
6 of 6; the demo is **156 of 156**.

What this does not measure: problems the finder never picks (recall beyond
its places), which only a person reading the pages can count; and enough
raised items for trust (the user's rule: 30 labelled raised items per
criterion, 90% real; 4 so far, all real).

## Phase 2: 1.3.3 sensory characteristics (2026-11-28)

The second criterion (`raise: ["1.3.3"]`; `"reading"` now holds 3.1.2 and
1.3.3). The finder (`sensoryCharacteristicsInPage` in `raise.js`) picks
English sentences that point at something by colour, shape, size, position
or sound: a verb asking the user to act or look (click, use, see, find...)
with a thing (button, icon, box...) or a position, or a thing said to be
somewhere ("the times are in the box on the right"); with them, the
buttons, links and fields near the sentence, by name.

**The demo** gains a sensory page (`examples/demo-site/ai/sensory.html`):
three instructions that point only by look or place ("click the green
button", "use the round icon on the right", "the times are in the box on
the right": raise) and their twins that also name the thing ("the green
Save button", "the Orders button at the top right", "see Opening hours on
the right": not), and a product's colours, which the finder rightly does
not pick. All 6 as expected, each raised one quoted; the demo is **165 of
165**.

**Real pages** (`examples/specs/ai-raise-sensory.spec.json`, the same 171
pages; [raise-sensory/](raise-sensory/)): 11 places, all labelled pass
before the answers: "the example below" and "see below" pointing at what
follows in reading order (which 1.3.3's Understanding accepts), "tiny text"
and "a larger clickable area" as descriptions, and UW's CAPTCHA, "Please
enter the two words you see below", labelled pass for 1.3.3 (its problem is
the CAPTCHA, 1.1.1). **10 agree; the AI raised the CAPTCHA instruction** at
0.7 ("relies on seeing"): a judgement for a person, kept as labelled. So on
real pages 1.3.3 has 1 raised item, not real by the label. The sites have no
real 1.3.3 failure to find; a site with instructions like "click the green
button" is needed (ask the user for hosts).

## Phase 2: 3.3.2 format instructions (2026-11-29)

The third criterion (`raise: ["3.3.2"]`; `"reading"` now holds 3.1.2, 1.3.3
and 3.3.2). The finder (`formatInstructionsInPage`) picks text-like fields
that expect a format (a `pattern`, `type=tel`, an autocomplete for a date,
card, phone or postcode, digits with a short maxlength, or a label naming a
date, phone, postcode, card, code...) whose label or description shows no
format ("for example", "DD/MM/YYYY", digits); the AI gets the field's
label, description, placeholder and its group's text (a fieldset first, so
a date's hint given once is read). **Never the field's value:** a value in
its markup is blanked; the browser test caught one that went out.

**The demo** gains a format page: a date of birth with a pattern and no
hint, a phone of 11 digits, a card expiry of 4 digits (raise), a start date
whose fieldset gives an example (not), and a reference whose label gives
its format and an e-mail field (not picked). All 4 as expected; the demo is
**171 of 171**.

**Real pages** (`examples/specs/ai-raise-format.spec.json`: the 171 pages
and the GOV.UK Design System's 39 form examples; [raise-format/](raise-format/)).
The first run picked 30 fields, too broadly: words in ids
("passport-issued-day") and labels about names ("Name on passport") counted,
and a date's Day, Month and Year boxes read only their own small group, not
the fieldset's hint. Fixed (the label only, not about a name; the fieldset
first), then 14 fields, labelled before the answers: 4 fail (GOV.UK's
date fields with no format: three single "date of birth"/"date of expiry"
fields and three unlabelled boxes under "Your child's date of birth"), 10
pass (the NI number with its example in its row, "Day Month Year" boxes,
WAI's "MM/YYYY" row, four ZIP codes, passport and licence numbers copied as
printed, and WAI's expiry field filled in with "03.2015", which shows the
format on screen).

**4 raised, all 4 real; 9 rightly not raised; 1 left open** (WAI's
filled-in expiry field, fail at 0.55: blanking the value hides the format
it shows; the price of never sending values, kept). No quote missing.

## The new hosts the user allowed (2026-11-29)

The user allowed five hosts for cases the earlier sites lacked:
dequeuniversity.com (the Mars Commuter demo), ableplayer.github.io (the
Able Player media demos), www.gov.wales and european-union.europa.eu (pages
mixing languages), shoelace.style (web components).
`examples/specs/ai-answers-new-hosts.spec.json`: 20 pages, every "can't
tell" question and all four raised criteria (`"raise": "reading"`), with
pictures; [new-hosts/](new-hosts/).

- **The Mars demo cannot be scanned:** its scripts replace
  `String.prototype.startsWith`, and the engine stops ("a scan of it can't
  be trusted"), which ends the run at that step. Left out of the spec. An
  engine option to keep its own copies of the built-ins from before the
  page's scripts (it suggests "scan it before its scripts change them")
  would let such pages be scanned: a question for the engine.
- **Shoelace's web components gave no name-check result at all** (no fail,
  no "can't tell"): the engine reads their open shadow roots. The parked
  tree lane (decision 4) has nothing to settle there either.
- **Media:** 297 questions, 35 about media. Labelled before the answers,
  only what the pages show: 10 video posters whose headings name the demo
  ("Video with closed captions in one language"), not the video (fail, by
  the question's own rule); 5 media with no transcript and no tracks (fail);
  2 videos with no captions track (fail); the 5 raised places (pass: English
  quotations, English header and navigation rightly marked on the French
  demo, "use the circle attribute"). **Left out** (19): whether captions
  are complete (it takes listening) and transcripts of Able Player videos
  with tracks (the player builds an interactive transcript from them with
  script, which the evidence does not show), and Shoelace's spinner.
- **21 of 22 agree, 1 open (a poster), none wrong.** In the trust table
  (raised items now left out of it: they have their own rule).
- **gov.wales could not be read:** its content network serves automated
  browsers a "403 ERROR" page, so its three pages were error pages, not the
  site (found on 2026-11-29 when 2.4.5 asked about them). Taken out of the
  specs; nothing here is about gov.wales. europa.eu gave no 3.1.2 raise: its
  language changes are marked.

## Phase 2: 1.3.1 structure shown only visually; the first group done (2026-11-29)

The fourth criterion (`raise: ["1.3.1"]`; `"reading"` now holds the whole
first group: 3.1.2, 1.3.3, 3.3.2, 1.3.1). The finder
(`visualStructureInPage`) picks lists made of text (lines split by `<br>`,
or sibling paragraphs, two or more starting with a bullet, dash, star,
number or emoji) and grids of boxes laid out like a table (two or more rows
of the same number of short cells whose left edges line up), none marked up
as a list or table, outside navigation, headers, footers and forms.

**The demo** gains a visual-structure page: steps as numbered paragraphs, a
"•" list in `<br>` lines, a price grid of boxes (raise), and a dialogue of
dash-led lines (not; a first twin, a grid of product cards, was dropped as
ambiguous: six products in boxes can be read as a list). All 4 as
expected; the demo is **177 of 177**.

**Real pages** (`examples/specs/ai-raise-structure.spec.json`, the 210
pages; [raise-structure/](raise-structure/)): 9 places. 8 were the GOV.UK
Design System's radio and checkbox groups, read as grids (each row an input
and its label: the finder checked inside each cell, not the cell itself).
Fixed (a cell that is or holds a control, or a grid in a fieldset, is not a
table), checked on those pages (none picked now) and GOV.UK's list page
(still picked); the fix drops only those 8, so the run was not repeated.
The one left, GOV.UK's "list not marked up as a list" ("* apple" lines
split by `<br>`), labelled fail: **raised, real**, quoted. GOV.UK's table
pages are tables, which phase 1's checks cover.

**The first group, together** (labels by the assistant, before the answers):

| Criterion | Demo | Real places | Raised and real | Raised, not real | Real, not raised | Open |
| --- | --- | --- | --- | --- | --- | --- |
| 3.1.2 language of parts | 6 of 6 | 39 + 4 (new hosts) | 4 | 0 | 0 | 0 |
| 1.3.3 sensory characteristics | 6 of 6 | 11 + 1 | 0 | 1 (UW's CAPTCHA, a judgement) | 0 | 0 |
| 3.3.2 format instructions | 4 of 4 | 14 | 4 | 0 | 0 | 1 |
| 1.3.1 structure shown only visually | 4 of 4 | 1 | 1 | 0 | 0 | 0 |

9 raised on real pages, 8 real; none of the trust counts (30 raised items
per criterion) is near; problems the finders never pick are not counted.

## Phase 2, group 2: pages compared within a run (2026-11-29)

The user chose group 2 after the first. Built: **3.2.3 consistent
navigation** and **3.2.4 consistent identification** (`raise: "pages"`). A
scan step that asks reads its page's facts once (`pageFactsInPage`: its
navigation blocks with their links in order; the links and image controls
of its header, navigation and footer, by where they go and their kind) and
keeps them in the run's shared state (`shared.raisePages`, the last 30
pages); `comparePages` then finds this page's places against the earlier
pages: a navigation block sharing half or more of its links with one on an
earlier page, those links in another order (3.2.3); a link going where one
of the same kind on an earlier page goes, named differently, up to case and
punctuation (3.2.4). The first page of a run has nothing to compare with.

**The demo** gains two pages scanned one after the other
(`consistent-a.html`, `consistent-b.html`): the main navigation with two
links swapped (raise), the footer's contact-form link "Contact us" then
"Get in touch" (raise), "Delivery" then "Delivery information" (not), and
the logo image link and the text "Home" going to the same place (not
compared: different kinds). All 3 as expected; the demo is **184 of 184**.

Real pages: one run per site, so that only pages meant to share their
navigation are compared (`examples/specs/ai-raise-pages-*.spec.json`: the
W3C demo's before pages and its after pages apart, the WAI tutorials, the
APG examples, gov.wales, europa.eu).

**Group 2 done (2026-11-29): 2.4.5 multiple ways and 3.2.6 consistent help
added.** 2.4.5 is per page: the lab counts the ways a page offers to reach
the site's other pages (a navigation, or a menu made of a plain list of
links; a search; a site map; an index; breadcrumbs; a table of contents)
and asks only when it finds fewer than two. 3.2.6 compares help mechanisms
(help, FAQ, support, contact, chat, phone and e-mail links) with an earlier
page's: one that changed region, or fell out of the longest common order,
is a place (comparing positions one by one flagged every item after one
that moved; fixed before the demo). The demo: the first compared page has
only its navigation (2.4.5, raised), the second gains a search; the Help
link moves from header to footer (3.2.6, raised). **186 of 186.**

**On real pages** (one run per site): 3.2.3, 3.2.4 and 3.2.6 found **no
place** on the W3C demo's before or after pages, the WAI tutorials, the APG
examples or europa.eu: these sites keep their navigation, names and help in
place. 2.4.5 was asked on the W3C demo's 8 pages: its site, CityLights,
offers a menu of its four pages and nothing else (the "Search" and "WAI Site
Map" links belong to the W3C wrapper, another site). Whether one menu to
every page of a four-page set is enough is a judgement WCAG's Understanding
does not settle; left unlabelled. The finder now also counts a menu made of
a plain list of links. Group 2 has no real place labelled yet: it needs a
site whose pages differ (a redesign in progress, sections built by
different teams), which the allowed hosts do not have.

## Phase 2, group 3: new measurements; 1.4.13 content on hover or focus (2026-11-29)

The user chose group 3 next. First, **1.4.13** (`raise: ["1.4.13"]`, or
`"measure"`), with a new walk, `hover-walk.js`: for each element that may
show content on hover or focus (described by a hidden element, marked as a
tooltip trigger, a hidden tooltip next to it or inside it; controls first,
so content is reported under its control, and each piece of content once),
it hovers it (or focuses it), records what appeared, whether it covers
other content, then whether Escape hides it, whether the pointer can move
onto it, and whether it stays 1.5 seconds; then puts the pointer and focus
back, checked by the view fingerprint (`summary.raised.hoverWalk`). Content
that passes all three is not asked about.

Built with the demo's hover page, which found three bugs in the walk before
any answer: a tooltip inside its button was ignored (content inside the
trigger was left out); "still shown" read what was drawn at the content's
place (the paragraph under a hidden tooltip counted); a tooltip's own
container counted as content it covers. And one in the page: the "good"
tooltip had a few pixels of gap under its button, so the pointer lost it on
the way: a real 1.4.13 failure, measured rightly; the page was fixed. A
mouse-only-handlers question the page raised was ambiguous from its
evidence (the keyboard equivalent was on the button, in script); the page
now gives the wrapper `focusin`/`focusout`, and the question is not asked.

**The demo:** a tooltip inside its button, hidden by a gap and not by
Escape, covering text (raise); a note that Escape does not hide but that
covers nothing (not: excepted); a tooltip that passes all three (not
asked). **190 of 190.**

**1.4.13 on real pages** (`examples/specs/ai-raise-hover.spec.json`). The
first run found no candidate anywhere: the walk only knew tooltips already
hidden in the page. It now also tries icon-only controls and controls inside
a tooltip component (their tooltips are made by script on hover), and reads
open shadow roots. Able Player's player needs jQuery from code.jquery.com,
which the environment blocked, so it never ran (here and in "The new
hosts", whose media labels used only the markup, so they stand); the user's
environment now allows that host. Then: **Able Player's controls showed 19
tooltips and europa.eu's 6; all 25 passed the three measurements**, so
nothing was raised. Shoelace's tooltips were not seen: their text is
slotted into nested shadow roots, which the walk's "what appeared" does not
read (a known gap). 1.4.13 has no real failing case yet.

**3.2.1 on focus and 3.2.2 on input** (`raise: ["3.2.1", "3.2.2"]`, in
`"measure"`), with a second walk, `context-walk.js`: on focus, it Tabs
from the top and at each stop sees whether a window opened (`window.open`
is caught, nothing opens), a navigation started (stopped at the request),
focus moved elsewhere (the first element focused after Tab, compared with
where focus ends), a dialog appeared or the title changed; on input, it
changes each select, checkbox and radio button (its value, then `input` and
`change`), sees the same, and puts the value back. Requests that could
change data are stopped. Its in-page functions hold their own helpers (no
code built from text: a page's content security policy may forbid it).

Built with the demo's context page, which found two bugs in the walk: the
stop was the last element focused, so a field that sends focus to the next
one looked like that next one (now the first element focused after Tab);
and a field named by `<label for>` had no name, so the AI's quote of its
label could not be found in the place's text (now its label is read). The
demo: a link that opens a chat window on focus and a field that moves focus
away (raise), a language menu that loads a page on change with no warning
(raise), a country menu that does the same and says so before (not), a
field that shows a hint on focus (not picked: no change of context).
**197 of 197.**

**Group 3 on real pages** (`examples/specs/ai-raise-measure.spec.json`,
the 171 pages plus Able Player and europa.eu; [raise-measure/](raise-measure/)).
12 places at first. Five 1.4.13 places were not content on hover: a "Back
to top" link the WAI and APG pages show after scrolling (the walk scrolled
to each control as it hovered), a rotating carousel's slide, and text
hidden for screen readers (1 by 1 pixel). Fixed: the walk scrolls to the
control first, notes what shows twice with a pause between (what changes by
itself is absorbed), and leaves out what is smaller than 4 pixels; checked
on those pages (none left) and on the demo (unchanged). The W3C demo's
"before" menu ("QUICKMENU ---->", no label) was raised with a quote of its
option, which the place's text did not hold (an unlabelled select had no
name); its chosen option now names it. What is left, each labelled fail
before the answers: GOV.UK's "?" tooltip (not dismissable, not hoverable;
it covers nothing, which excuses only the first), GOV.UK's language menu
that changes page with no warning, and the W3C "before" demo's quick menu
(the same on its four pages, counted once). **3 raised, all 3 real.** No
3.2.1 place on these sites.

**2.2.2 moving content a script drives** (`raise: ["2.2.2"]`, in
`"measure"`), with a watch (`watch.js`): the page is looked at three times
over six seconds, nothing touched; what changed by itself (its own text, a
picture, a position) is grouped by its carousel or region; CSS animations
are left to the engine's `moving-content-pausable`; the pause, stop and
hide controls in its region, or in the section or carousel around it, go
with it. The demo: a promotions banner rotating with no control (raise),
news rotating with a "Pause news" button (not). **201 of 201.** On real
pages (`ai-raise-moving.spec.json`: the APG and WAI carousels, europa.eu,
GOV.UK's marquee, animated GIF and blink pages): one place, the WAI
tutorial's carousel, labelled pass (its "Stop Animation" button sits beside
the slides: the walk first missed it, looking only inside the slides' list;
fixed); answered pass. GOV.UK's marquee, GIF and blink move without a
script the watch sees (the browser draws them), and the APG carousels did
not rotate during the watch (their rotation pauses while focus is in them).

**Group 3 done (2026-11-29):** 1.4.13, 3.2.1, 3.2.2, 2.2.2, each with a
measurement that acts on the page or watches it; on real pages 3 raised
(all real) and 1 rightly not.

## Phase 2, group 4: seeing the page; 1.4.1 use of colour (2026-11-29)

**1.4.1 use of colour** (`raise: ["1.4.1"]`, `"seeing"`, asked with a
picture): the finder picks items in one list or block whose text colour
differs from the container's (a difference above 90) and from each other,
the same weight, style, decoration and size, outside links, buttons,
navigation, header and footer, with the page's sentences of three or more
words that name colours as a legend. The demo (`ai/colour.html`): tools
marked sold out only in red, with a legend (raise), pots whose red item
also says "(sold out)" (not). Labelled first, answered blind with the
pictures: **205 of 205** (with the page's own title and header questions).

**1.4.5 images of text** (`raise: ["1.4.5"]`, `"seeing"`, asked only with
a picture; a fail counts when the picture was sent, its quote being the
words the picture shows). The demo (`ai/images.html`, with images made for
it): a banner with an offer drawn in it (raise), a link whose label is
drawn in its background image, its text pushed off the screen (raise), a
drawing of a garden with no text (not). Labelled first, answered blind:
**213 of 213** (with the page's alt, title, header and hidden-focus
questions).

**1.4.10 reflow, its visual side** (`raise: ["1.4.10"]`, `"seeing"`), with
a narrow walk (`narrow.js`: the page drawn 320 pixels wide, compared with
the page at its width, then put back). The demo (`ai/reflow.html`): delivery
costs hidden below 600 pixels with no way to them (raise), a price drawn
over a description at 320 (raise, asked with its picture at 320), an offer
hidden but said again by a copy for small screens (not). The first blind
answer to the overlap quoted both texts joined, which no text holds: the
question now asks for one of them. **218 of 218** (with the page's title
and header questions).

**1.4.1 on real pages** (`ai-raise-colour.spec.json`, the 210 pages of the
earlier raise runs; `raise-colour/`): one place, GOV.UK's mushroom list
(green safe, red deadly, a legend and nothing else), labelled fail before
answering; answered fail, quoting "Amanita": **1 raised, real**. The finder
is narrow: colour shown by a border or a background (GOV.UK's "errors
identified by colour only") is not picked.

**1.4.5 on real pages** (`ai-raise-images.spec.json`, the same 210 pages;
`raise-images/`, labels made from the pictures before answering): 66
places; 61 labelled (22 fail: the W3C "before" demo's navigation, phone
numbers and headings drawn as images, GOV.UK's sale banner; 39 pass:
logos, photographs, icons, charts, a CAPTCHA), 5 left as judgement (a
tutorial's stylised slogan, an organisation chart, three pictures of
heading outlines). Answered blind with the pictures: **61 of 61 agree**
(22 raised, all real). The finder then stopped asking about JPEG
photographs picked only for their alt or for being a link's content: on
the same places, 66 become 48, the 18 left out all labelled pass.

**1.4.10 on real pages** (`ai-raise-reflow.spec.json`, the same 210
pages). The first run gave 82 places, all overlaps, all false: a link
wrapping onto two lines has one box around both lines that covers its
neighbours, and text clipped by its container has a box though it is not
drawn (GOV.UK's checkbox labels, WAI's toolbar). The walk now compares
line boxes (`getClientRects`) and checks that what is drawn at the overlap
is one of the two. The second run: **no place** on the 210 pages (these
sites hide content at small widths only behind a menu button, or not at
all), so the walk's recall on real pages is unmeasured; the demo's three
places (one hidden, one overlap, one hidden but repeated) are found. On
three pages (the WAI carousel, two WAI tutorials) the pass's check said the
page was left changed; the carousel rotates by itself, the other two did
not repeat when run alone, before or after the walk was made to wait after
scrolling back. **Group 4 done (2026-11-29).**

## Phase 2, the AAA reading criteria: 3.1.4 abbreviations (2026-11-29)

**3.1.4 abbreviations** (`raise: ["3.1.4"]`, `"aaa-reading"`): the finder
picks abbreviations in capitals the page expands nowhere (no titled
`<abbr>`, no expansion in brackets, no words whose initials spell it). The
demo (`ai/abbreviations.html`): "PDQ" for a card machine, never expanded
(raise); DPD, the courier's name (not); SPRING, a discount code (not); VAT
in a titled `<abbr>` and RHS after its words are not picked. Labelled first,
answered blind: **223 of 223**.

**3.1.3 unusual words** (`raise: ["3.1.3"]`): a list of idioms and
figurative jargon, figurative senses only for words that are also plain
("key priorities", not "your key"), with no definition beside them. The
demo (`ai/unusual.html`): "touch base" unexplained (raise), "low-hanging
fruit" meant literally (not), "Under the Weather" as a range's name (not).
Labelled first, answered blind: **228 of 228**. On five real pages tried
by hand (WAI, GOV.UK, UW, the W3C demo, europa.eu) the finder picked
nothing.

**2.4.10 section headings** (`raise: ["2.4.10"]`): long runs of text with
no heading. The demo (`ai/sections.html`): help on delivery, returns and
keeping seeds under one heading (raise), a shop's story told in order
(not). **232 of 232.** The thresholds were raised after trying real pages
by hand (GOV.UK's lists of short items, the W3C demo's banner were picked
at first); on seven real pages it then picked nothing.

**3.1.5 reading level** (`raise: ["3.1.5"]`): one place per page, the main
text, when its Flesch-Kincaid grade is 12 or more. The demo: conditions in
dense legal language (`ai/level-hard.html`, raise) and the same with an
"In short" summary first (`ai/level-summary.html`, not). **238 of 238.**
The blind answer quoted a long sentence the evidence had shortened, ending
in "…": the quote check now ignores a trailing ellipsis (for every raised
question). Tried by hand, WAI's technical tutorials measure 12 to 14 and
would be asked about: a judgement the AI has to make.

**3.1.6 pronunciation** (`raise: ["3.1.6"]`): heteronyms from a list; the
commonest (number, does, lead, row, minute...) were taken out after a hand
trial on real pages picked "number" and "does" in sentences where they are
plain. The demo (`ai/pronunciation.html`): "Our sewer is out of action"
(a drain, or the person who sews? raise), "Sow the carrot seeds" (not).
**242 of 242.**

**3.1.4 on real pages** (`ai-raise-abbreviations.spec.json`, the 210
pages at AAA; `raise-abbreviations/`). The first run picked 111 places,
with words set in capitals (CONTACT, NOTE), codes ("JH 21 90 0A"), date
formats (MM/YYYY), technique numbers (ARIA19) and the second half of
compound names (WAI-ACT): left out. The second: 80 places, labelled by the
letter of 3.1.4 before answering (an abbreviation the page expands nowhere
fails, however familiar: WCAG, ARIA, HTML, PDF on WAI's tutorials, GDS on
GOV.UK's test page; element names, a key's label, words in capitals and
"HM" as part of a department's name pass). Answered blind: **79 of 80
agree; 62 raised, all real**; "HM" left unresolved (confidence 0.55). The
answers first disagreed on the W3C demo's 8 "WAI" places: the pages give
WAI-AGE a titled `<acronym>` starting "Web Accessibility Initiative", so
the AI was right and the labels were corrected; the finder now counts the
parts of a titled abbreviation as expanded, and no longer picks them.

**3.1.3, 2.4.10, 3.1.5, 3.1.6 on real pages** (`ai-raise-aaa-reading.spec.json`,
the 210 pages at AAA; `raise-aaa-reading/`). The first run measured list
items and breadcrumbs without full stops as one long sentence, and counted
code blocks as running text: fixed. The second: 18 places (14 reading
level, 2 section headings, 1 unusual words, no pronunciation). 9 labelled
before answering, all agree: the W3C demo's footer boilerplate (graded high
for its project names) pass, its joke terms and conditions fail (raised),
APG's one-topic "slide rotation" section pass, "on the same page" meant
literally pass. 9 left as judgement: WAI's and APG's technical tutorials
(grade 12 to 14; answered unsure, so not raised: some have an Overview box,
and the AI notes the hardest "sentences" still join example captions),
GOV.UK's dense paragraph on heading levels (raised, confidence 0.6), UW's
page whose text is half Spanish under an English `lang` (pass).
**The AAA reading group is done (2026-11-29).**

## Polish (2026-11-29, the user's choice)

**1.4.1 by border or background.** The finder also picks list items told
apart by background, and form fields told apart by border or background
(tables left out: header rows and stripes). By hand: GOV.UK's "errors
identified by colour only" and "errors identified with a poor colour
contrast" are now picked (both fail), the W3C demo's tables no longer. The
demo gains `ai/colour-form.html`: errors shown only by a red border (raise),
an error with a message beside it (not); its fields hold values, so their
pictures are not sent (the masking rule) and they are answered from the
markup. **246 of 246.**

**1.4.13 tooltip components.** The hover walk now tries the children of
any custom element named for a tooltip, popover or hint (Shoelace's
`<sl-button>` slotted in `<sl-tooltip>`), and tries signs of a tooltip
before icon-only controls. A browser test with such a component (the
trigger slotted, the popup in its shadow root) passes. On Shoelace's own
documentation page the examples are still not measured: an element of the
documentation (a link) lies over them where the pointer goes, and focusing
the button does not open them either; calling the component's `show()`
does. The demo's prompts are unchanged (246 of 246).

**3.1.5 captions.** The reading level now leaves out figures, details and
example boxes, and ends a sentence at a block that closes with a colon (an
example's lead-in). By hand, four of the five WAI and APG tutorials the AI
answered "unsure" on (functional images, form labels, form instructions,
the APG carousel) measure below grade 12 and are no longer asked about;
WAI's media page still is (13.6). The demo pages measure the same.

## Phase 2, the rest of group 3: form errors (2026-11-29, the user's choice)

**3.3.1 error identification, 3.3.3 error suggestion** (`raise: ["3.3.1",
"3.3.3"]`, with `forms: true` on a test host), with a submit walk
(`submit-walk.js`): fields left empty or in a wrong format, submit pressed,
every request stopped, what the page shows recorded, the values put back.
The demo (`ai/form-errors.html`, four forms that check themselves and never
send): red borders and "Something went wrong." (fails both), a message tied
to the field with an example (passes both), "the phone number is not valid"
(passes 3.3.1, fails 3.3.3), the browser's own validation (passes both).
Labelled first, answered blind with the pictures: **256 of 256**. The
messages the demo's script shows stay after the walk, and the pass says the
page was left changed, as designed.

**1.4.4 resize text, 1.4.12 text spacing** (`raise: ["1.4.4", "1.4.12"]`):
the narrow walk with `zoom: 2` (the page at half the window's width, as
200% zoom draws it) and with the spacing as a style. The demo
(`ai/text-resize.html`): collection details hidden at 200% (raise), a
price drawn over a description at 200% (raise), an offer hidden but
repeated (not), a tag in a fixed-height box spilling over the next
paragraph with the spacing (raise; the engine's own text-spacing check
asks about the tag too, and both answers agree). The first demo for 1.4.12
found nothing: the spacing's paragraph margin moved the next paragraph
clear, and a tag already two lines wide overlapped before; the page uses a
fixed-height box, the usual failure. **263 of 263.**

**3.3.1 and 3.3.3 on real pages** (`ai-raise-forms.spec.json`, the 210
pages, with `A11Y_AI_FORM_HOSTS=alphagov.github.io,www.w3.org,projects.accesscomputing.uw.edu`
as the user allowed for this evaluation; `raise-forms/`). The walk ran on
171 pages (39 on other hosts skipped) and tried 8 forms: 4 showed
something, 4 nothing (their errors would come from a server, or they are
static mock-ups, as GOV.UK's error pages are). Labelled before answering,
8 questions: WAI's validation tutorial (the browser's own messages: pass
both), UW's "before" form ("Your form has errors", no field named: fails
both, raised), UW's "after" form ("ERROR: Name is required." in an alert,
focus on the field: pass both; it checks one field at a time). **8 of 8
agree; 2 raised, both real.** Two pages were left changed by the walk
(messages the page's script showed stay).

**1.4.4 and 1.4.12 on real pages** (`ai-raise-text-size.spec.json`, the 210
pages): both walks ran on every page with no error, and found **no place**
(nothing lost at 200%, no text over text, with or without the spacing; the
engine's own checks already report text cut off by its box). Their recall
on real pages is unmeasured; the demo's four places are found. The only
page reported left changed is WAI's rotating carousel, which changes by
itself. **Group 3 is done (2026-11-29).**

