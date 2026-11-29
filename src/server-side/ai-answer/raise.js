'use strict';

// Phase 2 of the AI support (docs/design/ai-cant-tell-roadmap.md, "Phase 2
// design"): success criteria no rule settles. A finder in the lab picks the
// places a criterion could be failed (read only, bounded); the AI is asked one
// question about each, through the same step as the "can't tell" questions;
// a place it flags is a *raised* item, shown apart and unconfirmed until a
// person confirms it (then a finding of its criterion, its source marked).
// The AI only flags: an answer of "no problem" raises nothing and passes no
// criterion.
//
// A step asks with `ai: { raise: ["3.1.2"] }` (or "reading" for the first
// group, the criteria built so far). Every place asked about is kept in
// `canonical.aiRaised` with its status: `raised` (shown), `not-raised`,
// `unresolved`, or `quote-not-found` (the AI flagged words the element does
// not hold: dropped, counted).

/** The first group, in the order the user chose (2026-11-28): built so far. */
const GROUP_READING = ['3.1.2', '1.3.3', '3.3.2', '1.3.1'];
/** Group 4: criteria judged by seeing the page (pictures where allowed). */
const GROUP_SEEING = ['1.4.1', '1.4.5', '1.4.10'];
/** The AAA reading criteria, built as group 1 (a finder, then the AI). */
const GROUP_AAA_READING = ['3.1.4', '3.1.3', '2.4.10', '3.1.5', '3.1.6'];
/** Group 3: criteria judged from a measurement that acts on the page. */
const GROUP_MEASURE = ['1.4.13', '3.2.1', '3.2.2', '2.2.2', '3.3.1', '3.3.3', '1.4.4', '1.4.12'];
/** Group 2: criteria judged by comparing a run's pages. */
const GROUP_PAGES = ['3.2.3', '3.2.4', '2.4.5', '3.2.6'];
/** The most earlier pages a run keeps facts of, to compare with. */
const MAX_PAGES_KEPT = 30;
/** The most places asked about per criterion and page. */
const MAX_CANDIDATES = 15;

