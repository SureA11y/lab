# Start here: AI support for "can't tell" results

Branch: `design-ai-cant-tell` (on origin). No pull request: the work is
experimental until it is decided to merge it.

Read, in this order:
1. This page: the state and what is next.
2. `ai-cant-tell-roadmap.md`: the plan agreed with the user: first every
   "can't tell" the engine's rules produce (132 checks, listed with what
   would settle each in `ai-cant-tell-inventory.md`), then success criteria no
   rule can automate; and the decisions left for later.
3. `../ai-answers.md`: the user guide (how to use it, every option of the
   scan step's AI answers field, the server's settings, the demo).
4. `ai-cant-tell-eval/README.md`: how the AI is evaluated, the demo's and the
   real sites' results (W3C, UW, GOV.UK, WAI tutorials), and how to repeat
   them.
5. `ai-cant-tell-design.md`: the design, section by section (the newest are
   near the end, before "Status when work stopped"), as needed.
6. `ai-cant-tell-data-and-agents.md`: before turning the AI pass on for a
   customer's site (what leaves the lab, agents, how to set it up well).
7. `ai-cant-tell-spike.md`: the earliest results.

## State (2026-11-29)

Everything is committed and pushed (last code change: `467009c`, group 2's
3.2.3 and 3.2.4). **Phase 2's first group is done** (3.1.2, 1.3.3, 3.3.2,
1.3.1; eval README, "the first group done", with a table of all four).
**The user chose group 2 next** (pages compared within a run): **done**,
3.2.3, 3.2.4, 2.4.5, 3.2.6 (demo 5 of 5; demo **186 of 186**); on real
pages (`ai-raise-pages-*.spec.json`, one run per site) the comparisons found
no place (the sites are consistent), and 2.4.5's 8 places on the W3C demo
are a judgement left unlabelled (eval README, "Group 2 done"). gov.wales
turned out to serve automated browsers an error page: out of the specs.
**The user chose group 3 next** (new measurements): **1.4.13 content on
hover or focus is built**, with a hover walk (`hover-walk.js`; demo 2 of 2;
demo **190 of 190**); on real pages 25 tooltips (Able Player, europa.eu)
all passed the walk's measurements, none raised; Shoelace's slotted
shadow-DOM tooltips are not seen (a known gap). **3.2.1 and 3.2.2 are
built** with a context walk (`context-walk.js`; demo 4 of 4; demo **197 of
197**). Group 3 on real pages (eval README, "Group 3 on real pages";
`raise-measure/`): the hover walk's false places fixed (a scroll-shown
"back to top", a rotating slide, hidden text), then 3 raised, all real
(GOV.UK's tooltip, its language menu, the W3C demo's quick menu). **2.2.2
is built** with a watch (`watch.js`; demo 2 of 2; demo **201 of 201**; one
real place, the WAI carousel, rightly not raised). **Group 3 is done.**
**The user chose group 4, seeing the page** (1.4.1 use of colour, 1.4.5
images of text beyond the rule, reflow's visual side). **1.4.1 is built**
(`useOfColourInPage` in `raise.js`, `"seeing"`, asked with a picture; demo
2 of 2, `ai/colour.html`; demo **205 of 205**). **1.4.5 is built**
(`imagesOfTextInPage`, asked only with a picture: `needsPicture`, and a
fail counts only when the picture was sent: `quoteFromPicture`; demo 3 of
3, `ai/images.html`; demo **213 of 213**). **1.4.10's visual side is
built** with a narrow walk (`narrow.js`, `acts: 'narrow'`; a place may carry
its own picture, taken at 320, which replaces the element's; demo 3 of 3,
`ai/reflow.html`; demo **218 of 218**). 1.4.1 on real pages (`ai-raise-colour.spec.json`)
**done** (1 place, raised and real; colour by border or background is a
gap); 1.4.5 on real pages **done** (61 of 61 labelled agree, 22 raised,
all real; JPEG photos picked for their alt alone no longer asked); then
1.4.10 on real pages **done** (`ai-raise-reflow.spec.json`: 82 false
overlaps fixed by comparing line boxes and what is drawn; then no place on
the 210 pages; recall on real pages unmeasured). **Group 4 is done.**
**The user chose the AAA reading criteria next** (roadmap, "Group 4
done": 3.1.4, 3.1.3, 2.4.9, 2.4.10, 3.1.5, 3.1.6, each a finder and a
demo page, then the 210 real pages, labelled before answers). **3.1.4 is
built** (`abbreviationsInPage`, `GROUP_AAA_READING`, `"aaa-reading"`; demo
3 of 3, `ai/abbreviations.html`; demo **223 of 223**). Next: 3.1.4 on the
real pages (`ai-raise-abbreviations.spec.json`, profile `wcag22-aaa`).
**3.1.3 is built** (`unusualWordsInPage`: a list of idioms and figurative
jargon; demo 3 of 3, `ai/unusual.html`; demo **228 of 228**); its real-page
spec: see below. **2.4.10 is built**
(`sectionHeadingsInPage`; demo 2 of 2, `ai/sections.html`; demo **232 of
232**). **3.1.5 is built**
(`readingLevelInPage`, Flesch-Kincaid grade 12 or more; demo 2 of 2,
`ai/level-hard.html`, `ai/level-summary.html`; demo **238 of 238**). **3.1.6 is built** (`pronunciationInPage`,
heteronyms from a list; demo 2 of 2, `ai/pronunciation.html`; demo **242 of
242**). 2.4.9 is not built as a raise: the engine's own questions ask it at AAA (generic link text, same-named links). The real-page runs: 3.1.4 **done** (`ai-raise-abbreviations.spec.json`: 79 of 80 agree, 62 raised, all real; eval README); the other four **done** (`ai-raise-aaa-reading.spec.json`: 18 places, 9 labelled, all agree; 9 judgement). **The AAA reading group is done.** **The user chose polish next (2026-11-29):** colour by border or background (1.4.1) **done** (form fields and list backgrounds; demo **246 of 246**); Shoelace's slotted tooltips (1.4.13) **done** for the mechanism (children of tooltip components; a browser test), though Shoelace's docs page lays a link over its examples; reading level's captions (3.1.5) **done** (figures and examples left out; four of five tutorials below grade 12 now); the review section and the docs tidied **done** (raised cards show the criterion's name and "What the lab found"; the user guide's overview of every group). **Polish is done.** **The user chose the rest of group 3 next (2026-11-29).** **3.3.1 and 3.3.3 are built** with a submit walk (`submit-walk.js`, `acts: 'submit'`, only with the step's `forms` on a host in `A11Y_AI_FORM_HOSTS`; one walk serves both criteria; demo 8 of 8, `ai/form-errors.html`; demo **256 of 256**). **The user allowed (2026-11-29) the submit walk on three test sites for the evaluation runs only:** `A11Y_AI_FORM_HOSTS=alphagov.github.io,www.w3.org,projects.accesscomputing.uw.edu` (`ai-raise-forms.spec.json`; nothing in any server configuration). That run **done** (8 of 8 agree; 2 raised, both real: UW's "before" form). **1.4.4 and 1.4.12 are built** (the narrow walk with `zoom: 2` and with `SPACING_CSS`; `acts: 'zoom'`, `'spacing'`; demo 4 of 4, `ai/text-resize.html`; demo **263 of 263**); on real pages (`ai-raise-text-size.spec.json`) no place on 210 pages. **Group 3 is done** (all its criteria). **The phase 2 summary for review is written:** [ai-cant-tell-phase2-summary.md](ai-cant-tell-phase2-summary.md) (what is built, how measured, results, trust, gaps, what a reviewer decides). Next: the user's choice (its last section lists the open decisions).
code.jquery.com was added to the environment for Able Player. **The user allowed five more hosts on 2026-11-29**
(dequeuniversity.com, ableplayer.github.io, www.gov.wales,
european-union.europa.eu, shoelace.style; eval README, "The new hosts"):
21 of 22 labelled media and raised questions agree there; the Mars demo
cannot be scanned (it replaces a built-in the engine relies on); Shoelace
gives no name-check result. **The user asked (2026-11-29) to go on
iteration after iteration without waiting**, updating this page each time. **Phase 2 has started:** 3.1.2 is built and
measured on 171 real pages (4 raised, all real), and the review's new
section has a browser test. **1.3.3 is built** (demo 6 of 6; real pages: 11
places, 10 agree, 1 raised that the label calls not real, a judgement: UW's
CAPTCHA instruction). **3.3.2 is built** (demo 4 of 4; real pages: 14
fields, 4 raised, all real, 9 rightly not, 1 open). **1.3.1 is built**
(demo 4 of 4; demo 177 of 177; real pages: 9 places, 8 of them radio
groups read as grids, fixed; the one left, GOV.UK's text list, raised and
real).
**Phase 1 of the
roadmap is complete except for the engine's part:** the AI answers **76 of
the 132 checks** that can end in "can't tell". What is left is 23 `tree`
checks, which belong in the engine (decision 4; parked: none came up on real
pages, see below), and 32 `code` checks, which a
person confirms (decision 3: nothing to build). Demo **263 of 263** (blind); **phase 2 started** (3.1.2, see below);
prompt version `registry-21`. The full suite (`node --test`, 4532 pass) and
the browser tests (`ai-answer.browserspec.js` 35, `app-boot` 18) pass.

**Parked by the user (2026-11-28): the engine's tree lane (decision 4).**
The engine's repository is `SureA11y/core` (attach it with `add_repo` when
needed). Counted first: on the 224 real pages scanned (437 scans), the 23
name checks never ended in "can't tell": no `name_closedContent`,
`name_contentTooDeep`, `name_internals`, `default_name` or
`LANDMARK_ROLE_NAME_MISSING` in any payload; the lab installs the engine's
internals hook early on every scan, which settles `name_internals` already.
The rest needs web components (closed shadow roots, deep nesting), which the
evaluation sites do not use. Pick it up when a component-heavy site comes
up. The agreed shape: an engine function `settleNamesFromBrowser(result,
lookup)` run by the binding after the scan (a page script cannot read the
accessibility tree), a lookup supplied by the binding (a Puppeteer one from
Chrome's computed name and role), pass for a name, fail for an empty name on
an element the browser exposes, "can't tell" kept otherwise, the source
recorded (`engine.environment.browserNames`), and a table of what it
decides like the hooks' `HOOK_REASON_CODES`; the lab calls it after each
scan, before the AI pass.

**Waiting on the user** (ask at the start): hosts with real form errors (`aria-invalid` without a
shown, tied message), audio or video, carousels and live regions (the
allowed hosts have none left). Everything else below can go on without.

What 2026-11-27 and 2026-11-28 added, in order (each in the eval README with how to repeat
it):

1. **The user decided the roadmap's eight open questions** (every
   recommended option; the roadmap's "Decisions").
2. **Exact contrast** (`registry-17`): the background under each glyph read
   with the text hidden for a moment; the measure lane's 144 real cases,
   144 of 144.
3. **Labels by WCAG's reading** (decision 7): 15 GOV.UK labels re-read.
4. **Trust per check** (decision 8): `ai:agreement`'s Trusted column and
   `ai-cant-tell-eval/trust.md` (`trust-table.js`): 6 of 37 checks trusted
   (30 labelled real cases, 95% when answered, no wrong pass).
5. **Pictures (decision 5, `registry-18`).** `ai: { pictures: true }` per
   step, off by default; the server's `A11Y_AI_PICTURES` (`on`, or hosts)
   must allow it; only questions marked `picture: true` in the registry send
   one; never a picture showing a value typed in a field
   (`evidence.pictureNotSent`); the built-in call sends it as an image block
   after the cached evidence (`contentFor` in `provider.js`), an endpoint in
   the question (`picture: true`). `image-of-text` answered.
   `answer-offline.js prompts` writes the pictures beside the questions.
   Measured: the demo's two picture-only buttons are settled only with
   pictures; on the W3C pages 40 of 41 with and without (the news photo
   leans fail with its picture, pass without, open both times).
6. **Forms (decision 6, `registry-19`).** `invalid-field-error-message`
   (with the field's texts, `field`) and `live-region-announcements` are
   answered by reading: the state they ask about is one the workflow's own
   steps (a submission with errors) or the engine's live-region hook give.
   `password-paste-enabled` with `ai: { forms: true }`, only on hosts in
   `A11Y_AI_FORM_HOSTS` (no "on": hosts must be named): a paste event tried
   (`probePaste`: cancelled, filled by the page's script, alerts dismissed),
   the form's fields put back, after the reading questions, never a
   submission. Without the paste the two script handlers stay open.
7. **Media and moving content (`registry-20`):** `video-caption`,
   `media-alternative-transcript-evidence`, `no-autoplay-audio`,
   `moving-content-pausable`, `deprecated-elements-not-used`, by reading
   with a `media` reader (`readMedia`: the media's facts and tracks, the
   links in its section with the text a same-page link leads to, the page's
   pause, stop and mute controls). Nothing is played.
8. **The new families on real pages** (eval README, "The new families on
   real pages"; `ai-answers-survey-pictures.spec.json`, folder
   `ai-cant-tell-eval/survey-pictures/`): the 77 GOV.UK audit pages not
   scanned before and 8 W3C pages (carousels, forms tutorials, image
   tutorials, media guide), with pictures. Only 5 new-family cases came up
   (3 media, a marquee, an image of text) and **no forms ones**. The 54
   new-family and picture questions, labelled first: 54 of 54 with
   pictures; without, 3 picture questions stay open (two photos, an
   icon-only search button), none wrong. Counted in `trust.md` (6 of 37
   checks trusted).
9. **The GOV.UK Design System's error examples (2026-11-28;**
   `ai-answers-govuk-design-system.spec.json`, folder
   `ai-cant-tell-eval/govuk-design-system/`; the user approved adding
   design-system.service.gov.uk to the environment). No forms question
   came up: GOV.UK ties and shows every error message, so the engine
   passes them. 73 other questions, all labelled pass: 72 agree, 1 open
   (the character count's live region, leaning pass), none wrong.
   `css-hidden-focus` now 29 and `p-as-heading` 26 real cases of the 30
   trust needs; `trust.md` 6 of 38 checks trusted.
10. **Topping up, a walk fix, a question fixed (2026-11-28;** eval README,
   "Topping up the checks short of trust"). The survey's other questions
   (`survey-rest/`, 62 cases, 42 of them fail), and the Design System's
   checkboxes and radios with `focus: true`
   (`govuk-design-system-choices/`). **The focus walk now compares the
   control's label and its ::before/::after** too (custom checkboxes draw
   their focus ring there); before, a hidden input showed only an invisible
   outline change, and the AI passed from knowing GOV.UK's pattern.
   **`heading-order`'s question now follows the gap** (`registry-21`), as
   the engine's own pass and fail say; its six cases answered again, all
   fail as labelled. One label of mine corrected (an empty corner `<th>`).
   One judgement left for a person: WAI's bold "Techniques:" paragraphs
   (`p-as-heading` 87%). **`trust.md`: 8 of 40 checks trusted**
   (`css-hidden-focus`, `landmark-unique` new).
11. **Phase 2 designed, agreed and started (2026-11-28).** The design is in
   the roadmap ("Phase 2 design"), with the user's four answers: option
   `raise: [criteria]` (or `"reading"`), a confirmed item becomes a fail of
   its criterion with its source marked, trust at 30 labelled raised items
   and 90% real per criterion, order 3.1.2, 1.3.3, 3.3.2, 1.3.1. **3.1.2
   language of parts is built**, then **1.3.3 sensory characteristics**
   (eval README, "Phase 2: 1.3.3"; demo 6 of 6; on the 171 real pages 11
   places, all labelled pass, 10 agree, the AI raised UW's CAPTCHA
   instruction, a judgement for a person; the sites hold no real 1.3.3
   failure). 3.1.2 in detail (eval README, "Phase 2 begins"): demo 6 of
   6. **On real pages** (eval README, "3.1.2 on real pages";
   `ai-raise-language.spec.json`, 171 pages, folder `raise-language/`): the
   finder was fixed in three rounds (page-level language problems left to
   3.1.1; a page with no `lang` compared with its evident language; parts
   with their own `lang` and short quoted phrases added, which GOV.UK's
   3.1.2 tests needed). Then 39 places: **4 raised, all 4 real** (GOV.UK's
   three 3.1.2 tests, UW's Spanish paragraph), the 35 others rightly not
   raised, every quote found. 4 of the 30 raised items trust needs; recall
   beyond the finder's places is not measured.

**The plan** (`ai-cant-tell-roadmap.md`): phase 1, the AI for every "can't
tell" from the rules, then phase 2, criteria no rule can automate (decisions
1 and 2: AI-raised items in a section of their own, unconfirmed, counting
towards nothing until a person confirms; the AI only flags, never passes).

**Where to pick up**, in this order. The main line is phase 2; items 2 to
4 wait on the user or run beside it.

1. **Phase 2, criterion by criterion** (no user needed):
   - **3.1.2: built and measured** (item 11). More raised items for trust
     (4 of 30) need pages with unmarked language changes: multilingual
     sites, on hosts the user must allow. Rerun
     `examples/specs/ai-raise-language.spec.json` after any change to the
     finder.
   - **The method for each criterion** (as 3.1.2 went): preview over the
     evaluation sites with `raise: [sc]`; read every place the finder picked
     (`canonical.aiRaised`: selector, text, facts) and **label them before
     reading any answer**; answer blind (`answer-offline.js prompts`; raise
     prompts ask for a `quote`); `answer-offline.js apply` (recomputes each
     place's status); score raised and real (precision, the trust rule: 30
     raised items, 90% real), raised and not real, real and not raised,
     quote not found. Expect to fix the finder on the first real run:
     3.1.2's picked plain text on pages with page-level problems, then
     nothing, then missed short phrases; each fix with a browser test case
     (`ai-answer.browserspec.js`). A run folder in `ai-cant-tell-eval/`
     (as `raise-language/`, with `places.json`); record in the eval README
     and here.
   - **The review's "Raised by the AI" section: browser test done**
     (`app-boot.browserspec.js`: a report with a raised item opens, the
     section shows it, Confirm counts it).
   - **1.3.3: built and measured** (eval README, "Phase 2: 1.3.3";
     `raise-sensory/`). The evaluation sites have no real 1.3.3 failure:
     more cases need a site with instructions like "click the green
     button" (ask the user for hosts). UW's CAPTCHA instruction ("the two
     words you see below"), raised by the AI, labelled pass for 1.3.3
     (1.1.1's problem): a judgement for a person.
   - **3.3.2: built and measured** (eval README, "Phase 2: 3.3.2";
     `raise-format/`). Its finder never sends a field's value; WAI's
     filled-in expiry field shows the cost (left open).
   - **1.3.1: built and measured** (eval README; `raise-structure/`).
   - **Group 2 (pages compared), chosen by the user: done** (all four
     built; see State). Earlier notes: 3.2.3 and 3.2.4
     built (`pageFactsInPage`, `comparePages` in `raise.js`; the run's
     pages in `shared.raisePages`); next, their real-page runs (one spec
     per site, so only pages meant to share navigation are compared), then
     **2.4.5 multiple ways** (per page: at least two ways to find pages, a
     navigation, a search, a site map, a list of links; facts read from the
     page, no comparison needed) and **3.2.6 consistent help** (help
     mechanisms, contact links, chat, help pages, in the same relative
     order across pages: a comparison like 3.2.3's, of help links within
     the page's order of blocks).
   - (Done: the first group, reported to the user.) Earlier note: **report to the user and ask before the next
     group** (the eval README's table of the four criteria). The roadmap's
     next candidates: 2.4.10 section headings and 3.1.3 to 3.1.5 (unusual
     words, abbreviations, reading level) with an AAA profile; or group 2,
     pages compared within a run (3.2.3 consistent navigation, 3.2.4
     consistent identification, 3.2.6 consistent help, 2.4.5 multiple
     ways). Without the user's answer, go on with polish (item 4) and more
     raised items for trust on the allowed hosts.
2. **Real sites for phase 1's new families, on hosts the user must allow**:
   the allowed hosts (www.w3.org, projects.accesscomputing.uw.edu,
   alphagov.github.io, design-system.service.gov.uk) have no `aria-invalid`
   field without a shown, tied message, no autoplay and no animation the
   engine sees. Ask for hosts with form errors, media, carousels, live
   regions. A sign-in form for the paste needs a test system the user
   names (`A11Y_AI_FORM_HOSTS`). **For the engine:** a carousel rotated by a
   script timer is not seen by `moving-content-pausable`.
3. **The engine's tree lane (decision 4): parked** (top of State).
4. **Polish beside it:** a person's labels (Next, item 1), a run with a real
   key (item 2), the checks short of trust (`trust.md` rows "N of 30
   cases": the per-element focus checks 12 each, `mouse-only-event-handlers`
   13, `td-has-header` 12, `svg-text-alternative-quality` 11), the
   "Techniques:" judgement for a person (`p-as-heading` 87%), and radios
   the walk never reaches (an opt-in arrow-key step, like the open walk,
   to design first). Same evaluation method as always: preview, label
   first, blind answers, score, a run folder, `QUESTION_RUNS` in
   `trust-table.js`, rerun it, record. Prefer cases that can fail.

| Step | Checks | Demo | Real cases |
| --- | --- | --- | --- |
| 1, text alternatives | 9 | all agree | about 10, all agree |
| 1, names and labels | 8 | 14 of 14 | 23 of 24 (one reading of 2.4.9) |
| 1, structure | 13 | all agree (one ambiguous case dropped) | 37 of 37 |
| 1, "is it text" | 4 | 4 of 4 | none came up |
| 3, walk lane | 12 | 16 of 16 | 10 of 10 read only (8 unsure), 23 of 24 with the walk; `css-hidden-focus` 53 of 53 answered with the label fix (16 radios open) |
| 4, measure lane | 9 | 6 of 6 | 144 of 144 with the exact contrast measurement (137 before; labelled by a reference measurement) |
| 5, pictures (`image-of-text`, and pictures for the alt questions) | 1 | 7 of 7 (2 settled only with pictures) | W3C pages: 40 of 41 with and without; survey: 50 of 50 with, 47 of 50 without (3 open) |
| 5, forms | 3 | 8 of 8 (2 settled only with the paste) | none came up |
| 5, media and moving content | 5 | 16 of 16 | 4 of 4 (survey; no autoplay or animation came up) |
| 2, accessibility tree | 23 | | in the engine (decision 4): parked, none came up on 224 real pages |

**Built.** Code in `src/server-side/ai-answer/` (`index.js` the pass,
`registry.js` the questions, `focus-walk.js`, `open-walk.js`, `evidence.js`, `provider.js`,
`outgoing.js`, `runtime-key.js`, `lessons.js`), `src/js/ai-answer-view.js`,
`src/js/ai-review.js`, `src/js/ai-key-field.js`, `src/cli/ai-agreement.js`.

- **The AI pass** of a scan step (`ai` option) answers only what the scan
  leaves as can't tell; the tool's outcome never changes.
- **Questions answered by reading:** page title, bold paragraph as heading,
  link text, field labels, and every text alternative check: alt text,
  decorative images, SVGs (with what an inline SVG draws: title, desc,
  symbol, classes; its path data left out), image map areas (with the map's
  picture and the area's place on it), image buttons, objects, embeds,
  canvas, video posters (with what they embed, `image.embedded`) and alt
  text that repeats the text beside it (a best practice). An image question
  also says what the picture shows (blank, colours), read from its pixels.
  Best-practice findings (`canonical.bestPractices`, with the scan step's
  `includeBestPractice`) are asked like the others. Names and labels:
  placeholder headings, fields sharing a label, label in name, controls named
  only by a tooltip, generic link text alone (2.4.9, AAA), same-name links
  (2.4.9) and frames, unnamed landmarks; their questions get what the
  checker itself reported for the occurrence (`reported`: the fields sharing
  a label, where same-named links go...), shown in the review as "The
  checker found". Structure: ungrouped radios and checkboxes, fields with two
  labels, tables (a title row, no headers, headers with no cells, empty
  headers), heading order, bypass blocks, page zones and region,
  focusable non-controls, presentation conflicts, shared access keys; their
  questions get the table (`table`), the page's heading outline (`outline`)
  or its landmarks (`landmarks`), read from the page. "Is it text":
  low-contrast symbols (do they carry information), orientation lock (does
  it restrict use), and the text contrast checks for the reasons reading
  can settle (a symbol, logo text, a contrast switch, a placeholder; the
  reasons that need a measurement stay "unsure"). The measure lane: contrast
  over images, gradients, blends and filters measured from the page's
  pixels (`pixels`), links told by colour (with what focus changes), text
  spacing, reflow, resized text, target size and replaced viewport tags,
  from what the engine measured.
- **The focus walk** (`ai: { focus: true }`, `focusStops` default 40, max
  200): Tab through the page in its own Tab order, then focus and scroll put
  back, checked by a fingerprint (answers dropped and a warning logged if the
  page changed). Links that give focus up at once (`onfocus="blur()"`) are
  recorded with `lostFocus`. Each stop: name, landmark, heading, what changed
  on focus, how much is covered (25 points), a picture; for 2.4.13 or 1.4.11
  an exact picture focused and unfocused, compared pixel by pixel. Then, read
  only, controls a mouse can use that Tab never reached, and a picture of the
  page with the stops numbered in the review.
  - Page-level questions: focus visible (2.4.7), focus order (2.4.3),
    keyboard (2.1.1, fail only), focus not obscured (2.4.11 and 2.4.12),
    focus appearance (2.4.13).
  - Per-element questions the scanner asks: focus visible, focus appearance
    and focus indicator contrast (1.4.11, `focus-contrast-element`) per link whose outline a style removes; keyboard per control
    (fail only); focus not obscured per fixed or sticky box.
  - **The open walk** (`open: true` with `focus`, `openControls` default 10,
    `open-walk.js`, the newest): presses each control Tab reaches that says it
    opens something (aria-expanded, aria-haspopup, aria-controls, a link to
    `#`, a role=button link; with `open: "buttons"` plain buttons too, unless
    the name says they act; never a submit or a form's control), with every
    navigation of the page and every request that could change something on
    a server stopped; records whether its
    key worked, what opened, where focus went, whether Tab gets in and stays,
    whether the close control can take focus and Escape closes; closes it
    again (a close control is told by a short name: "Close", "X", "×"), focus
    and scroll put back, checked by its own fingerprint: a page its script
    changed for good keeps the answers and logs a warning (`leftChanged`).
    Evidence for keyboard and focus order; the review lists each control
    pressed in a sentence. User guide: "Opening menus and dialogs"; design
    note: "Opening what the page opens".
- **Phase 2, raised by the AI** (2026-11-28): `raise.js` (finders, the
  criteria, statuses), the end of `answerCantTells`, `canonical.aiRaised`,
  the review's "Raised by the AI, not confirmed" (`collectRaised`,
  Confirm/Dismiss into `aiReview`), confirmed items in
  `confirmedByCriterion`; user guide "Raised by the AI".
- **Pictures, forms, media** (2026-11-27): `pictures: true` (with
  `A11Y_AI_PICTURES`), `forms: true` (with `A11Y_AI_FORM_HOSTS`), and the
  `field`, `paste` and `media` evidence; see State above and the user
  guide's "Pictures" and "Forms" sections.
- **Providers:** the built-in Claude call (key from Run settings, kept in
  memory, or `ANTHROPIC_API_KEY`; the evidence is sent compact and marked for
  prompt caching, so a page's focus questions pay for the walk once;
  `A11Y_AI_PROMPT_CACHE=off`), or `A11Y_AI_ENDPOINT` (any model or agent).
- **Server safeguards:** allowed sites, masking, preview, a log of what was
  sent (named by the question asked).
- **Review AI answers:** a card per question, your answer then the AI's,
  **By check** (per check answered and left open; per rule what the AI does
  not take), CSV and lessons exports, What was sent to the AI. Conformance
  remarks from confirmed fails. `npm run ai:agreement`.
- **Docs:** `docs/ai-answers.md` (user guide), configuration reference,
  examples README, this folder.
- **The demo:** `examples/demo-site/ai/` (`reading.html`, `labels.html`,
  `structure.html`, `text.html`, `keyboard.html`, `measure.html`,
  `forms.html`, `media.html`, `language.html` for phase 2, `focus.html`,
  `dialog.html` for the open walk),
  `examples/specs/ai-answers.spec.json` (run it with `A11Y_AI_PICTURES=localhost
  A11Y_AI_FORM_HOSTS=localhost`), the correct answers in
  `expected.json` (a raised place: `fail` = raised, `pass` = not),
  `examples/ai-demo-score.js`. 155 questions, including a Help
  link that shows focus from a script (2.4.7, 1.4.11 and 2.4.13 pass) and a
  modal dialog a keyboard user cannot close (keyboard and focus order fail,
  found by the open walk).
  Evaluated blind, a model answering the lab's exact prompts outside the lab
  (`ai-cant-tell-spike/answer-offline.js`): **155 of 155**
  (`ai-cant-tell-eval/demo/`). Clear cases by design: it shows the pipeline,
  not real-site accuracy.
- **Real sites,** built with documented accessibility problems (the WAI
  tutorials: with correct markup, to see that the AI does not fail it), scanned
  with the current code, answered blind by separate models on the lab's exact
  prompts (`answer-offline.js`), scored with `ai:agreement` **against labels
  written by the assistant, not a person** (`ai-cant-tell-eval/README.md`):

  | Site | Spec (`examples/specs/`) | Labelled | Agree | Of those answered | Wrong |
  | --- | --- | --- | --- | --- | --- |
  | W3C Before and After Demonstration, run 5 | `ai-answers-w3c-bad.spec.json` | 57 | 47 (82%) | 98% | 1 pass (news photo, Note 10; it varies run to run) |
  | UW Accessible University | `ai-answers-uw-au.spec.json` | 47 | 38 (81%) | 100% | 0 |
  | GOV.UK accessibility tool audit, 23 pages | `ai-answers-govuk-audit.spec.json` | 98 | 62 (63%) | 100% | 0 (the 2 "wrong passes" were WCAG's reading; relabelled, decision 7) |
  | GOV.UK audit, 42 more pages | `ai-answers-govuk-audit-more.spec.json` | 167 | 107 (66%) | 100% | 0 |
  | W3C WAI tutorials (correct markup, reading questions only) | `ai-answers-wai-tutorials.spec.json` | 63 | 58 (97%) | 100% | 0 |
  | GOV.UK keyboard pages, with the open walk | `ai-answers-govuk-open.spec.json` | 48 | 35 (73%) | 97% | 1 fail (focus order on the trap page, for the trap) |
  | W3C ARIA Authoring Practices examples (working widgets), `open: "buttons"` | `ai-answers-apg-open.spec.json` | 55 | 46 (84%) | 100% | 0 |

  Most of what is left open is by design: keyboard, which the AI may not
  pass, and focus questions on pages with nothing focusable. Files per site in
  `ai-cant-tell-eval/w3c-bad/` (runs 1 to 5), `uw-au/`, `govuk-audit/`,
  `govuk-audit-more/`, `wai-tutorials/`, `govuk-open/`, `apg-open/`; labels for all but the W3C demo from
  `label-rules.js` (`au`, `gov`, `wai`, `apg`) over `list-cases.mjs`.
  Fixes these runs led to: links that give focus up at once, whole walks
  (`focusStops`), blank images, a video's own controls, keyboard asked where
  Tab reaches nothing, focus order judged on its own; then the open walk.

**Not measured yet:** pictures beyond the W3C pages, forms and media on
any real site (item 1 of "Where to pick up"); the measure lane beyond contrast and links on real pages
(text spacing, reflow, resized text, target size and viewport tags came up
only in the demo, some not even there); the walk lane's checks beyond tab
order, hidden focus and mouse-only handlers on real pages (frames, scrolling
boxes, focus taken by a script, state mismatches, aria-hidden focus, nested
controls and server-side maps had no real case); the "is it text" checks on
any real case (none came up on 22 evaluation pages); the structure checks on
real pages beyond 37 cases in seven checks (`region`, 179 questions on the
same few blocks, was left out: it needs a way to sample or group them;
focus-order semantics, presentation conflicts, access keys and title-row
tables had no real case); the names and labels on enough real cases (24, in
four of the eight checks; headings, label in name, frames and tooltip-only
names had none); the text alternative checks on enough real cases: the
evaluation sites have about ten (5 SVGs, all correct; 1 image button; no image
map; 2 objects or videos; 1 redundant alt, 1 object with a placeholder), so
they need other sources, with failing cases among them; whether the report's
Best practices section shows the AI's badge on its rows, as the findings do
(built by the same function, not checked in the app); anything through the
lab's own Claude call with a real key (so prompt caching too: the first real
run should show cached tokens in the API's usage); agreement after the
evidence was reordered; the open walk on a real site with a dialog that truly
cannot be closed or traps focus (so far only the demo's). The runs before
2026-11-26 were made before the walks were judged by what the page shows: in
UW and the GOV.UK runs no walk was dropped for a changed page (every open case
has another reason), so their figures stand; W3C run 5 was not re-checked.

**Labels follow WCAG's reading** (decision 7, 2026-11-27): the GOV.UK labels
written by the audit's stricter reading were re-read (15, each note says
so). One case is still a judgement the AI read differently: UW's "Info" link
(2.4.9, AAA: "Details about all known issues are on the Info page"),
labelled pass as the page's name, failed by the model at 0.6. A person's
labels (item 1) remain the reference.

**On the user's machine:** the branch is checked out in the main folder,
`C:\Dev\surea11y\lab` (the old worktree was removed). **Do not commit** the
user's local-development edits in its working tree: `package.json`,
`extension/engines/vendor/surea11y-how-to-check.min.js`,
`extension/engines/vendor/surea11y.browser.min.js`, and the untracked `tmp/`.

To check the state:

```bash
node --test
```

```bash
node --test src/server-side/ai-answer/focus-walk.browserspec.js src/server-side/ai-answer/ai-answer.browserspec.js src/js/app-boot.browserspec.js
```

(With no Chrome of Puppeteer's own, set `PUPPETEER_EXECUTABLE_PATH` to a
Chrome or Chromium.)

## Next, in order

Items 1 to 3b need the user; the rest can be done without. Item 4 points to
"Where to pick up", the main line of work; 5 to 7 run beside it.

1. **A person's labels on the real-site runs** (W3C, UW, the three GOV.UK
   runs, the WAI tutorials, the APG examples). Every
   figure so far is against labels the assistant wrote (`labels.json` in each
   site's folder), not a person's. The repo keeps each run's prompts and
   answers, not a report to open, so: run a site's spec
   again (with a key in the lab, or as a preview answered offline with
   `answer-offline.js`, see `ai-cant-tell-eval/README.md`), open the run's
   folder in the app (its `payload.json` or `answered.json` with its
   `images/`), answer every question in Review AI answers with the AI's
   answer hidden, against the site's documentation (the W3C's annotations,
   the UW info page, the GOV.UK test names), **Download report**, then
   `npm run ai:agreement -- <the zip> --preview`. Save the person's labels as
   `labels.json` (the report's `aiReview`) and record the result.
2. **A real model inside the lab:** the user has a Claude API key and enters
   it in Run settings on their own machine. Run the demo
   (`ai-answers.spec.json`, then `ai-demo-score.js`) and the W3C spec through
   the lab's own call; check the API usage for cached tokens.
3. **The user's claude.ai project "A11y Auditor Expert Agent":** carry its
   instructions and knowledge files into the built-in call (system prompt,
   cached knowledge, structured output, the official SDK), configured on the
   server (`A11Y_AI_INSTRUCTIONS`, `A11Y_AI_KNOWLEDGE` were proposed).
   Waiting on the user to export them.
3b. **Roadmap decisions:** made by the user on 2026-11-27 (all eight, see
   the roadmap's "Decisions"); all built except decision 4 (the engine's
   repository is still to ask) and phase 2 (decisions 1 and 2).
4. **Next without the user:** see "Where to pick up" above. The recipe for
   any new question: read the check's reasons in the engine
   (`node_modules/@surea11y/core/src/checks/manual/<id>-manual.js` or
   `automatic/<id>.js`; its `@reports` say what `reported` holds, though
   many occurrences carry fewer details, the reason being in its summary);
   its question and the evidence it needs; its facts in `keyFactRows`; a
   demo case with its correct answer (a page of its own under
   `examples/demo-site/ai/` with a step in `ai-answers.spec.json`, cases in
   `expected.json`); its lane set to `answered` and the inventory
   regenerated; a row in the user guide; bump `PROMPT_VERSION`; then
   evaluate blind (`ai-cant-tell-eval/README.md`) and record it here and in
   the eval README.
5. **More cases per check.** There are 432 labelled cases over four sites (and
   48 from the open-walk re-run of the GOV.UK keyboard pages, 55 from the APG
   examples); page title, alt quality, decorative images, focus visible, focus
   order and keyboard have more than 30 each; link text (6), field labels (3)
   and bold as heading (8) still fewer, because the scanner settles most of
   them itself (`ai:agreement` marks them), and each run's wrong answers are a
   different case (run-to-run variation): 30 to 50 per check are needed to
   trust a check. The GOV.UK audit's remaining pages are mostly about things
   the AI is not asked (contrast, language, tables, typography), so link text,
   labels and headings need content-heavy public sites (with documented
   problems, or known-good like the WAI tutorials); a new site needs its host
   allowed in the cloud environment (ask the user) and labels. Running each
   set two or three times and keeping the per-case spread would show which
   questions are unstable.
6. **Open questions the evidence might still settle:** 2.4.13's and
   1.4.11's measurement is lossy on animated focus styles (it reads after a
   short wait), and covered stops measure 0 changed (right, but worth saying
   in the review); GOV.UK's "Read more" links, a button whose focus shows
   only as an outline change, UW's divider images with alt "horizontal line
   graphic", the empty-alt BBC logo (GOV.UK, answered unsure); the W3C news
   photo, which pictures move towards fail but not past the threshold.
7. **The open walk, next steps (optional):** it gave the fail on the demo's
   dialog that cannot be closed, moved no verdict on the GOV.UK lightboxes (by
   WCAG they are keyboard-usable), and failed none of the APG's working
   widgets. Open points: a real site with a dialog that cannot be closed
   (needs its host allowed); menus that open on hover and say nothing (no
   `aria-haspopup`: GOV.UK's dropdown navigation) are not pressed; arrow keys
   are not pressed (an APG menubar's submenus, a menu's items); a page left
   changed is only logged (no undo beyond Escape, the control again and a
   close control); what a control saves in the browser (local storage) is
   detected, not undone.
8. **On hold:** the browser extension (it never receives AI answers; see the
   design note's Handoff, item 4).

## Conventions

- Commit as the user: `Jorge Rumoroso <rumoroso@gmail.com>`, with
  `Signed-off-by`. No references to Claude or any AI assistant in branch
  names, commits, authors, co-author lines or attribution. Claude may be
  named where it is a tool the lab uses (the Claude API option), as may other
  AI services the user proposes; ask before adding another engine.
- No PR unless asked. No customer data in the repo (the W3C demo and the
  lab's own demo are public).
- `node --test` (not `npm test`) on Windows. Run `npm run build:action-docs`
  after changing step fields (the `ai` field's description lives in
  `src/workflow/action-definitions.js`).
- A new question: an entry in `registry.js` (`ANSWERABLE`, `PAGE_LEVEL` or
  `ELEMENT_WALK`), its facts in `keyFactRows` (and `FOCUS_CHECKS` for a walk
  question) in `ai-answer-view.js`, a row in the user guide's tables, a case
  with its correct answer in the demo (`expected.json`), and its check's lane
  set to `answered` in `ai-cant-tell-inventory.js` (then run it: the
  inventory test checks the lane against the registry).
- A check that only runs with the AAA profile (2.4.9) or as a best practice
  is only asked when the scan step turns it on (`"profile": "wcag22-aaa"`,
  `"includeBestPractice": true`); the demo's steps do. A family's demo cases
  can get a page of their own and a step (as `labels.html`).
- Evidence kinds a question can list in `evidence` (`registry.js`), read by
  `evidence.js`: `element`, `context`, `pageTitle`, `image` (with
  `image.svg`, `image.area`, `image.embedded`), `reported` (what the checker
  reported, `occurrence.details`, bounded), `table`, `outline`, `landmarks`;
  the walk questions use `focusWalk`; a reading question can add
  `walkStop` (the element's own stop, only when the step has `focus: true`;
  without it the question is asked as before), `field` (a form field's
  label, description, error message, shown and heard, its row's text; never
  the value), `paste` (a paste tried, only with `forms` on an allowed host;
  such a question is asked after the reading ones), `media` (an audio or
  video's facts and tracks, its section's links and where same-page ones
  lead, the page's pause, stop and mute controls), or `pixels` (measured exactly, the text hidden for a moment with the page checked
  before and after, or by colour as fallback: the contrast of
  its text against what is drawn behind it, from a picture). Adding a kind to an existing question
  changes its prompt, so its blind answers must be redone; a new question
  takes what it needs. A question marked `picture: true` also sends the
  element's picture when the step has `pictures` and the server allows it;
  answering agents then open the file the question's `picture` names.
- Read the test results before committing: a chained `node --test && git
  commit` that ignores the result once pushed a syntax error (fixed at once).
- A demo case must be unambiguous under its own question's pass and fail
  wording: the first `table-th-has-data-cells` case (a header over a missing
  cell) was what the question calls "an empty column", and was dropped.
- On real pages, a check that fires on every block (`region`) can outnumber
  the rest: leave it out of the labelled set or sample it, and say so.
- Demo pages: no comment or text near a case that tells its answer. The
  evidence includes the page source around an element, so the model would
  read it; explanations go in `expected.json`, or in a comment above
  `<body>` or in `<head>`, which the evidence never includes.
- The demo workflow's call budget (`budget.calls`, per run) must cover every
  question: when cases are added, a page left open with `budget-calls` means
  the budget, not the AI (it is 240 now, for 155 questions).
- Re-scoring after a change: a prompt that comes out identical can keep its
  earlier blind answer (match the runs' `questions.jsonl` by prompt text);
  only new or changed prompts need answering again.
- New browser tests for the AI pass go in an existing spec that `test:dom`
  already lists (`ai-answer.browserspec.js`, `focus-walk.browserspec.js`), so `package.json`, which the
  user edits locally, is not touched. Unit tests (`*.test.js`) are found by
  `node --test` on their own.
- `npm run ai:agreement` writes `ai-agreement/` into the current folder: run
  `node src/cli/ai-agreement.js` from a scratch folder, not the repo root.
  `answer-offline.js apply` gives an answer also to the identical elements
  the lab asked once (`reused`).
- The background servers of a cloud session (demo site on 8780, lab on 3000)
  may be stopped between turns: start them in the same command that uses them.
- In a cloud session, the user's "lab" environment allows www.w3.org,
  projects.accesscomputing.uw.edu, alphagov.github.io,
  design-system.service.gov.uk, dequeuniversity.com, ableplayer.github.io,
  www.gov.wales, european-union.europa.eu, shoelace.style and
  code.jquery.com (Able Player's jQuery) (the
  evaluation sites) and api.anthropic.com; other sites are blocked.
  gov.wales refuses automated browsers (a 403 error page from its content network): it cannot be evaluated, and is out of the specs. A new host is proposed with
  the environment tools (the user approves it) after a request to it was
  blocked; the user must also say to go ahead before fetching from it.

Not in the repo: the Avaloq sample report and evaluation files (a customer's
site; the author's copies are in the temp folder `spike/avaloq/` and the config
is `avaloq.com.a11y-config.json` in the author's own files), and any model key.

A prompt to paste into a new chat:

> Continue the AI support for "can't tell" results on branch
> design-ai-cant-tell (check it out from origin). Read
> docs/design/ai-cant-tell-START-HERE.md and follow it.