const RAISE = Object.freeze({
    '3.1.2': Object.freeze({
        check: 'raise-language-of-parts',
        sc: '3.1.2',
        title: 'Language of parts',
        tier: 0,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 3.1.2 (AA): is this text, or a passage in it, in another language than the one the page gives it (`reported.lang`: the language of this part, from its own or an ancestor's `lang`, or, when `reported.langDeclared` is false, the language the page is evidently written in, since it declares none (`reported.langInvalid`: a lang value that names no language, which declares nothing); `reported.guess`: why the lab picked it: `words` or `script` (what its count suggests), `declared` (the part declares a language of its own, `declaredLang`: is it the right one?), or `quote` (a quoted phrase with none of its part's common words)), so a screen reader would read it with the wrong pronunciation? Exceptions: proper names (people, places, brands, titles of works), technical terms, words of no clear language, and words or phrases that have become part of the surrounding language (\"café\", \"déjà vu\" in English). Answer \"fail\" when a passage of words is in another language and nothing marks it with its own `lang`; then give the exact words in \"quote\", as they appear, and the language in \"why\". A part whose own `lang` names the wrong language, or no language, fails too: quote the words it covers. Answer \"pass\" when the text is in its part's language (a declared one that is right included), or what differs is one of the exceptions. \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: [
                'Read the text and decide which language each passage is in.',
                "Compare it with the language of its part of the page (its own lang, or the nearest ancestor's, else the page's).",
                'Leave out proper names, technical terms and words taken into the surrounding language.',
            ],
            passWhen: 'Every passage is in the language of its part, or what differs is an exception.',
            failWhen: 'A passage is in another language and has no lang of its own (WCAG 3.1.2, H58).',
        },
    }),
    '1.3.3': Object.freeze({
        check: 'raise-sensory-characteristics',
        sc: '1.3.3',
        title: 'Sensory characteristics',
        tier: 0,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 1.3.3 (A): does this instruction tell the user what to use or where to look only by its shape, colour, size, visual position, orientation or sound, so a person who cannot see or hear it cannot follow it? `reported.sentences` are the sentences the lab picked, with the sensory words in them (`reported.words`); `reported.controls` are the buttons, links and fields near it, by name. Answer \"fail\" when the instruction identifies what it means only by how it looks, where it is or how it sounds (\"click the green button\", \"use the round icon on the right\", \"the box below\"); then give the exact words of that instruction in \"quote\". Answer \"pass\" when it also names it by its text, label or heading (\"the green Save button\", \"see Opening hours below\"), or the sensory words do not identify anything to use or find (a product's colour, a description). \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: [
                'Read each instruction and find what it asks the user to use or look at.',
                'Check whether it names that thing by its text, label or heading, not only by colour, shape, size, position or sound.',
            ],
            passWhen: 'Every instruction also names what it refers to, or the sensory words identify nothing to use or find.',
            failWhen: 'An instruction identifies what to use or where to look only by a sensory characteristic (WCAG 1.3.3, F14, F26).',
        },
    }),
    '3.3.2': Object.freeze({
        check: 'raise-format-instructions',
        sc: '3.3.2',
        title: 'Labels or instructions: input format',
        tier: 0,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 3.3.2 (A): this field looks as if it expects its input in a set format (`reported.why`: what suggests it: a `pattern`, `type=tel`, a date, phone, card or code named in its label or autocomplete, digits only with a short maxlength). Does the user need to know a format to fill it in, and is that format given? `reported.label`, `reported.describedBy`, `reported.placeholder` and `reported.rowText` are the texts a user meets with it (its row or group); `reported.pattern`, `type`, `inputmode`, `maxlength` what it accepts. Answer \"fail\" when the field expects a format the user cannot guess from its label (a date's order, a fixed number of digits, a pattern) and no text near it states it; then quote the field's label in \"quote\". Answer \"pass\" when the format is stated (in its label, a hint, its group's text, or only in the placeholder: say so in the rationale), or the field takes any reasonable input. \"unsure\" when you cannot tell whether a format is required.",
        howToCheck: {
            steps: [
                'Find what the field accepts: a pattern, a date, a number of digits.',
                'Read its label, hint and the text around it for that format.',
            ],
            passWhen: 'The format is given where the user meets the field, or any reasonable input is accepted.',
            failWhen: 'The field needs a format the user cannot guess and nothing states it (WCAG 3.3.2, G89, G184).',
        },
    }),
    '1.3.1': Object.freeze({
        check: 'raise-visual-structure',
        sc: '1.3.1',
        title: 'Structure shown only visually',
        tier: 0,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 1.3.1 (A): is this a list or a table shown only by how it looks, so a screen reader user does not learn it is one (how many items, which cell belongs to which column)? `reported.kind`: `text-list` (lines or paragraphs that start with a bullet, a dash, a star or a number, `reported.items`) or `grid` (boxes laid out in rows and columns, `reported.rows`, the text of each cell); `reported.markup`: the tags and roles it is made of. Answer \"fail\" when it is a list of items, or data in rows and columns whose cells relate to a header or to each other, and its markup does not say so (no `ul`/`ol`/`li`, no `table` or `role=table`/`grid`/`list`); then quote its first item or row, as it appears, in \"quote\". Answer \"pass\" when it is not really a list or table (a sentence starting with a dash, a layout of unrelated cards or panels, a form's rows), or its markup conveys it after all. \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: [
                'Decide whether the content is a list or a table: items of a kind, or data in rows and columns.',
                'Check its markup: list or table elements, or the matching roles.',
            ],
            passWhen: 'Lists and tables are marked up as such, or the content is not one.',
            failWhen: 'A list or table is shown only by its look (WCAG 1.3.1, F2, F33, F34, H48, H51).',
        },
    }),
    '3.2.3': Object.freeze({
        check: 'raise-consistent-navigation',
        sc: '3.2.3',
        title: 'Consistent navigation',
        tier: 0,
        pages: true,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 3.2.3 (AA): a navigation block on this page is repeated on another page of the same run (`reported.otherPage`), and the links they share come in a different order (`reported.here` and `reported.there`: each page's links in order, `reported.shared` the ones on both). Does the shared navigation keep the same relative order, as 3.2.3 asks for navigation repeated on several pages? Answer \"fail\" when the same links are in a different relative order and nothing the user did explains it; then quote the first link name that moved, as it appears on this page, in \"quote\". Answer \"pass\" when the difference is allowed: links added or taken away (the current page left out, a section's own sub-links), or the two blocks are not the same navigation. \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Compare the navigation blocks repeated on both pages.', 'Check the links they share are in the same order relative to each other.'],
            passWhen: 'Repeated navigation keeps the same relative order (links may be added or left out).',
            failWhen: 'Repeated navigation changes order across pages (WCAG 3.2.3, F66).',
        },
    }),
    '3.2.4': Object.freeze({
        check: 'raise-consistent-identification',
        sc: '3.2.4',
        title: 'Consistent identification',
        tier: 0,
        pages: true,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 3.2.4 (AA): a link or image control on this page goes where one on another page of the same run goes (`reported.href`), and is named differently (`reported.here`, `reported.there`, with `reported.otherPage`, and what each is: text link, image link, button). Is the same component, with the same function, identified inconsistently? Answer \"fail\" when it is the same kind of component doing the same thing, named differently in a way a user would not recognise as the same (\"Search\" and \"Find\", \"Contact us\" and \"Get in touch\"); then quote its name on this page in \"quote\". Answer \"pass\" when the names say the same thing (\"Home\" and \"Home page\"), or the two are different components (a logo image link and a text link), or their function differs. \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Find components that do the same thing on several pages.', 'Check they are named the same way on each page.'],
            passWhen: 'Components with the same function are identified consistently.',
            failWhen: 'The same component is named differently across pages (WCAG 3.2.4, F31).',
        },
    }),
    '2.4.5': Object.freeze({
        check: 'raise-multiple-ways',
        sc: '2.4.5',
        title: 'Multiple ways',
        tier: 0,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 2.4.5 (AA): is there more than one way to find this page, and the site's other pages, from here (a navigation menu, a search, a site map, an A to Z index, a table of contents, links between related pages)? The lab found fewer than two (`reported.ways`: what it found; `reported.links`: how many links the page has, and a sample of their names; `reported.title`, `reported.h1`). Answer \"fail\" when the page offers only one way, or none, and it is not excepted; then quote the page's main heading (or its title) in \"quote\". Answer \"pass\" when the evidence shows a second way the lab did not count (a list of links to the site's sections, a search in another form), or the page is a step in a process (a checkout, a form's next page) or the result of one, which 2.4.5 excepts, or the site is one page. \"unsure\" when you cannot tell from one page: 2.4.5 is about the set of pages.",
        howToCheck: {
            steps: ['List the ways this page offers to reach other pages: navigation, search, site map, index, related links.', 'Check whether the page is a step in a process.'],
            passWhen: 'Two or more ways are offered, or the page is a step in, or the result of, a process.',
            failWhen: 'Only one way, or none, is offered to locate pages in the set (WCAG 2.4.5, G125, G64, G63, G161).',
        },
    }),
    '3.2.6': Object.freeze({
        check: 'raise-consistent-help',
        sc: '3.2.6',
        title: 'Consistent help',
        tier: 0,
        pages: true,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 3.2.6 (A): a help mechanism (a link to help, contact details, a phone number, an e-mail address, a chat) is on this page and on another page of the same run (`reported.otherPage`), and it is not in the same place relative to the page's other content: `reported.here` and `reported.there` give, on each page, the help mechanisms the two share, in order, with the region each is in (header, navigation, main, aside, footer). Is the help mechanism in a different relative order across these pages? Answer \"fail\" when the same help is found in a different region or a different order among the page's regions and help, where a user who relies on finding it in the same place would not; then quote its name on this page in \"quote\". Answer \"pass\" when it is the same help in the same relative place (a link moved within the same footer list), or the two are not the same mechanism, or the difference is one the user caused. \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Find the help mechanisms repeated on several pages.', 'Check each is in the same order relative to the other content on each page.'],
            passWhen: 'Repeated help is in the same relative order on each page.',
            failWhen: 'Help repeated on several pages is in a different relative order (WCAG 3.2.6).',
        },
    }),
    '1.4.13': Object.freeze({
        check: 'raise-content-on-hover-focus',
        sc: '1.4.13',
        title: 'Content on hover or focus',
        tier: 0,
        acts: 'hover',
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 1.4.13 (AA): hovering or focusing this element shows more content (`reported.how`: hover or focus; `reported.content`: what appeared, its text and whether it covers other content, `coversOther`). The lab measured: `escapeHides` (Escape hid it without moving the pointer or focus), `hoverable` (the pointer could move onto it and it stayed; only for content shown on hover), `persistent` (it stayed for 1.5 seconds with the pointer or focus still there). 1.4.13 asks that such content can be dismissed without moving the pointer or focus (unless it shows an input error or covers nothing), that the pointer can move over it without it disappearing (content shown on hover), and that it stays until the user dismisses it, moves away or it is no longer valid. Answer \"fail\" when a measurement it needs failed and no exception applies; then quote the element's name, or the content's text, in \"quote\". Answer \"pass\" when the failed measurement is excepted (the content covers nothing, so it need not be dismissable; it is the browser's own tooltip from a title; it is an error message), or the content is not additional content (a menu opened by a click). \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Hover and focus the element and see what appears.', 'Press Escape without moving: does it go? Move the pointer onto it: does it stay? Wait: does it stay?'],
            passWhen: 'The content is dismissable, hoverable and persistent, or an exception applies.',
            failWhen: 'Content on hover or focus cannot be dismissed, disappears when the pointer moves onto it, or vanishes by itself (WCAG 1.4.13, F95).',
        },
    }),
    '3.2.1': Object.freeze({
        check: 'raise-on-focus',
        sc: '3.2.1',
        title: 'On focus',
        tier: 0,
        acts: 'focus',
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 3.2.1 (A): when this element received focus (by Tab, nothing else pressed), the page did something (`reported.changes`: a new window opened, a dialog appeared, focus moved to another element, the title changed; `reported.wouldLeave`: a navigation the lab stopped). Is that a change of context on focus (a new window, a new page, focus moved, content that changes the meaning of the page), which 3.2.1 does not allow? Answer \"fail\" when receiving focus alone changed the context; then quote the element's name in \"quote\". Answer \"pass\" when what happened is not a change of context (a hint shown next to the field, a menu that opens and keeps focus where it was, a skip link's target), or it came from the page's own script loading, not from focus. \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Tab to each control without pressing anything else.', 'Check nothing opens a window, moves focus, loads a page or changes the page around it.'],
            passWhen: 'Focusing a control never changes the context.',
            failWhen: 'Focus alone opens a window, moves focus, submits or loads a page (WCAG 3.2.1, F52, F55).',
        },
    }),
    '3.2.2': Object.freeze({
        check: 'raise-on-input',
        sc: '3.2.2',
        title: 'On input',
        tier: 0,
        acts: 'input',
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 3.2.2 (A): changing this control's setting (the lab chose another option, or ticked or unticked it, as a user would) made the page do something (`reported.changes`: a new window, a dialog, focus moved, the title changed; `reported.wouldLeave`: a navigation or a request the lab stopped). Is that a change of context on input that the user was not told about before using the control, which 3.2.2 does not allow? Answer \"fail\" when changing the setting alone loads a page, submits a form, opens a window or moves focus, and nothing before the control says it will; then quote the control's name in \"quote\". Answer \"pass\" when the text before or in the control advises it (\"choosing a country opens its page\"), or what happened is not a change of context (content updated in place below it). \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Change each select, checkbox and radio button.', 'Check nothing loads a page, submits, opens a window or moves focus, unless the user was told before.'],
            passWhen: 'Changing a setting does not change the context, or the user is advised beforehand.',
            failWhen: 'Changing a setting changes the context without warning (WCAG 3.2.2, F36, F37).',
        },
    }),
    '2.2.2': Object.freeze({
        check: 'raise-moving-content',
        sc: '2.2.2',
        title: 'Pause, stop, hide',
        tier: 0,
        acts: 'watch',
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 2.2.2 (A): this part of the page changed by itself while the lab watched it for a few seconds, nothing pressed (`reported.what`: text, position or a picture; `reported.seconds`; a script drives it: CSS animations are asked about elsewhere). 2.2.2 asks that moving, scrolling or auto-updating content that starts by itself, lasts more than five seconds and is shown beside other content can be paused, stopped or hidden (or, for updating content, its frequency controlled), unless it is essential. `reported.controls` are controls near it named for pausing, stopping or playing; `reported.pageControls` such controls anywhere on the page. Answer \"fail\" when it is a carousel, ticker or feed that moves or updates by itself with no such control; then quote its text, as on the page, in \"quote\". Answer \"pass\" when a control pauses or stops it, it stops by itself within five seconds, it is essential (a live result shown as it happens) or it is not content beside other content (a loading indicator). \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Watch the page without touching it: what moves, scrolls or updates by itself?', 'For each, find a control that pauses, stops or hides it.'],
            passWhen: 'Moving or updating content can be paused, stopped or hidden, stops within five seconds, or is essential.',
            failWhen: 'Content moves or updates by itself for more than five seconds with no way to pause, stop or hide it (WCAG 2.2.2, F16, F50).',
        },
    }),
    '3.1.6': Object.freeze({
        check: 'raise-pronunciation',
        sc: '3.1.6',
        title: 'Pronunciation',
        tier: 0,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 3.1.6 (AAA): this sentence uses a word spelled the same as another word that is said differently (`reported.word`; `reported.senses`: its meanings by pronunciation). Is the word's meaning, in this sentence and its context, ambiguous unless one knows how it is pronounced, with nothing on the page giving its pronunciation (a phonetic spelling beside it, a glossary, ruby text, an audio file)? Answer \"fail\" when a reader cannot tell which word is meant from the context, and nothing says how to say it; then copy the word, exactly as on the page, in \"quote\". Answer \"pass\" when the context makes the meaning clear (almost always), or the pronunciation is given. \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Read the sentence: does its context say which of the words spelled alike is meant?', 'If not, look for a way to find its pronunciation: a phonetic spelling, a glossary, ruby text, a sound file.'],
            passWhen: 'Each such word is clear from its context, or its pronunciation can be found.',
            failWhen: 'A word whose meaning depends on its pronunciation is ambiguous in context and nothing gives the pronunciation (WCAG 3.1.6, H62, G120, G121, G163).',
        },
    }),
    '3.1.5': Object.freeze({
        check: 'raise-reading-level',
        sc: '3.1.5',
        title: 'Reading level',
        tier: 0,
        evidence: ['element', 'reported'],
        question: "WCAG 3.1.5 (AAA): the lab measured this page's main text as hard to read (`reported.grade`: its Flesch-Kincaid grade, school years of reading; lower secondary education ends near grade 9; `reported.words`, `reported.sentences`, `reported.wordsPerSentence`, `reported.longWords`: the share of words of three syllables or more; `reported.hardest`: its longest sentences; `reported.simpler`: links on the page that may lead to a summary or a simpler version). A formula over-counts names, titles and technical terms that a reader of the subject knows. Does the text need reading ability beyond lower secondary education (after leaving out proper names and titles), with no supplemental content (a summary, illustrations, a simpler version) to help? Answer \"fail\" when it does and nothing simpler is given; then copy one of `reported.hardest`, exactly, in \"quote\". Answer \"pass\" when the text reads at lower secondary level once names and titles are left out, or a summary, a simpler version or illustrations that explain it are given. \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Read the main text, leaving out names and titles: would someone with lower secondary education understand it?', 'Look for a summary, a simpler version, or illustrations that explain it.'],
            passWhen: 'The text reads at lower secondary level, or supplemental content or a simpler version is available.',
            failWhen: 'The text needs more advanced reading with nothing simpler offered (WCAG 3.1.5, G86, G103, G79, G153, G160).',
        },
    }),
    '2.4.10': Object.freeze({
        check: 'raise-section-headings',
        sc: '2.4.10',
        title: 'Section headings',
        tier: 0,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 2.4.10 (AAA): this is a long run of text with no heading in it (`reported.blocks`: how many paragraphs or lists; `reported.words`; `reported.headingBefore`: the last heading before it, if any; `reported.starts`: the first words of each block). Is it organised in sections, topics that change, which have no headings to name them, so a reader cannot see or move between them? Answer \"fail\" when the text changes topic and the new topics have no headings (or text styled as headings that are not marked up as headings, which is also asked elsewhere); then copy, exactly as on the page, the first words (up to ten) of a block where a new section starts in \"quote\". Answer \"pass\" when it is one continuous piece on one topic (a story, a letter, one argument, a list of like items), or it is not content that sections would organise (a form, a table of data, a footer). \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Read the run of text and note where its topic changes.', 'Check whether each new topic has a heading (marked up as one).'],
            passWhen: 'Each section of the content starts with a heading, or the text is one section.',
            failWhen: 'The content is in sections that have no headings (WCAG 2.4.10, G141, H69).',
        },
    }),
    '3.1.3': Object.freeze({
        check: 'raise-unusual-words',
        sc: '3.1.3',
        title: 'Unusual words',
        tier: 0,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 3.1.3 (AAA): this text uses a phrase that is often an idiom or figurative jargon (`reported.phrase`; `reported.uses`: other sentences with it), and the lab found no definition beside it (no `<dfn>`, no \"means\" or \"is when\" after it, no glossary link in its sentence). Is the phrase used in an unusual or restricted way (an idiom whose meaning cannot be worked out from its words, a metaphor used as jargon) with no way on the page to find what it means? Answer \"fail\" when it is so used and nothing explains it; then copy the phrase, exactly as on the page, in \"quote\". Answer \"pass\" when the words are meant literally here (\"the fruit on the low branches\"), or the sentence or the page explains it, or it is a name (a title, a product). \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Read the phrase in its sentence: is it meant literally, or as an idiom or jargon?', 'Look for what it means: beside it, in a glossary, in a definition list.'],
            passWhen: 'Idioms and jargon are explained, or the words are meant literally.',
            failWhen: 'An idiom or jargon is used with no way to find its meaning (WCAG 3.1.3, G101, G55, G112, H40, H54).',
        },
    }),
    '3.1.4': Object.freeze({
        check: 'raise-abbreviations',
        sc: '3.1.4',
        title: 'Abbreviations',
        tier: 0,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 3.1.4 (AAA): this text uses an abbreviation (`reported.abbr`: letters in capitals; `reported.count`: how often the page uses it; `reported.uses`: other sentences that use it) that the lab found expanded nowhere on the page: no `<abbr>` with a title, no expansion in brackets beside it, no words whose initials spell it. Does the page give a way to find what it stands for (its expansion on first use, a glossary or a link to one, an `<abbr>` title elsewhere)? Answer \"fail\" when it is an abbreviation (an acronym, an initialism, a shortened word) and nothing on the page says what it stands for; then copy the abbreviation, exactly as on the page, in \"quote\". Answer \"pass\" when the page does give its expansion (in words the lab did not match), or it is not an abbreviation a reader would need expanded: a name that is not used for its letters (a brand, a product or model code, a person's initials in a signature), an abbreviation that has become a word (laser, scuba), a unit or symbol (kg, km), a code or identifier (a file name, a postcode), or a word in capitals for emphasis. \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Find the abbreviation in the text.', 'Look for its expansion: on its first use, in an abbr title, in a glossary the page links to.', 'Leave out names not used for their letters, abbreviations that have become words, units, and codes.'],
            passWhen: 'What each abbreviation stands for can be found on the page, or it needs no expansion.',
            failWhen: 'An abbreviation is used with no way to find its expanded form (WCAG 3.1.4, G102, G97, G55, H28).',
        },
    }),
    '1.4.4': Object.freeze({
        check: 'raise-resize-text',
        sc: '1.4.4',
        title: 'Resize text',
        tier: 0,
        acts: 'zoom',
        picture: true,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 1.4.4 (AA): the lab drew the page as a browser zoomed to 200% draws it (`reported.view`; `reported.width`: the width in CSS pixels then, half the window's) and compared it with the page at 100% (`reported.kind`). `hidden`: this content is shown at 100% but not at 200%, its text is not shown anywhere else then, and no control the lab could see shows it (`reported.texts`; the picture, when attached, shows it at 100%). `overlap`: these two pieces of text (`reported.texts`) are drawn over each other at 200%, apart at 100% (the picture, when attached, shows them at 200%). Answer \"fail\" when content or a function is lost at 200%, or text overlaps so it cannot be read; then copy one of `reported.texts` that is lost or cannot be read, exactly as it is (one only), in \"quote\". Answer \"pass\" when what is hidden is decoration or repeated, or reachable some way the lab may not have seen, or the overlap leaves the text readable. \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Zoom the browser to 200%.', 'Look for the content the report names: is it shown, or can it be reached? Can both pieces of overlapping text be read?'],
            passWhen: 'At 200% nothing is lost and all text can be read.',
            failWhen: 'At 200% content or a function is lost, or text overlaps other text (WCAG 1.4.4, F69, F80).',
        },
    }),
    '1.4.12': Object.freeze({
        check: 'raise-text-spacing',
        sc: '1.4.12',
        title: 'Text spacing',
        tier: 0,
        acts: 'spacing',
        picture: true,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 1.4.12 (AA): the lab applied the text spacing the criterion names (line height 1.5, space after paragraphs 2, letter spacing 0.12 and word spacing 0.16 times the font size; `reported.view`) and compared the page with it as it was (`reported.kind`). `hidden`: this content is shown before but not with the spacing, and its text is not shown anywhere else then (`reported.texts`). `overlap`: these two pieces of text (`reported.texts`) are drawn over each other with the spacing, apart before (the picture, when attached, shows them with the spacing). Answer \"fail\" when content or a function is lost, or text overlaps so it cannot be read; then copy one of `reported.texts` that is lost or cannot be read, exactly as it is (one only), in \"quote\". Answer \"pass\" when the overlap leaves the text readable, or what is hidden is decoration or repeated. \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Apply the text spacing (a text-spacing bookmarklet).', 'Look for the content the report names: is it all there, and can both pieces of overlapping text be read?'],
            passWhen: 'With the spacing, nothing is lost and all text can be read.',
            failWhen: 'With the spacing, content or a function is lost, or text overlaps (WCAG 1.4.12, F104).',
        },
    }),
    '3.3.1': Object.freeze({
        check: 'raise-error-identification',
        sc: '3.3.1',
        title: 'Error identification',
        tier: 0,
        acts: 'submit',
        picture: true,
        evidence: ['element', 'reported'],
        question: "WCAG 3.3.1 (A): the lab submitted this form with its fields left empty or in a wrong format (`reported.fields`: each field's label, type and the value tried; then what the page did: `browserMessage`, the browser's own message for it; `ariaInvalid`; `describedBy` or `errorMessage`, the text tied to it; `borderNow`, a border colour that changed), stopping the submission before it left the page; `reported.appeared`: text that appeared; `reported.focus`: where focus went. A picture of the form after, when attached. Errors the page detected: is each field in error identified, and the error described to the user, in text? Answer \"fail\" when an error is shown only by colour, an icon or a border, or only by a general message that does not say which field is wrong, or the text does not say what is wrong; then copy the label of one such field, exactly as in `reported.fields`, in \"quote\". Answer \"pass\" when every field in error is named or pointed to in text with what is wrong (the browser's own message counts: it points to the field and says what is wrong). \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Submit the form with fields empty or in a wrong format.', 'Check that each field in error is identified in text (named, or the message beside it) and the error is described.'],
            passWhen: 'Each field in error is identified, and the error described, in text.',
            failWhen: 'An error is shown only by colour or an icon, or no text says which field is wrong or what is wrong (WCAG 3.3.1, F/G83, G84, G85, ARIA21).',
        },
    }),
    '3.3.3': Object.freeze({
        check: 'raise-error-suggestion',
        sc: '3.3.3',
        title: 'Error suggestion',
        tier: 0,
        acts: 'submit',
        picture: true,
        evidence: ['element', 'reported'],
        question: "WCAG 3.3.3 (AA): the lab submitted this form with its fields left empty or in a wrong format (`reported.fields`: each field's label, type and the value tried; then `browserMessage`, `describedBy`, `errorMessage`: the messages for it), stopping the submission before it left the page; `reported.appeared`: text that appeared. A picture of the form after, when attached. Where the page detected an error and the correction is known (a required field: it must be filled; a format: which one), does the message suggest it (\"Enter your email address, like name@example.com\")? Answer \"fail\" when a message only says that something is wrong (\"invalid\", \"error\") where a suggestion could be given (except where it would put security or the purpose at risk, such as a password's rules on sign-in); then copy the label of one such field, exactly as in `reported.fields`, in \"quote\". Answer \"pass\" when the messages say how to correct it (the browser's own messages do: \"Please include an '@'\"), or no correction can be known. \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Submit the form with fields empty or in a wrong format.', 'Read each error message: does it say how to correct the input?'],
            passWhen: 'Each error message suggests a correction where one is known.',
            failWhen: 'An error is detected and a correction is known, but the message does not suggest it (WCAG 3.3.3, G83, G84, G85, G177).',
        },
    }),
    '1.4.1': Object.freeze({
        check: 'raise-use-of-colour',
        sc: '1.4.1',
        title: 'Use of colour',
        tier: 0,
        picture: true,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 1.4.1 (A): items here differ in colour from each other, with no other difference the lab could see (`reported.by`: their text colour, their background, or the border or background of form fields, such as fields with errors; `reported.items`: each item's text or field label and its colours; `reported.baseColour`: the surrounding text's; same weight, style and size), and `reported.legend` holds sentences on the page that speak of colours (\"green: in stock\"). A picture of the place may be attached. Is colour the only way these items show a difference that matters (a status, which are required, errors, a selection, a category)? Answer \"fail\" when the colour carries information that nothing else gives (no text, symbol, icon, pattern or position saying the same); then quote one such item's text in \"quote\". Answer \"pass\" when the difference is also given another way (a word such as \"sold out\", a symbol, an icon), or the colour is decoration, emphasis whose meaning the text already says, or a link (links are asked about elsewhere). \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Find what the colour difference means, using any legend.', 'Check whether the same thing is said another way: text, a symbol, an icon, a pattern.'],
            passWhen: 'Information given by colour is also given another way, or the colour carries none.',
            failWhen: 'Colour is the only visual means of conveying information (WCAG 1.4.1, F73, F81).',
        },
    }),
    '1.4.5': Object.freeze({
        check: 'raise-images-of-text',
        sc: '1.4.5',
        title: 'Images of text',
        tier: 0,
        picture: true,
        // Judged from the picture only: without one nothing is asked, and the
        // quote (the words the picture shows) cannot be found in the page.
        needsPicture: true,
        quoteFromPicture: true,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 1.4.5 (AA): this image may show text (`reported.kind`: an `img`, or an element's CSS `background` image, often with its own text hidden; `reported.alt`: its text alternative, or the element's hidden text; `reported.file`: the image's file name; `reported.size`: its size drawn, in CSS pixels). The picture attached shows it as the page draws it. Does it show text that could be real text, styled with CSS? Answer \"fail\" when it shows words that carry content drawn as an image (a heading, a link's or a button's label, a paragraph, a banner's offer or slogan, a quotation); then give the words as the picture shows them in \"quote\". Answer \"pass\" when it shows no text, or the text is part of a logo or brand name, or incidental (in a photograph of a scene, on a product, a sign), or its look is essential (a sample of a typeface, a screenshot, a chart's or a map's labels). \"unsure\" when no picture is attached or you cannot read it.",
        howToCheck: {
            steps: ['Look at the image as the page draws it.', 'Read any text it shows, and decide whether CSS could show the same text with the same look.', 'Leave out logos, text in photographs, and text whose look is essential.'],
            passWhen: 'The image shows no text, or only a logo, incidental text, or text whose look is essential.',
            failWhen: 'Text that could be real text is drawn as an image (WCAG 1.4.5, G136, C22, C30).',
        },
    }),
    '1.4.10': Object.freeze({
        check: 'raise-reflow-visual',
        sc: '1.4.10',
        title: 'Reflow',
        tier: 0,
        acts: 'narrow',
        picture: true,
        evidence: ['element', 'context', 'reported'],
        question: "WCAG 1.4.10 (AA): the lab drew the page 320 CSS pixels wide (a 1280 pixel window zoomed to 400%) and compared it with the page at its full width (`reported.kind`). `hidden`: this content is shown at the full width but not at 320, its text is not shown anywhere else at 320, and no control the lab could see (a menu button, a collapsed section's toggle) shows it; `reported.texts` holds its text; the picture, when attached, shows it at the full width. `overlap`: these two pieces of text (`reported.texts`) are drawn over each other at 320, apart at the full width; the picture, when attached, shows them at 320. Answer \"fail\" when information or a function is lost at 320 (hidden content that says something not said elsewhere, or a control with no other way to it), or text overlaps so it cannot be read; then copy one of `reported.texts` that is lost or cannot be read, exactly as it is (one only), in \"quote\". Answer \"pass\" when what is hidden is decoration, a repeat of what is shown, or content a person can still reach some way the lab may not have seen, or when the overlap leaves the text readable (a badge over an icon). \"unsure\" when you cannot tell.",
        howToCheck: {
            steps: ['Set the window 1280 pixels wide and zoom to 400% (or make it 320 CSS pixels wide).', 'Look for the content the report names: is it shown, or can it be reached (a menu, a toggle, a link)?', 'For overlapping text, look whether both can be read.'],
            passWhen: 'All content and functions are there at 320 CSS pixels, readable, with no scrolling in two directions.',
            failWhen: 'Content or a function is lost at 320 CSS pixels, or text overlaps other text (WCAG 1.4.10, F102).',
        },
    }),
});

/** The criteria a step's `raise` asks for, built ones only, in order. */
function raiseCriteriaOf(value) {
    if (!value) return [];
    const list = value === 'reading' ? GROUP_READING : value === 'pages' ? GROUP_PAGES : value === 'measure' ? GROUP_MEASURE : value === 'seeing' ? GROUP_SEEING : value === 'aaa-reading' ? GROUP_AAA_READING : (Array.isArray(value) ? value.map(String) : String(value).split(/[\s,]+/));
    return [...new Set(list.map((s) => s.trim()).filter((s) => Object.prototype.hasOwnProperty.call(RAISE, s)))];
}

/** The registry-like entry the shared ask step takes. */
function entryOf(sc) {
    const r = RAISE[sc];
    // `picture`: the place's picture goes with the question where the step and
    // the server allow pictures (group 4, seeing the page).
    return r ? { check: r.check, tier: 0, question: r.question, evidence: r.evidence, raise: true, ...(r.picture ? { picture: true } : {}), ...(r.needsPicture ? { needsPicture: true } : {}), ...(r.quoteFromPicture ? { quoteFromPicture: true } : {}) } : null;
}

// The places in the page, read only. Runs in the page: no outside references.
function languageOfPartsInPage(max) {
    const STOP = {
        en: ['the', 'and', 'of', 'to', 'is', 'are', 'with', 'for', 'this', 'that', 'you', 'your', 'from', 'not', 'have', 'will', 'our', 'we', 'it', 'on', 'be', 'by', 'or', 'at', 'was'],
        fr: ['le', 'la', 'les', 'des', 'et', 'est', 'une', 'un', 'du', 'pour', 'dans', 'que', 'qui', 'sur', 'avec', 'pas', 'vous', 'nous', 'sont', 'au', 'aux', 'ce', 'cette', 'il', 'elle'],
        de: ['der', 'die', 'das', 'und', 'ist', 'nicht', 'mit', 'ein', 'eine', 'den', 'dem', 'zu', 'auf', 'für', 'sie', 'wir', 'ich', 'sind', 'auch', 'von', 'im', 'des', 'wird', 'oder', 'bei'],
        es: ['el', 'los', 'las', 'del', 'y', 'es', 'una', 'para', 'con', 'que', 'por', 'su', 'sus', 'como', 'pero', 'más', 'está', 'son', 'al', 'lo', 'este', 'esta', 'muy', 'también', 'nuestro'],
        it: ['il', 'gli', 'della', 'delle', 'di', 'che', 'è', 'per', 'una', 'non', 'con', 'sono', 'del', 'nel', 'alla', 'questo', 'questa', 'anche', 'più', 'dei', 'come', 'ma', 'ci', 'si', 'lo'],
        pt: ['o', 'os', 'as', 'da', 'do', 'das', 'dos', 'e', 'é', 'um', 'uma', 'para', 'com', 'não', 'que', 'em', 'no', 'na', 'mais', 'por', 'se', 'são', 'seu', 'sua', 'você'],
        nl: ['de', 'het', 'een', 'en', 'van', 'is', 'niet', 'met', 'voor', 'op', 'dat', 'die', 'zijn', 'ook', 'je', 'wij', 'we', 'aan', 'bij', 'wordt', 'naar', 'uit', 'maar', 'deze', 'om'],
    };
    const LATIN = ['en', 'fr', 'de', 'es', 'it', 'pt', 'nl', 'pl', 'cs', 'sk', 'sv', 'da', 'no', 'nb', 'fi', 'et', 'hu', 'ro', 'hr', 'sl', 'tr', 'ca', 'eu', 'ga', 'cy', 'lt', 'lv', 'is', 'sq', 'ms', 'id', 'vi'];
    const SCRIPTS = [
        ['Cyrillic', /[Ѐ-ӿ]/g, ['ru', 'uk', 'bg', 'sr', 'mk', 'be', 'kk']],
        ['Greek', /[Ͱ-Ͽ]/g, ['el']],
        ['Arabic', /[؀-ۿ]/g, ['ar', 'fa', 'ur']],
        ['Hebrew', /[֐-׿]/g, ['he', 'yi']],
        ['CJK', /[぀-ヿ㐀-鿿가-힯]/g, ['zh', 'ja', 'ko']],
        ['Devanagari', /[ऀ-ॿ]/g, ['hi', 'mr', 'ne']],
        ['Thai', /[฀-๿]/g, ['th']],
    ];
    // A language's primary subtag; an invalid one (not two or three letters)
    // determines no language, so it counts as none declared.
    const primary = (l) => { const p = String(l || '').trim().toLowerCase().split('-')[0]; return /^[a-z]{2,3}$/.test(p) ? p : ''; };
    const pageLang = primary(document.documentElement.getAttribute('lang'));
    const langOf = (el) => { const c = el.closest('[lang]'); return c ? primary(c.getAttribute('lang')) : ''; };
    const invalidLangOf = (el) => { const c = el.closest('[lang]'); const raw = c ? c.getAttribute('lang') : null; return raw !== null && raw.trim() && !primary(raw) ? raw.slice(0, 40) : null; };
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const selectorOf = (el) => {
        if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id);
        const parts = [];
        for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
            if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; }
            const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [];
            parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : ''));
        }
        return parts.join(' > ');
    };
    const guessOf = (text, lang) => {
        for (const [name, re, langs] of SCRIPTS) {
            const n = (text.match(re) || []).length;
            if (n >= 3 && !langs.includes(lang)) return { by: 'script', script: name, letters: n };
        }
        // One-letter words are left out: they are as often initials or
        // spelled-out letters ("C-H-O-K-E") as words.
        const words = (text.toLowerCase().match(/\p{L}{2,}/gu) || []);
        if (words.length < 3 || (lang && !LATIN.includes(lang))) return null;
        const count = {};
        for (const [l, list] of Object.entries(STOP)) count[l] = words.filter((w) => list.includes(w)).length;
        const own = count[lang] || 0;
        const best = Object.entries(count).filter(([l]) => l !== lang).sort((a, b) => b[1] - a[1])[0];
        if (!best || best[1] < 2 || best[1] < own * 1.5 + 1) return null;
        return { by: 'words', language: best[0], words: best[1], ownWords: own, of: words.length };
    };
    // The language most of the page is written in, by the same word count:
    // a part in it whose declared language differs has a page-level problem
    // (a wrong or missing lang on the page, 3.1.1), not one of its parts.
    const bodyGuess = guessOf(String(document.body ? document.body.innerText : '').slice(0, 20000), pageLang);
    const dominant = bodyGuess && bodyGuess.by === 'words' ? bodyGuess.language : null;
    const BLOCK = 'p, li, blockquote, q, td, th, dd, dt, figcaption, caption, label, h1, h2, h3, h4, h5, h6, legend, summary';
    const INLINE = 'a, button, em, i, cite, span, b, strong, small, abbr, mark';
    const found = [];
    const take = (el) => {
        if (found.length >= max * 3) return;
        if (el.closest('script, style, code, pre, kbd, samp, svg, [aria-hidden="true"], [hidden]') || !shown(el)) return;
        const text = String(el.innerText || '').replace(/\s+/g, ' ').trim();
        if (text.length < 2) return;
        // The part's language: declared (its own or an ancestor's lang, else
        // the page's); with none declared, the language the page is evidently
        // written in (a passage in another one still fails 3.1.2; the missing
        // page lang itself is 3.1.1's).
        const declared = langOf(el) || pageLang;
        const lang = declared || dominant;
        if (!lang) return;
        const guess = guessOf(text, lang);
        if (!guess) return;
        // Text in the page's own language under a wrong page lang: 3.1.1's.
        if (guess.by === 'words' && dominant && guess.language === dominant && declared === pageLang) return;
        found.push({ el, text, lang, declared: !!declared, invalid: invalidLangOf(el), guess });
    };
    for (const el of document.querySelectorAll(BLOCK)) take(el);
    for (const el of document.querySelectorAll(INLINE)) take(el);
    const usable = (el) => !el.closest('script, style, code, pre, kbd, samp, svg, [aria-hidden="true"], [hidden]') && shown(el);
    // A part that declares a language of its own, other than the page's (or
    // one that names none): is the declared language right?
    for (const el of document.querySelectorAll('body [lang]')) {
        if (found.length >= max * 3 || !usable(el) || found.some((f) => f.el === el)) continue;
        const raw = el.getAttribute('lang');
        const own = primary(raw);
        if (own && own === pageLang) continue;
        const text = String(el.innerText || '').replace(/\s+/g, ' ').trim();
        if (text.length < 2) continue;
        found.push({ el, text, lang: own || pageLang || dominant || '', declared: !!own, invalid: own ? null : String(raw || '').slice(0, 40), guess: { by: 'declared', declaredLang: String(raw || '').slice(0, 40) } });
    }
    // A short quoted phrase with none of its part's common words: often an
    // expression in another language ("Allons, Madame plaisante!").
    const QUOTE = /["“„«]([^"“”„«»]{3,120})["”»]/g;
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && found.length < max * 3; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || !usable(el) || found.some((f) => f.el === el)) continue;
        const lang = langOf(el) || pageLang || dominant;
        if (!lang || !STOP[lang]) continue;
        const quotes = [...String(n.nodeValue).matchAll(QUOTE)].map((m) => m[1].trim()).filter((q) => {
            const w = q.toLowerCase().match(/\p{L}{2,}/gu) || [];
            return w.length >= 2 && w.length <= 12 && !w.some((x) => STOP[lang].includes(x));
        });
        if (!quotes.length) continue;
        const text = String(el.innerText || '').replace(/\s+/g, ' ').trim();
        found.push({ el, text, lang, declared: !!(langOf(el) || pageLang), invalid: invalidLangOf(el), guess: { by: 'quote', quotes: quotes.slice(0, 3) } });
    }
    // The smallest element that holds the run: an element gives way to a
    // flagged one inside it for the same language or script, or that holds
    // most of its text.
    const kind = (g) => g.script || g.language || g.by;
    const keep = found.filter((f) => !found.some((g) => g !== f && f.el.contains(g.el) && (kind(g.guess) === kind(f.guess) || g.text.length >= f.text.length * 0.6)));
    return keep.slice(0, max).map((f) => ({
        selector: selectorOf(f.el),
        html: f.el.outerHTML.slice(0, 1500),
        text: f.text.slice(0, 1000),
        facts: { lang: f.lang || null, langDeclared: f.declared, ...(f.invalid ? { langInvalid: f.invalid } : {}), pageLang: pageLang || null, guess: f.guess },
    }));
}

// 1.3.3: English sentences that tell the user to do or find something and
// point at it by colour, shape, size, position or sound. Runs in the page.
function sensoryCharacteristicsInPage(max) {
    const primary = (l) => String(l || '').trim().toLowerCase().split('-')[0];
    const pageLang = primary(document.documentElement.getAttribute('lang'));
    const ACT = /\b(click|press|tap|select|choose|use|see|find|look|follow|go to|refer to|enter|fill|check|tick|drag|hover|scroll|listen|wait for|read)\b/i;
    const KINDS = [
        ['colour', /\b(red|green|blue|yellow|orange|purple|pink|grey|gray|black|white|brown|highlighted|coloured|colored)\b/i],
        ['shape', /\b(round|square|circle|circular|triangle|triangular|diamond|star|arrow|oval|rectangular|rectangle)\b/i],
        ['position', /\b(on the (left|right)|to the (left|right)( of)?|(at|in) the (top|bottom)( (left|right))?|(top|bottom|upper|lower)[- ](left|right)|above|below|beside|next to|sidebar|side bar|corner|left-hand|right-hand)\b/i],
        ['size', /\b(large|big|small|larger|smaller|tiny|huge)\b/i],
        ['sound', /\b(beep|beeps|tone|chime|sound|sounds|ring|buzz|alarm)\b/i],
    ];
    const THING = /\b(button|link|icon|box|field|tab|menu|item|option|symbol|image|panel|area|section|column|table|text|area|bar|key)\b/i;
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const selectorOf = (el) => {
        if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id);
        const parts = [];
        for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
            if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; }
            const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [];
            parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : ''));
        }
        return parts.join(' > ');
    };
    const nameOf = (c) => String(c.getAttribute('aria-label') || c.innerText || c.value || c.getAttribute('alt') || c.getAttribute('title') || (c.labels && c.labels[0] && c.labels[0].innerText) || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const found = [];
    for (const el of document.querySelectorAll('p, li, label, legend, dd, td, figcaption, caption, blockquote, [role="note"], .hint, small')) {
        if (found.length >= max) break;
        if (el.closest('script, style, code, pre, nav, [aria-hidden="true"], [hidden]') || !shown(el)) continue;
        const lang = primary((el.closest('[lang]') || {}).getAttribute ? el.closest('[lang]').getAttribute('lang') : '') || pageLang;
        if (lang && lang !== 'en') continue;
        if (found.some((f) => f.el.contains(el) || el.contains(f.el))) continue;
        const text = String(el.innerText || '').replace(/\s+/g, ' ').trim();
        if (text.length < 8 || text.length > 1200) continue;
        // An instruction pointing at something: a verb that asks the user to
        // act or look, and a thing (a button, a box) or a position; or a thing
        // said to be somewhere ("the times are in the box on the right").
        const POSITION = KINDS.find(([k]) => k === 'position')[1];
        const pointing = (t) => (ACT.test(t) && (THING.test(t) || POSITION.test(t))) || (THING.test(t) && /\b(is|are)\s+(in|at|on|under|shown)\b/i.test(t));
        const sentences = text.split(/(?<=[.!?])\s+/).filter((t) => pointing(t) && KINDS.some(([, re]) => re.test(t)));
        if (!sentences.length) continue;
        const words = {};
        for (const t of sentences) for (const [k, re] of KINDS) { const m = t.match(re); if (m) (words[k] = words[k] || []).push(m[0].toLowerCase()); }
        const scope = el.closest('form, section, article, fieldset, main, body') || document.body;
        const controls = [...scope.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button]')].filter(shown).slice(0, 12).map((c) => ({ tag: c.tagName.toLowerCase(), name: nameOf(c) })).filter((c) => c.name);
        found.push({ el, text, sentences: sentences.slice(0, 3).map((t) => t.slice(0, 300)), words, controls });
    }
    return found.slice(0, max).map((f) => ({
        selector: selectorOf(f.el),
        html: f.el.outerHTML.slice(0, 1500),
        text: f.text.slice(0, 1000),
        facts: { sentences: f.sentences, words: f.words, controls: f.controls },
    }));
}

// 3.3.2: text-like fields that expect a format, without a format shown in
// their label or description. Runs in the page; reads no value.
function formatInstructionsInPage(max) {
    const clip = (t, n = 300) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const selectorOf = (el) => {
        if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id);
        const parts = [];
        for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
            if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; }
            const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [];
            parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : ''));
        }
        return parts.join(' > ');
    };
    const FORMAT_WORDS = /\b(date|dob|birth|expiry|expiration|expires|phone|telephone|mobile|tel|postcode|post code|zip|iban|bic|swift|sort code|account number|card number|cvc|cvv|security code|national insurance|ni number|passport|licence|license|vat|tax|reference|ref|code|pin)\b/i;
    const SHOWN_FORMAT = /(for example|e\.g\.|\beg\b|format|\bdd\b|\bmm\b|\byy(yy)?\b|\bhh:mm\b|\d{2,}|\bdigits?\b|\bcharacters?\b|letters? and numbers)/i;
    const byIds = (el, attr) => String(el.getAttribute(attr) || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)).filter(Boolean).map((t) => clip(t.textContent)).join(' ');
    const found = [];
    for (const el of document.querySelectorAll('input, textarea')) {
        if (found.length >= max) break;
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (!['text', 'tel', 'search', 'number', ''].includes(type) && el.tagName !== 'TEXTAREA') continue;
        if (el.disabled || el.readOnly || !shown(el) || el.closest('[aria-hidden="true"], [hidden]')) continue;
        const label = clip((el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute('aria-label') || byIds(el, 'aria-labelledby') || el.getAttribute('title') || '');
        const describedBy = byIds(el, 'aria-describedby');
        const autocomplete = (el.getAttribute('autocomplete') || '').toLowerCase();
        const inputmode = (el.getAttribute('inputmode') || '').toLowerCase();
        const maxLength = el.maxLength > 0 ? el.maxLength : null;
        const pattern = el.getAttribute('pattern');
        const why = [];
        if (pattern) why.push('pattern');
        if (type === 'tel') why.push('type tel');
        if (/bday|cc-|tel|postal-code/.test(autocomplete)) why.push('autocomplete ' + autocomplete);
        if ((inputmode === 'numeric' || type === 'number') && maxLength && maxLength <= 12) why.push('digits, maxlength ' + maxLength);
        // Its label (not its id or name, which say more about the page's code)
        // names a formatted value, and is not about a name ("Name on passport").
        if (FORMAT_WORDS.test(label) && !/\bnames?\b/i.test(label)) why.push('its label names a formatted value');
        if (!why.length) continue;
        // A format already shown in its label or description: nothing to ask.
        if (SHOWN_FORMAT.test(label) || SHOWN_FORMAT.test(describedBy)) continue;
        // Its group (a fieldset, a form group) holds a hint given once for its
        // fields; else its row.
        // (A fieldset first: a date's Day, Month and Year are each a small
        // form group inside one, whose hint is the fieldset's.)
        const row = el.closest('fieldset') || el.closest('.govuk-form-group, .form-group') || el.closest('li, p, div') || el.parentElement;
        found.push({
            el,
            text: clip([label, describedBy, row ? row.innerText : ''].join(' '), 1000),
            facts: { label, describedBy: describedBy || null, placeholder: el.getAttribute('placeholder') || null, rowText: row ? clip(row.innerText, 400) : null, type, pattern, inputmode: inputmode || null, maxlength: maxLength, autocomplete: autocomplete || null, why },
        });
    }
    // The field's markup without any value in it (a value the page filled
    // in, or one typed).
    const htmlOf = (el) => { const c = el.cloneNode(false); if (c.hasAttribute('value')) c.setAttribute('value', '…'); return c.outerHTML.slice(0, 1500); };
    return found.slice(0, max).map((f) => ({ selector: selectorOf(f.el), html: htmlOf(f.el), text: f.text, facts: f.facts }));
}

// 1.3.1: lists made of text (lines or paragraphs that start with a marker)
// and grids of boxes laid out like a table, neither marked up as one. Runs in
// the page; reads only.
function visualStructureInPage(max) {
    const clip = (t, n = 200) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const selectorOf = (el) => {
        if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id);
        const parts = [];
        for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
            if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; }
            const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [];
            parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : ''));
        }
        return parts.join(' > ');
    };
    const MARKER = /^\s*([\u2022\u00b7\u25aa\u25cf\u25e6\u2023\u2043\u2013\u2014*>+-]|\d{1,2}[.)]|[a-z][.)]|\p{Extended_Pictographic})\s+\S/u;
    const SKIP = 'script, style, code, pre, nav, header, footer, ul, ol, dl, table, [role=list], [role=table], [role=grid], [role=navigation], [aria-hidden="true"], [hidden], form, select';
    const markupOf = (el) => [el.tagName.toLowerCase() + (el.getAttribute('role') ? '[role=' + el.getAttribute('role') + ']' : ''), ...[...el.children].slice(0, 4).map((c) => c.tagName.toLowerCase() + (c.getAttribute('role') ? '[role=' + c.getAttribute('role') + ']' : ''))].join(' > ');
    const found = [];
    const add = (el, facts, text) => { if (found.length < max && !found.some((f) => f.el.contains(el) || el.contains(f.el))) found.push({ el, facts: { ...facts, markup: markupOf(el) }, text }); };
    // Lines split by <br> in one element, two or more starting with a marker.
    for (const el of document.querySelectorAll('p, div, span, td, li, main, section, article')) {
        if (found.length >= max) break;
        if (!el.querySelector(':scope > br') || el.closest(SKIP) || !shown(el)) continue;
        const lines = String(el.innerText || '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
        const items = lines.filter((l) => MARKER.test(l));
        if (items.length >= 2 && items.length >= lines.length / 2) add(el, { kind: 'text-list', items: items.slice(0, 6).map((l) => clip(l, 120)) }, lines.join('\n'));
    }
    // Consecutive sibling blocks, two or more starting with a marker.
    for (const parent of document.querySelectorAll('body, main, section, article, div, td')) {
        if (found.length >= max) break;
        if (parent.closest(SKIP) || !shown(parent)) continue;
        let run = [];
        const flush = () => {
            if (run.length >= 2) add(run[0].parentElement === parent && run.length === parent.children.length ? parent : run[0], { kind: 'text-list', items: run.slice(0, 6).map((e) => clip(e.innerText, 120)), count: run.length }, run.map((e) => String(e.innerText).trim()).join('\n'));
            run = [];
        };
        for (const c of parent.children) {
            if (/^(P|DIV)$/.test(c.tagName) && !c.querySelector('br') && MARKER.test(String(c.innerText || '')) && String(c.innerText).length < 400) run.push(c); else flush();
        }
        flush();
    }
    // Grids: two or more rows of the same number (two or more) of short cells
    // whose left edges line up, not a table, list or form.
    for (const el of document.querySelectorAll('div, section')) {
        if (found.length >= max) break;
        if (el.closest(SKIP) || !shown(el)) continue;
        const rows = [...el.children].filter((r) => r.tagName === 'DIV' && shown(r));
        if (rows.length < 2 || rows.length !== el.children.length) continue;
        const cells = rows.map((r) => [...r.children].filter(shown));
        const n = cells[0].length;
        if (n < 2 || n > 8 || !cells.every((c) => c.length === n)) continue;
        // A cell that is or holds a control, an image or a block of text: a
        // form's rows (a radio and its label), cards or panels, not a table.
        const CONTROL = 'input, select, textarea, button, label, img, p, h1, h2, h3, h4, h5, h6';
        if (el.closest('fieldset') || cells.some((c) => c.some((x) => x.matches(CONTROL) || x.querySelector(CONTROL) || String(x.innerText).length > 80))) continue;
        const lefts = (c) => c.map((x) => Math.round(x.getBoundingClientRect().left));
        const first = lefts(cells[0]);
        if (!cells.every((c) => lefts(c).every((l, i) => Math.abs(l - first[i]) <= 3))) continue;
        add(el, { kind: 'grid', rows: cells.slice(0, 5).map((c) => c.map((x) => clip(x.innerText, 60))), rowCount: rows.length, columns: n }, cells.map((c) => c.map((x) => String(x.innerText).trim()).join(' ')).join('\n'));
    }
    return found.slice(0, max).map((f) => ({ selector: selectorOf(f.el), html: f.el.outerHTML.slice(0, 1500), text: f.text.slice(0, 1000), facts: f.facts }));
}

// Group 2: what a page offers to compare with the run's other pages, read
// once per page: its navigation blocks (their links, in order), and the
// links and image controls of its header, navigation and footer, by where
// they go. Runs in the page; reads only.
function pageFactsInPage() {
    const clip = (t, n = 80) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const selectorOf = (el) => {
        if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id);
        const parts = [];
        for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
            if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; }
            const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [];
            parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : ''));
        }
        return parts.join(' > ');
    };
    const where = (a) => { try { const u = new URL(a.href, location.href); if (!/^https?:$/.test(u.protocol)) return null; return u.origin + u.pathname.replace(/\/index\.html?$/, '/') + u.search; } catch { return null; } };
    const nameOf = (el) => clip(el.getAttribute('aria-label') || el.innerText || [...el.querySelectorAll('img[alt]')].map((i) => i.getAttribute('alt')).join(' ') || el.getAttribute('title') || '');
    const kindOf = (a) => (a.querySelector('img, svg') && !String(a.innerText || '').trim() ? 'image link' : a.tagName === 'BUTTON' ? 'button' : 'text link');
    const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const navs = [...document.querySelectorAll('nav, [role=navigation]')].filter(shown).slice(0, 8).map((n) => ({
        selector: selectorOf(n),
        label: clip(n.getAttribute('aria-label') || ''),
        links: [...n.querySelectorAll('a[href]')].map((a) => ({ href: where(a), name: nameOf(a) })).filter((l) => l.href && l.name).slice(0, 40),
        html: n.outerHTML.slice(0, 1500),
        text: clip(n.innerText, 1000),
    }));
    const seen = new Set();
    const components = [];
    for (const a of document.querySelectorAll('header a[href], nav a[href], footer a[href], [role=banner] a[href], [role=navigation] a[href], [role=contentinfo] a[href]')) {
        const href = where(a);
        const name = nameOf(a);
        if (!href || !name || !shown(a) || href === location.origin + location.pathname.replace(/\/index\.html?$/, '/') + location.search) continue;
        const key = href + '|' + kindOf(a);
        if (seen.has(key)) continue;
        seen.add(key);
        components.push({ selector: selectorOf(a), href, name, kind: kindOf(a), html: a.outerHTML.slice(0, 800) });
        if (components.length >= 120) break;
    }
    // Help mechanisms: by what they are, where they go, the region they are
    // in, in the page's order.
    const regionOf = (el) => { const r = el.closest('header, [role=banner], nav, [role=navigation], main, [role=main], aside, [role=complementary], footer, [role=contentinfo]'); if (!r) return 'body'; const t = r.getAttribute('role') || r.tagName.toLowerCase(); return { banner: 'header', navigation: 'nav', complementary: 'aside', contentinfo: 'footer' }[t] || t; };
    const helpKind = (a) => {
        const h = String(a.getAttribute('href') || '');
        const n = nameOf(a);
        if (/^tel:/i.test(h)) return 'phone';
        if (/^mailto:/i.test(h)) return 'e-mail';
        if (/\b(chat|live chat)\b/i.test(n)) return 'chat';
        if (/\b(faq|frequently asked)\b/i.test(n)) return 'faq';
        if (/\b(contact|get in touch|write to us|call us)\b/i.test(n)) return 'contact';
        if (/\b(help|support)\b/i.test(n)) return 'help';
        return null;
    };
    const help = [];
    for (const a of document.querySelectorAll('a[href], button')) {
        const kind = helpKind(a);
        if (!kind || !shown(a)) continue;
        help.push({ kind, name: nameOf(a), href: a.tagName === 'A' ? (where(a) || String(a.getAttribute('href'))) : null, region: regionOf(a), selector: selectorOf(a), html: a.outerHTML.slice(0, 600) });
        if (help.length >= 30) break;
    }
    return { url: location.href, navs, components, help };
}

/** The page's facts for group 2, or null. */
async function readPageFacts(page) {
    if (!page || typeof page.evaluate !== 'function') return null;
    try { return await page.evaluate(pageFactsInPage); } catch { return null; }
}

const same = (a, b) => String(a || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === String(b || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The places of a group 2 criterion on this page, from its facts and the
 * run's earlier pages' (`earlier`, oldest first): for 3.2.3 a navigation
 * block whose links shared with a block on an earlier page (half of them or
 * more) come in another order; for 3.2.4 a header, navigation or footer
 * link going where one of the same kind on an earlier page goes, named
 * differently. Each place names the earlier page it differs from.
 */
function comparePages(sc, facts, earlier, max = MAX_CANDIDATES) {
    if (!facts || !Array.isArray(earlier) || !earlier.length) return [];
    const out = [];
    if (sc === '3.2.3') {
        for (const nav of facts.navs || []) {
            const hrefs = nav.links.map((l) => l.href);
            for (const other of [...earlier].reverse()) {
                const match = (other.navs || []).map((o) => ({ o, shared: hrefs.filter((h, i) => hrefs.indexOf(h) === i && o.links.some((l) => l.href === h)) }))
                    .filter(({ o, shared }) => shared.length >= 2 && shared.length >= Math.min(hrefs.length, o.links.length) / 2)
                    .sort((a, b) => b.shared.length - a.shared.length)[0];
                if (!match) continue;
                const there = match.shared.slice().sort((a, b) => match.o.links.findIndex((l) => l.href === a) - match.o.links.findIndex((l) => l.href === b));
                if (match.shared.join('|') !== there.join('|')) {
                    const nameHere = (h) => (nav.links.find((l) => l.href === h) || {}).name;
                    const nameThere = (h) => (match.o.links.find((l) => l.href === h) || {}).name;
                    out.push({ selector: nav.selector, html: nav.html, text: nav.text, facts: { otherPage: other.url, here: nav.links.map((l) => l.name), there: match.o.links.map((l) => l.name), shared: match.shared.map(nameHere), sharedThere: there.map(nameThere) } });
                }
                break;
            }
            if (out.length >= max) break;
        }
    }
    if (sc === '3.2.4') {
        for (const c of facts.components || []) {
            for (const other of [...earlier].reverse()) {
                const o = (other.components || []).find((x) => x.href === c.href && x.kind === c.kind);
                if (!o) continue;
                if (!same(o.name, c.name)) {
                    // The other kinds going there on the earlier page, for context.
                    out.push({ selector: c.selector, html: c.html, text: c.name, facts: { href: c.href, here: c.name, there: o.name, kind: c.kind, otherPage: other.url, thereAlso: (other.components || []).filter((x) => x.href === c.href && x.kind !== c.kind).map((x) => x.kind + ': ' + x.name).slice(0, 3) } });
                }
                break;
            }
            if (out.length >= max) break;
        }
    }
    if (sc === '3.2.6') {
        const key = (h) => h.kind + '|' + (h.href || h.name.toLowerCase());
        const here = facts.help || [];
        for (const other of [...earlier].reverse()) {
            const there = other.help || [];
            const sharedKeys = [...new Set(here.map(key))].filter((k) => there.some((h) => key(h) === k));
            if (!sharedKeys.length) continue;
            const ah = sharedKeys.map((k) => here.find((h) => key(h) === k)).sort((x, y) => here.indexOf(x) - here.indexOf(y));
            const b = sharedKeys.map((k) => there.find((h) => key(h) === k)).sort((x, y) => there.indexOf(x) - there.indexOf(y));
            // The longest run of help in the same relative order on both pages;
            // what is outside it moved, as does what changed region.
            const A = ah.map(key);
            const B = b.map(key);
            const L = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
            for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
            const kept = new Set();
            for (let i = 0, j = 0; i < A.length && j < B.length;) { if (A[i] === B[j]) { kept.add(A[i]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
            for (const h of ah) {
                const o = b.find((x) => key(x) === key(h));
                const moved = o.region !== h.region || !kept.has(key(h));
                if (moved) out.push({ selector: h.selector, html: h.html, text: h.name, facts: { kind: h.kind, name: h.name, otherPage: other.url, here: ah.map((x) => x.name + ' (' + x.region + ')'), there: b.map((x) => x.name + ' (' + x.region + ')') } });
            }
            break;
        }
    }
    return out.slice(0, max);
}

// 2.4.5: the ways a page offers to reach the site's other pages; a place
// (the page's main) only when fewer than two are found. Runs in the page.
function multipleWaysInPage() {
    const clip = (t, n = 80) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const links = [...document.querySelectorAll('a[href]')].filter(shown);
    const named = (re) => links.some((a) => re.test(clip(a.innerText || a.getAttribute('aria-label'))));
    const ways = [];
    const navs = [...document.querySelectorAll('nav, [role=navigation]')].filter((n) => shown(n) && n.querySelectorAll('a[href]').length >= 3);
    if (navs.length) ways.push('navigation (' + navs.length + ')');
    // A menu made of a plain list of links to the site's pages, outside the
    // main content, counts as a navigation too.
    else if ([...document.querySelectorAll('ul, ol')].some((l) => shown(l) && !l.closest('main, [role=main], footer') && [...l.querySelectorAll('a[href]')].filter((a) => a.hostname === location.hostname).length >= 3)) ways.push('menu (a list of links)');
    if (document.querySelector('[role=search], search, input[type=search], form[action*="search" i], input[name="q"], input[name*="search" i], input[aria-label*="search" i], input[placeholder*="search" i]')) ways.push('search');
    if (named(/^(site ?map|sitemap)$/i)) ways.push('site map link');
    if (named(/\b(a ?(-|to) ?z|index)\b/i)) ways.push('index link');
    if (document.querySelector('[aria-label*="breadcrumb" i], .breadcrumb, .breadcrumbs, nav ol')) ways.push('breadcrumbs');
    if (document.querySelector('[aria-label*="contents" i], .toc, #toc')) ways.push('table of contents');
    if (ways.length >= 2) return [];
    const main = document.querySelector('main, [role=main]') || document.body;
    const h1 = document.querySelector('h1');
    return [{
        selector: main === document.body ? 'body' : (main.id ? '#' + CSS.escape(main.id) : 'main'),
        html: main.outerHTML.slice(0, 1200),
        text: clip((document.title || '') + ' ' + (h1 ? h1.innerText : ''), 400),
        facts: { ways, title: clip(document.title), h1: h1 ? clip(h1.innerText) : null, links: { count: links.length, sample: links.slice(0, 15).map((a) => clip(a.innerText || a.getAttribute('aria-label'), 40)).filter(Boolean) } },
    }];
}

/**
 * 1.4.13's places, from the hover walk: an element whose content on hover or
 * focus failed a measurement (not dismissable, not hoverable, not
 * persistent). Content that passed all three is not asked about.
 */
function hoverPlaces(walk, max = MAX_CANDIDATES) {
    const out = [];
    for (const t of (walk && walk.triggers) || []) {
        if (t.escapeHides && t.persistent && t.hoverable !== false) continue;
        out.push({
            selector: t.selector,
            html: t.html || '',
            text: [t.name, ...t.content.map((c) => c.text)].join(' ').slice(0, 1000),
            facts: { name: t.name, why: t.reasons, how: t.how, content: t.content, escapeHides: t.escapeHides, hoverable: t.hoverable, persistent: t.persistent },
        });
        if (out.length >= max) break;
    }
    return out;
}

/** 3.2.1's and 3.2.2's places, from the context walk: every action that changed something. */
function contextPlaces(walk, max = MAX_CANDIDATES) {
    return ((walk && walk.events) || []).slice(0, max).map((e) => ({
        selector: e.selector,
        html: '',
        text: e.name,
        facts: { name: e.name, kind: e.kind, changes: e.changes, ...(e.wouldLeave ? { wouldLeave: e.wouldLeave } : {}) },
    }));
}

/** 2.2.2's places, from the watch: each part of the page that changed by itself. */
function watchPlaces(watch, max = MAX_CANDIDATES) {
    return ((watch && watch.changed) || []).slice(0, max).map((c) => ({
        selector: c.selector,
        html: c.html,
        text: c.text,
        facts: { what: c.what, seconds: watch.seconds, changedCount: c.changedCount, controls: c.controls, pageControls: c.pageControls },
    }));
}

/** 3.3.1's and 3.3.3's places, from the submit walk: one per form that showed something. */
function submitPlaces(walk, max = MAX_CANDIDATES) {
    return ((walk && walk.forms) || []).slice(0, max).map((f) => ({
        selector: f.selector,
        html: f.html,
        text: f.fields.map((x) => x.name).join(' | ') + ' | ' + f.appeared.map((a) => a.text).join(' | '),
        facts: { fields: f.fields, appeared: f.appeared, focus: f.focus, ...(f.stopped ? { stopped: f.stopped } : {}) },
        ...(f.picture ? { picture: f.picture } : {}),
        ...(f.pictureNotSent ? { pictureNotSent: f.pictureNotSent } : {}),
    }));
}

/** 1.4.10's places, from the narrow walk; an overlap carries its picture at 320. */
function narrowPlaces(walk, max = MAX_CANDIDATES) {
    return ((walk && walk.places) || []).slice(0, max).map((p) => ({
        selector: p.selector,
        html: p.html,
        text: (p.texts || []).join(' | '),
        facts: { kind: p.kind, texts: p.texts, width: walk.width, ...(walk.view ? { view: walk.view } : {}) },
        ...(p.picture ? { picture: p.picture } : {}),
        ...(p.typed ? { pictureNotSent: 'it shows a value typed in a field' } : {}),
    }));
}

// 1.4.1: sibling items told apart by text colour alone. Runs in the page.
function useOfColourInPage(max) {
    const clip = (t, n = 80) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const rgb = (c) => (String(c).match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    const far = (a, b) => { const x = rgb(a); const y = rgb(b); return x.length === 3 && y.length === 3 && Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]) > 90; };
    const look = (cs) => [cs.fontWeight, cs.fontStyle, cs.textDecorationLine, cs.fontSize].join('|');
    const selectorOf = (el) => { if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); const parts = []; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) { if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; } const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : []; parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : '')); } return parts.join(' > '); };
    const legend = [...document.querySelectorAll('p, li, dt, dd, caption, figcaption, small, span')].map((e) => clip(e.innerText, 160)).filter((t) => t.split(' ').length >= 3 && /\b(red|green|blue|orange|yellow|grey|gray|purple|colou?r(ed|s)?|highlighted)\b/i.test(t)).slice(0, 6);
    const found = [];
    // A container whose items (list items, cells, short spans) differ in
    // colour from each other or from the base text, and in nothing else.
    for (const box of document.querySelectorAll('ul, ol, table, tbody, tr, p, div, dl, section')) {
        if (found.length >= max) break;
        if (box.closest('nav, header, footer, [aria-hidden="true"]') || !shown(box) || found.some((f) => f.el.contains(box) || box.contains(f.el))) continue;
        const base = getComputedStyle(box);
        const items = [...box.querySelectorAll(':scope > li, :scope > td, :scope > dd, :scope > span, :scope > strong, :scope > em, :scope > b, :scope > li > span, :scope > tr > td')]
            .filter((el) => shown(el) && !el.closest('a, button') && !el.querySelector('a, button, img, svg') && clip(el.innerText).length > 0 && clip(el.innerText).length <= 80);
        if (items.length < 2) continue;
        const coloured = items.filter((el) => { const cs = getComputedStyle(el); return far(cs.color, base.color) && look(cs) === look(base); });
        const colours = new Set(coloured.map((el) => getComputedStyle(el).color));
        if (!coloured.length || (colours.size < 2 && coloured.length === items.length)) continue;
        found.push({ el: box, items: items.slice(0, 8).map((el) => ({ text: clip(el.innerText, 60), colour: getComputedStyle(el).color })), base: base.color });
    }
    // Items told apart by their background, or form fields by their border
    // or background (an error shown only in red): some differ from the
    // others in that colour and in nothing else the lab can see.
    const opaque = (c) => { const m = String(c).match(/rgba\([^)]*,\s*([\d.]+)\)/); return !m || Number(m[1]) > 0.1; };
    const fieldLook = (cs) => [cs.fontWeight, cs.fontStyle, cs.fontSize].join('|');
    const groups = [];
    for (const box of document.querySelectorAll('form, fieldset')) {
        const fields = [...box.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]), select, textarea')].filter(shown);
        if (fields.length >= 2 && !found.some((f) => f.el.contains(box) || box.contains(f.el))) groups.push({ box, members: fields, kind: 'fields' });
    }
    // (Lists only: in tables, header rows and stripes differ by background.)
    for (const box of document.querySelectorAll('ul, ol, dl')) {
        if (box.closest('nav, header, footer, [aria-hidden="true"]') || !shown(box) || found.some((f) => f.el.contains(box) || box.contains(f.el)) || groups.some((g) => g.box.contains(box))) continue;
        const members = [...box.querySelectorAll(':scope > li, :scope > dd')].filter((el) => shown(el) && !el.querySelector('a, button, img, svg, input') && clip(el.innerText).length > 0 && clip(el.innerText).length <= 80);
        if (members.length >= 2) groups.push({ box, members, kind: 'items' });
    }
    for (const g of groups) {
        if (found.length >= max) break;
        const paint = (el) => { const cs = getComputedStyle(el); return { bg: opaque(cs.backgroundColor) ? cs.backgroundColor : 'none', border: g.kind === 'fields' && parseFloat(cs.borderTopWidth) > 0 ? cs.borderTopColor : 'none' }; };
        const ps = g.members.map(paint);
        const key = (p) => p.bg + '/' + p.border;
        const counts = new Map(); for (const p of ps) counts.set(key(p), (counts.get(key(p)) || 0) + 1);
        if (counts.size < 2) continue;
        const usual = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const norm = ps.find((p) => key(p) === usual);
        const odd = g.members.filter((el, i) => key(ps[i]) !== usual && ((ps[i].bg !== 'none' && norm.bg !== 'none' ? far(ps[i].bg, norm.bg) : ps[i].bg !== norm.bg) || (ps[i].border !== 'none' && norm.border !== 'none' && far(ps[i].border, norm.border))));
        if (!odd.length || odd.length === g.members.length) continue;
        const first = getComputedStyle(g.members[g.members.indexOf(odd[0])]);
        const plain = getComputedStyle(g.members.find((el, i) => key(ps[i]) === usual));
        if ((g.kind === 'fields' ? fieldLook : look)(first) !== (g.kind === 'fields' ? fieldLook : look)(plain)) continue;
        const labelOf = (el) => clip((el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute('aria-label') || el.name || el.innerText, 60);
        found.push({ el: g.box, items: g.members.slice(0, 8).map((el, i) => ({ text: labelOf(el), ...(ps[i].bg !== 'none' ? { background: ps[i].bg } : {}), ...(ps[i].border !== 'none' ? { border: ps[i].border } : {}) })), base: getComputedStyle(g.box).color, kind: g.kind });
    }
    return found.slice(0, max).map((f) => ({ selector: selectorOf(f.el), html: f.el.outerHTML.slice(0, 1500), text: clip(f.el.innerText, 1000) + ' ' + f.items.map((i) => i.text).join(' '), facts: { items: f.items, baseColour: f.base, legend, ...(f.kind ? { by: f.kind === 'fields' ? 'border or background of form fields' : 'background' } : { by: 'text colour' }) } }));
}

// 1.4.5: images that may show text: wide images (a strip of text), images
// whose text alternative reads as words, images inside links and buttons,
// and elements drawn by a CSS background image with their own text hidden
// (image replacement). Not logos, not icons, not what the engine asks about
// (image buttons, SVG drawn inline).
function imagesOfTextInPage(max) {
    const clip = (t, n = 160) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0; };
    const selectorOf = (el) => { if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); const parts = []; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) { if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; } const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : []; parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : '')); } return parts.join(' > '); };
    const fileOf = (url) => { try { const u = new URL(url, location.href); return u.protocol === 'data:' ? 'data:' : decodeURIComponent(u.pathname.split('/').pop() || '').slice(0, 80); } catch { return ''; } };
    const LOGO = /logo|brand|crest|emblem|wordmark/i;
    const PHOTO = /\b(photo|photograph|picture of|image of|portrait)\b/i;
    const words = (t) => clip(t).split(' ').filter((w) => /[a-z]{2,}/i.test(w)).length;
    const found = [];
    const add = (el, kind, alt, file, why) => {
        const r = el.getBoundingClientRect();
        // Not icons, not what is too small to hold a word.
        if (r.width < 40 || r.height < 14 || (r.width <= 48 && r.height <= 48)) return;
        if (LOGO.test([alt, file, el.className, el.id, el.parentElement && el.parentElement.className].join(' ')) || el.closest('[class*="logo" i], [id*="logo" i]')) return;
        found.push({ el, score: why.length, facts: { kind, alt: clip(alt), file, size: [Math.round(r.width), Math.round(r.height)], why } });
    };
    for (const img of document.querySelectorAll('img')) {
        if (!shown(img) || img.closest('[aria-hidden="true"], svg')) continue;
        const r = img.getBoundingClientRect();
        const alt = img.getAttribute('alt') || '';
        const why = [];
        if (r.width / r.height >= 3) why.push('wide');
        if (words(alt) >= 2 && !PHOTO.test(alt)) why.push('alt reads as words');
        if (img.closest('a[href], button') && !clip(img.closest('a[href], button').innerText)) why.push('the only content of a link or button');
        if (/\b(text|title|heading|banner|button|btn|header|quote|slogan|offer)\b/i.test(fileOf(img.currentSrc || img.src).replace(/[-_.]/g, ' '))) why.push('its file name');
        // A photograph (a JPEG) is asked about only when it is wide or its
        // name says text: one picked for its alt alone was a photo.
        const file = fileOf(img.currentSrc || img.src);
        if (/\.(jpe?g|webp)$/i.test(file) && !why.includes('wide') && !why.includes('its file name')) continue;
        if (why.length) add(img, 'img', alt, file, why);
    }
    for (const el of document.querySelectorAll('body *')) {
        if (found.length >= max * 4) break;
        if (/^(IMG|SVG|INPUT|VIDEO|CANVAS|IFRAME|HTML|BODY)$/i.test(el.tagName) || !shown(el) || el.closest('[aria-hidden="true"]')) continue;
        const cs = getComputedStyle(el);
        const m = /url\(["']?([^"')]+)["']?\)/.exec(cs.backgroundImage);
        if (!m) continue;
        // Its own text hidden: pushed off, made transparent, sized to nothing.
        const own = clip(el.innerText || el.getAttribute('aria-label') || el.getAttribute('title'));
        const hidden = parseFloat(cs.textIndent) <= -500 || cs.color === 'transparent' || /rgba\([^)]*,\s*0\)/.test(cs.color) || parseFloat(cs.fontSize) === 0 || (!clip(el.innerText) && own);
        if (!hidden || !own) continue;
        add(el, 'background', own, fileOf(m[1]), ['its own text hidden over a background image']);
    }
    found.sort((a, b) => b.score - a.score);
    return found.filter((f, i) => !found.slice(0, i).some((o) => o.el.contains(f.el) || f.el.contains(o.el))).slice(0, max)
        .map((f) => ({ selector: selectorOf(f.el), html: f.el.outerHTML.slice(0, 800), text: f.facts.alt, facts: f.facts }));
}

// 3.1.4: abbreviations in capitals that the page expands nowhere. Runs in
// the page.
function abbreviationsInPage(max) {
    const clip = (t, n = 200) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const selectorOf = (el) => { if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); const parts = []; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) { if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; } const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : []; parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : '')); } return parts.join(' > '); };
    if (!document.body) return [];
    const text = String(document.body.innerText || '');
    const words = text.split(/[^A-Za-z0-9&\u00C0-\u024F]+/).filter(Boolean);
    const SKIP = new Set(['of', 'and', 'the', 'for', 'on', 'in', 'to', 'a', 'an', '&', 'de', 'la', 'des', 'du', 'y']);
    // Words whose initials spell it, stop words allowed between.
    const spelled = (abbr) => {
        const letters = abbr.replace(/[^A-Za-z]/g, '').toLowerCase();
        if (letters.length < 2) return false;
        for (let i = 0; i < words.length; i++) {
            if (words[i][0].toLowerCase() !== letters[0] || words[i].toUpperCase() === words[i] && words[i].length > 1) continue;
            let k = 1; let j = i + 1;
            while (k < letters.length && j < words.length && j - i < letters.length * 2 + 2) {
                const w = words[j].toLowerCase();
                if (w[0] === letters[k]) { k++; j++; } else if (SKIP.has(w)) j++; else break;
            }
            if (k === letters.length) return true;
        }
        return false;
    };
    const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const lowerText = text.replace(/[A-Z]{2,}/g, ' ');
    // (A titled WAI-AGE expands WAI too: its parts count.)
    const titled = new Set([...document.querySelectorAll('abbr[title], acronym[title]')].flatMap((e) => { const t = clip(e.textContent).replace(/s$/, ''); return [t, ...t.split(/[-\s]+/)]; }));
    const first = new Map(); const count = new Map();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest('script, style, noscript, code, pre, kbd, samp, var, abbr[title], acronym[title], [aria-hidden="true"], svg')) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
        const t = n.nodeValue;
        // Text all in capitals (a shouted heading) is not read for them, nor
        // codes (CNS-0540615) or names with a dot (GOV.UK).
        if ((t.match(/\b[A-Z]{2,}\b/g) || []).length >= 3 && t.toUpperCase() === t) continue;
        // A block set all in capitals is not read for them either.
        const block = el.closest('p, li, td, th, dd, dt, h1, h2, h3, h4, h5, h6, figcaption, caption, label, blockquote') || el;
        const own = String(block.innerText || '');
        if (own.split(/\s+/).length >= 3 && own.toUpperCase() === own && /[A-Z]{2}/.test(own)) continue;
        for (const m of t.matchAll(/(^|[^A-Za-z0-9.\/-])([A-Z][A-Z0-9&]{1,7})s?(?![A-Za-z0-9\/]|-\d|\.[A-Za-z]|\s\d+\s\d)/g)) {
            // A version or a technique's number is the same abbreviation
            // (HTML5, ARIA19).
            const a = m[2].replace(/(?<=[A-Z]{2})\d+$/, '');
            if ((a.match(/[A-Z]/g) || []).length < 2 || /^[IVXLCDM]+$/.test(a) || /\d/.test(a) || /^(.)\1+$/.test(a) || a === 'OK') continue;
            // A word set in capitals (CONTACT, NOTE): the page uses it in
            // lower case too, or it is long and reads as a word.
            if (new RegExp('(^|[\\s(“"‘\'])' + a.toLowerCase() + '([\\s.,;:!?)”"’\']|$)').test(lowerText) || (a.length >= 6 && (a.match(/[AEIOU]/g) || []).length >= 2)) continue;
            count.set(a, (count.get(a) || 0) + 1);
            if (!first.has(a)) first.set(a, el.closest('p, li, td, th, dd, dt, h1, h2, h3, h4, h5, h6, figcaption, caption, label, blockquote, a, button') || el);
        }
    }
    const out = [];
    for (const [a, el] of first) {
        if (out.length >= max) break;
        if (titled.has(a)) continue;
        if (new RegExp('\\(\\s*' + esc(a) + 's?\\s*\\)').test(text) || new RegExp(esc(a) + 's?\\s*\\((?!\\s*' + esc(a) + ')[^)]{4,80}\\)').test(text)) continue;
        if (spelled(a)) continue;
        const uses = [...new Set((text.match(new RegExp('[^.!?\\n]{0,80}\\b' + esc(a) + '\\b[^.!?\\n]{0,80}', 'g')) || []).map((u) => clip(u, 160)))].slice(0, 3);
        out.push({ selector: selectorOf(el), html: el.outerHTML.slice(0, 1000), text: clip(el.innerText, 1000), facts: { abbr: a, count: count.get(a), uses } });
    }
    return out;
}

// 3.1.3: idioms and figurative jargon from a list, with no definition by
// them. Runs in the page. (Technical jargon needs a dictionary: not here.)
function unusualWordsInPage(max) {
    const clip = (t, n = 200) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const selectorOf = (el) => { if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); const parts = []; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) { if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; } const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : []; parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : '')); } return parts.join(' > '); };
    const lang = String(document.documentElement.getAttribute('lang') || 'en').toLowerCase();
    if (!lang.startsWith('en') || !document.body) return [];
    const PHRASES = ['piece of cake', 'under the weather', 'bite the bullet', 'kick the bucket', 'break a leg', 'ballpark figure', 'in a nutshell', 'hit the ground running', 'low-hanging fruit', 'touch base', 'circle back', 'move the needle', 'think outside the box', 'on the same page', 'in the loop', 'out of the loop', 'level playing field', 'raise the bar', 'the elephant in the room', 'cut corners', 'cost an arm and a leg', 'once in a blue moon', 'pull your leg', 'spill the beans', 'let the cat out of the bag', 'hit the nail on the head', 'barking up the wrong tree', 'beat around the bush', 'by the skin of', 'call it a day', 'get the ball rolling', 'go the extra mile', 'jump on the bandwagon', 'keep an eye on', 'on the ball', 'up in the air', 'back to square one', 'back to the drawing board', 'a drop in the ocean', 'the last straw', 'rule of thumb', 'red tape', 'red herring', 'silver bullet', 'deep dive', 'drill down', 'boil the ocean', 'move the goalposts', 'push the envelope', 'game changer', 'win-win', 'quick win', 'heavy lifting', 'bandwidth', 'going forward', 'leverage', 'synergy', 'paradigm shift', 'blue-sky thinking', 'run it up the flagpole', 'ducks in a row', 'joined-up', 'ring-fenced', 'ring fencing', 'tackle', 'dialogue', 'drive', 'empower', 'foster', 'streamline', 'robust', 'deliver', 'key'];
    // The figurative ones that are also plain words are asked about only in
    // the sense the guides warn of ("key" as an adjective before a noun,
    // "drive" as a verb of change, "deliver" with an abstract object).
    const SENSE = { key: /\bkey\s+(issue|issues|priority|priorities|stakeholder|stakeholders|driver|drivers|outcome|outcomes|area|areas|theme|themes|objective|objectives|message|messages|player|players)\b/i, drive: /\bdriv(e|es|ing)\s+(change|growth|improvement|improvements|innovation|forward|efficiency|value|performance)\b/i, deliver: /\bdeliver(s|ed|ing)?\s+(on|value|outcomes|improvements|change|services|results|benefits)\b/i, tackle: /\btackl(e|es|ed|ing)\s+(the\s+)?(issue|issues|problem|problems|barriers|inequality|challenges)\b/i, dialogue: /\b(enter|open|have)\s+(a|into|in)?\s*dialogue\b/i, foster: /\bfoster(s|ed|ing)?\s+(a|an)?\s*(culture|environment|collaboration|innovation|relationships)\b/i, leverage: /\bleverag(e|es|ed|ing)\b/i, bandwidth: /\b(the|no|have|has)\s+bandwidth\s+(to|for)\b/i, robust: /\brobust\s+(approach|process|framework|evidence|plan|system)\b/i, empower: /\bempower/i, streamline: /\bstreamlin/i };
    const out = []; const seen = new Set();
    const blocks = [...document.body.querySelectorAll('p, li, td, dd, blockquote, figcaption, h1, h2, h3, h4, h5, h6')].filter((el) => { if (el.closest('nav, footer, script, style, code, pre, [aria-hidden="true"]')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    const text = String(document.body.innerText || '');
    for (const el of blocks) {
        if (out.length >= max) break;
        const t = clip(el.innerText, 2000);
        if (!t || [...el.children].some((c) => blocks.includes(c))) continue;
        for (const p of PHRASES) {
            if (seen.has(p)) continue;
            const m = SENSE[p] ? SENSE[p].exec(t) : new RegExp('\\b' + p.replace(/[-]/g, '[- ]') + '\\b', 'i').exec(t);
            if (!m) continue;
            // Defined beside it: a dfn, "means", "is when", a glossary link.
            const after = t.slice(m.index, m.index + m[0].length + 40).toLowerCase();
            if (el.querySelector('dfn') || /\b(means|meaning|is when|refers to|that is,)\b/.test(after) || [...el.querySelectorAll('a')].some((a) => /glossary|definition/i.test(a.innerText + ' ' + a.getAttribute('href')))) continue;
            seen.add(p);
            const phrase = m[0];
            const uses = [...new Set((text.match(new RegExp('[^.!?\\n]{0,80}' + phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^.!?\\n]{0,80}', 'gi')) || []).map((u) => clip(u, 160)))].slice(0, 3);
            out.push({ selector: selectorOf(el), html: el.outerHTML.slice(0, 1000), text: t.slice(0, 1000), facts: { phrase, uses } });
            if (out.length >= max) break;
        }
    }
    return out;
}

// 2.4.10: long runs of text in the main content with no heading among them.
// Runs in the page.
function sectionHeadingsInPage(max) {
    const clip = (t, n = 200) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const selectorOf = (el) => { if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); const parts = []; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) { if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; } const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : []; parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : '')); } return parts.join(' > '); };
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const root = document.querySelector('main, [role=main]') || document.body;
    if (!root) return [];
    const HEAD = 'h1, h2, h3, h4, h5, h6, [role=heading]';
    // The page's blocks of text and its headings, in reading order.
    // (A list counts as one block: its items are alike.)
    const items = [...root.querySelectorAll(HEAD + ', p, ul, ol, blockquote, dd')]
        .filter((el) => shown(el) && !el.closest('nav, header, footer, aside, form, table, pre, code, [aria-hidden="true"]') && (el.matches(HEAD) || (!el.parentElement.closest('p, ul, ol, blockquote, dd') && clip(el.innerText).length >= 40)));
    const runs = []; let run = []; let before = null;
    const flush = () => { if (run.length) runs.push({ run, before }); run = []; };
    for (const el of items) {
        if (el.matches(HEAD)) { flush(); before = clip(el.innerText, 120); continue; }
        run.push(el);
    }
    flush();
    const out = [];
    for (const { run: r, before: h } of runs) {
        if (out.length >= max) break;
        const texts = r.map((el) => clip(el.innerText, 5000));
        const words = texts.join(' ').split(' ').filter(Boolean).length;
        if (!((r.length >= 6 && words >= 200) || words >= 400)) continue;
        // The smallest element holding the whole run, else its first block.
        let box = r[0].parentElement;
        while (box && box !== root.parentElement && !r.every((el) => box.contains(el))) box = box.parentElement;
        const holder = box && box.querySelectorAll(HEAD).length === 0 ? box : r[0];
        out.push({ selector: selectorOf(holder), html: holder.outerHTML.slice(0, 1200), text: texts.join(' ').slice(0, 6000), facts: { blocks: r.length, words, headingBefore: h, starts: texts.map((t) => t.split(' ').slice(0, 10).join(' ')).slice(0, 20) } });
    }
    return out;
}

// 3.1.5: the main text's reading grade (Flesch-Kincaid), English only.
// Runs in the page. One place: the main content.
function readingLevelInPage() {
    const clip = (t, n = 200) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const selectorOf = (el) => { if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); const parts = []; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) { if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; } const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : []; parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : '')); } return parts.join(' > '); };
    const lang = String(document.documentElement.getAttribute('lang') || 'en').toLowerCase();
    if (!lang.startsWith('en') || !document.body) return [];
    const root = document.querySelector('main, [role=main]') || document.body;
    // Running text only: paragraphs, items and quotes, not navigation,
    // code, forms or tables.
    // (Not figures and examples: their captions and samples are not prose.)
    const blocks = [...root.querySelectorAll('p, li, blockquote, dd')].filter((el) => { if (el.closest('nav, header, footer, aside, form, table, pre, code, figure, figcaption, details, [class*="example" i], [role=img], [aria-hidden="true"]') || el.parentElement.closest('p, li, blockquote, dd')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    // Each block ends a sentence (a list item with no full stop is not
    // joined to the next one into one long sentence).
    const text = blocks.map((el) => clip(el.innerText, 5000)).filter((t) => t.split(' ').length >= 6).map((t) => t.replace(/[:;]\s*$/, '.')).map((t) => (/[.!?]["”’)]?$/.test(t) ? t : t + '.')).join(' ');
    const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/).map((t) => t.trim()).filter((t) => t.split(' ').length >= 3);
    const words = text.split(/\s+/).map((w) => w.replace(/[^A-Za-z'-]/g, '')).filter((w) => /[a-z]/i.test(w));
    if (words.length < 100 || sentences.length < 3) return [];
    const syllables = (w) => { const v = w.toLowerCase().replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g); return Math.max(1, v ? v.length : 1); };
    const syl = words.reduce((n, w) => n + syllables(w), 0);
    const grade = 0.39 * (words.length / sentences.length) + 11.8 * (syl / words.length) - 15.59;
    if (grade < 12) return [];
    const simpler = [...document.querySelectorAll('a[href]')].map((a) => clip(a.innerText, 80)).filter((t) => /\b(summary|easy read|plain (english|language)|simple|simpler|in brief|at a glance|overview|key points)\b/i.test(t)).slice(0, 5);
    const hardest = [...sentences].sort((a, b) => b.split(' ').length - a.split(' ').length).slice(0, 3).map((t) => clip(t, 400));
    return [{ selector: selectorOf(root), html: root.outerHTML.slice(0, 400), text: text.slice(0, 20000), facts: { grade: Math.round(grade * 10) / 10, words: words.length, sentences: sentences.length, wordsPerSentence: Math.round(words.length / sentences.length * 10) / 10, longWords: Math.round(words.filter((w) => syllables(w) >= 3).length / words.length * 100) + '%', hardest, simpler } }];
}

// 3.1.6: heteronyms (spelled alike, said differently) from a list, English
// only, leaving out the commonest whose context nearly always settles them.
// Runs in the page.
function pronunciationInPage(max) {
    const clip = (t, n = 200) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const selectorOf = (el) => { if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); const parts = []; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) { if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; } const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : []; parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : '')); } return parts.join(' > '); };
    const lang = String(document.documentElement.getAttribute('lang') || 'en').toLowerCase();
    if (!lang.startsWith('en') || !document.body) return [];
    const WORDS = { wind: 'moving air (wind) / to turn (wynd)', tear: 'a drop from the eye (teer) / to rip (tair)', bass: 'low sound (base) / a fish (bass)', bow: 'to bend (bough) / a knot, a weapon (boh)', sow: 'to plant seeds (soh) / a female pig (sou)', sewer: 'a drain (soo-er) / one who sews (soh-er)', wound: 'an injury (woond) / wrapped round (wownd)', dove: 'a bird (duv) / dived (dohv)', moped: 'a motorbike (moh-ped) / was gloomy (mohpt)', desert: 'dry land (DEZ-ert) / to abandon (di-ZERT)', buffet: 'a meal (BUH-fay) / to strike (BUF-it)', polish: 'to shine (POL-ish) / from Poland (POH-lish)', unionized: 'in a union (YOON-yun-ized) / not ionized (un-EYE-on-ized)' };
    const out = []; const seen = new Set();
    for (const el of document.body.querySelectorAll('p, li, td, dd, blockquote, figcaption, h1, h2, h3, h4, h5, h6')) {
        if (out.length >= max) break;
        if (el.closest('nav, footer, code, pre, script, style, [aria-hidden="true"]') || [...el.children].some((c) => c.matches('p, li, td, dd, blockquote'))) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const t = clip(el.innerText, 2000);
        for (const m of t.matchAll(/\b([A-Za-z]+)\b/g)) {
            const w = m[1];
            // Polish only with a capital (the nationality); the others in
            // any case. Given its pronunciation beside it: left out.
            const key = w === 'Polish' ? 'polish' : w.toLowerCase();
            if (!WORDS[key] || (key === 'polish' && w !== 'Polish') || seen.has(key)) continue;
            if (/^\s*[(\/\[]/.test(t.slice(m.index + w.length, m.index + w.length + 3)) || el.querySelector('ruby')) continue;
            seen.add(key);
            const sentence = (t.match(new RegExp('[^.!?]*\\b' + w + '\\b[^.!?]*[.!?]?')) || [t])[0].trim();
            out.push({ selector: selectorOf(el), html: el.outerHTML.slice(0, 1000), text: t.slice(0, 1000), facts: { word: w, senses: WORDS[key], sentence: clip(sentence, 300) } });
            if (out.length >= max) break;
        }
    }
    return out;
}

const FINDERS = { '3.1.6': pronunciationInPage, '3.1.5': readingLevelInPage, '2.4.10': sectionHeadingsInPage, '3.1.3': unusualWordsInPage, '3.1.4': abbreviationsInPage, '1.4.5': imagesOfTextInPage, '1.4.1': useOfColourInPage, '3.1.2': languageOfPartsInPage, '1.3.3': sensoryCharacteristicsInPage, '3.3.2': formatInstructionsInPage, '1.3.1': visualStructureInPage, '2.4.5': multipleWaysInPage };

/** The places a criterion's finder picks on the page; [] when it cannot run. */
async function findCandidates(page, sc, max = MAX_CANDIDATES) {
    const finder = FINDERS[sc];
    if (!finder || !page || typeof page.evaluate !== 'function') return [];
    try {
        const found = finder.length ? await page.evaluate(finder, max) : await page.evaluate(finder);
        return Array.isArray(found) ? found : [];
    } catch {
        return [];
    }
}

const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * A place's status from the AI's answer: `raised` only for a sure "fail"
 * whose quote is in the element's text; a sure "pass" is `not-raised`;
 * anything else `unresolved`.
 */
function statusOf(ai, text, entry = null) {
    if (!ai || ai.provenance !== 'ai-supported') return 'unresolved';
    if (ai.verdict === 'pass') return 'not-raised';
    if (ai.verdict !== 'fail') return 'unresolved';
    // (A quote copied from evidence that was shortened ends with an ellipsis.)
    const q = squash(ai.quote).replace(/\s*(…|\.\.\.)$/, '');
    // Words read from a picture are not in the page's text: a fail counts
    // only when the picture was sent, with the words it shows.
    if (entry && entry.quoteFromPicture) return ai.pictureSent && q.length >= 2 ? 'raised' : 'unresolved';
    return q.length >= 2 && squash(text).includes(q) ? 'raised' : 'quote-not-found';
}

module.exports = { submitPlaces, pronunciationInPage, readingLevelInPage, sectionHeadingsInPage, unusualWordsInPage, abbreviationsInPage, GROUP_AAA_READING, narrowPlaces, GROUP_SEEING, useOfColourInPage, imagesOfTextInPage, GROUP_MEASURE, hoverPlaces, contextPlaces, watchPlaces, GROUP_PAGES, MAX_PAGES_KEPT, readPageFacts, comparePages, pageFactsInPage, RAISE, GROUP_READING, MAX_CANDIDATES, raiseCriteriaOf, entryOf, findCandidates, statusOf, languageOfPartsInPage, sensoryCharacteristicsInPage, formatInstructionsInPage, visualStructureInPage, multipleWaysInPage };
