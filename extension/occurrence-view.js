'use strict';

// A finding's elements (its occurrences), the parts each is shown with, in
// the lab (its results and their "View details" dialog, and the report a
// run exports) and in the extension (a card's elements): the impact this
// element has and why, which way a question leans and how to check it, why
// it is undecided, how to fix it, what the engine measured, where it is
// (an iframe, a shadow tree) and its picture. Each page lays the parts out
// as it shows an element; their looks are in occurrence.css, beside it.
//
// Words go through the page's translations (ui-i18n.js sets
// globalThis.A11Y_I18N, as the extension does) and otherwise read in
// English (ui-i18n.js's fallback, as in the lab). An occurrence here is the
// node the pages build from a canonical occurrence: { target, html,
// failureSummary, hint, lang, uncertainty, lean, howToCheck, details,
// severity, ruleSeverity, severityBasis, shadowHostSelectors, frameUrl,
// frameSelectors, elementScreenshot, elementStateScreenshots, contexts }.

// A global in the page (a script, or the lab's modules importing it) and in
// Node too, where the lab's modules import it as its pages do.
(function (root, factory) {
    const node = typeof module === 'object' && module && module.exports;
    const api = factory(node ? () => require('./ui-i18n.js') : () => root.A11Y_UI_I18N);
    if (node) module.exports = api;
    root.A11Y_OCCURRENCE_VIEW = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (uiI18n) {

    // ---- Words ---------------------------------------------------------

    // msg() marks a word kept in a table, translated where it is shown.
    const msg = (key) => key;
    function i18n() {
        const g = typeof globalThis !== 'undefined' ? globalThis : {};
        if (g.A11Y_I18N && typeof g.A11Y_I18N.t === 'function') return g.A11Y_I18N;
        const mod = uiI18n();
        return mod && mod.fallback ? mod.fallback : null;
    }
    function t(key, values) {
        const ui = i18n();
        return ui ? ui.t(key, values) : String(key);
    }

    const escapeHtml = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const escapeAttr = escapeHtml;
    const text = (v) => (typeof v === 'string' ? v.trim() : '');

    // Engine text written in another language than the page around it gets
    // its own lang, so a screen reader pronounces it correctly. English, the
    // page's language, needs none.
    function langAttr(lang) {
        const l = text(lang);
        return l && l.toLowerCase() !== 'en' && /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(l) ? ' lang="' + l + '"' : '';
    }
    function withLang(html, lang) {
        const attr = langAttr(lang);
        return attr ? '<span' + attr + '>' + html + '</span>' : html;
    }

    // ---- The element's impact ------------------------------------------

    const SEVERITY_RANK = { minor: 1, moderate: 2, serious: 3, critical: 4 };
    const SEVERITY_WORDS = { critical: msg('Critical'), serious: msg('Serious'), moderate: msg('Moderate'), minor: msg('Minor') };
    const severityWord = (s, say = t) => say(SEVERITY_WORDS[s]);

    /**
     * An occurrence's own impact, as core 1.20 grades each element of a rule
     * that grades them: { severity, ruleSeverity?, severityBasis? }, or null
     * where it has none (an older core, a rule that does not grade). The
     * finding's impact is the highest of its elements'.
     */
    function severityOf(occ) {
        const severity = occ && SEVERITY_RANK[occ.severity] ? occ.severity : null;
        if (!severity) return null;
        const out = { severity };
        if (SEVERITY_RANK[occ.ruleSeverity] && occ.ruleSeverity !== severity) out.ruleSeverity = occ.ruleSeverity;
        const basis = occ.severityBasis;
        if (basis && typeof basis === 'object' && text(basis.key)) {
            out.severityBasis = { key: text(basis.key), ...(text(basis.why) ? { why: text(basis.why) } : {}) };
        }
        return out;
    }

    /**
     * The element's impact as a chip, beside its name: "Serious". A page
     * writing a file in another language than its own passes its translator
     * (`t`) and the chip's class (`className`, its own pill's).
     */
    function severityChipHtml(n, { t: say = t, className = '' } = {}) {
        const s = severityOf(n);
        if (!s) return '';
        return '<span class="' + escapeAttr(className || 'occ-severity occ-severity--' + s.severity) + '">' +
            '<span class="visually-hidden">' + escapeHtml(say(msg('Impact:'))) + ' </span>' + escapeHtml(severityWord(s.severity, say)) + '</span>';
    }

    /**
     * Why the element has its impact, in the rule's words. Where the
     * profile gave the rule another impact, the element shows the profile's
     * and this says so, and what the rule rates the element, which its
     * reason explains. `t` as for the chip.
     */
    function buildSeverityHtml(n, { t: say = t } = {}) {
        const s = severityOf(n);
        if (!s) return '';
        const why = s.severityBasis && s.severityBasis.why ? withLang(escapeHtml(s.severityBasis.why), n.lang) : '';
        if (s.ruleSeverity) {
            return '<div class="node-detail node-severity"><strong>' + escapeHtml(say(msg('Impact set by the profile:'))) + '</strong> ' +
                escapeHtml(severityWord(s.severity, say)) + '. ' +
                escapeHtml(say(msg('The rule rates this element {severity}'), { severity: severityWord(s.ruleSeverity, say).toLowerCase() })) +
                (why ? ': ' + why : '.') + '</div>';
        }
        return why ? '<div class="node-detail node-severity"><strong>' + escapeHtml(say(msg('Why this impact:'))) + '</strong> ' + why + '</div>' : '';
    }

    // ---- Questions: their lean, why they are open, how to check ---------

    // Plain wording for the engine's reasons a question was left open. An
    // unknown code still shows, just without the explanation.
    const UNCERTAINTY_LABELS = {
        'not-computable': msg('The engine could not read what it needed to measure this here.'),
        'runtime-dependent': msg('Script decides this at runtime, so the markup alone cannot settle it.'),
        'spec-only': msg('The markup breaks the specification, but the name, role and value still come through.'),
        'equivalence-unknown': msg('These may or may not do the same job; the page does not make it clear.'),
        'judgement-required': msg('This needs a person to decide.'),
        'out-of-scope': msg('Real, but outside the WCAG version this scan targets.')
    };

    // The review group of a question, as core's own report groups them:
    // its lean points to a failure, to a pass, or nowhere.
    function reviewGroupOfNode(n) {
        const toward = n && n.lean ? n.lean.toward : null;
        return toward === 'fail' ? 'leanFail' : toward === 'pass' ? 'leanPass' : 'open';
    }
    const REVIEW_GROUP_WORDS = { leanFail: msg('Likely fails'), leanPass: msg('Likely passes'), open: msg('Needs a person') };
    // As a badge, inside a sentence's flow: in lower case where a language has it.
    const LEAN_BADGE_WORDS = { leanFail: msg('likely fails'), leanPass: msg('likely passes') };
    // Likely failures first, then likely passes, then the open questions.
    const REVIEW_GROUP_RANK = { leanFail: 0, leanPass: 1, open: 2 };

    function leanBadgeHtml(group) {
        if (group !== 'leanFail' && group !== 'leanPass') return '';
        return '<span class="lean-badge lean-badge-' + (group === 'leanFail' ? 'fail' : 'pass') + '">' +
            escapeHtml(t(LEAN_BADGE_WORDS[group])) + '</span>';
    }

    // "right in 9 of 10 known cases": how often a lean of its kind agreed
    // with the W3C ACT test cases, once core counted it on enough of them.
    function leanMeasuredText(lean) {
        const m = lean && lean.measured;
        return m && Number.isInteger(m.agreed) && Number.isInteger(m.cases) && m.cases > 0
            ? t('right in {agreed} of {cases} known cases', { agreed: m.agreed, cases: m.cases })
            : '';
    }

    // Which way a question leans and why, with what could make that wrong.
    function buildLeanHtml(n) {
        const lean = n && n.lean;
        if (!lean) return '';
        const group = reviewGroupOfNode(n);
        const why = text(lean.why);
        const caution = text(lean.caution);
        const measured = leanMeasuredText(lean);
        return '<div class="node-detail node-lean node-lean-' + (group === 'leanFail' ? 'fail' : 'pass') + '">' +
            '<strong>' + escapeHtml(t(REVIEW_GROUP_WORDS[group])) + ':</strong> ' +
            (why ? withLang(escapeHtml(why), n.lang) : '') +
            (measured ? ' <span class="node-lean-measured">(' + escapeHtml(measured) + ')</span>' : '') +
            (caution ? '<br><strong>' + escapeHtml(t('Caution:')) + '</strong> ' + withLang(escapeHtml(caution), n.lang) : '') +
            '</div>';
    }

    // The steps that answer a question, and what a person sees if it passes
    // and if it fails, collapsed behind "How to check (3 steps)": they are
    // the same for every question of a rule and reason, and long. `forAll`
    // says, in the summary, that they stand for every instance listed.
    function buildHowToCheckHtml(h, { lang = '', forAll = false } = {}) {
        if (!h) return '';
        const steps = (Array.isArray(h.steps) ? h.steps : []).map(text).filter(Boolean);
        const passWhen = text(h.passWhen);
        const failWhen = text(h.failWhen);
        if (!steps.length && !passWhen && !failWhen) return '';
        const summary = steps.length
            ? (forAll
                ? t('How to check ({count, plural, one {# step} other {# steps}}), for every instance', { count: steps.length })
                : t('How to check ({count, plural, one {# step} other {# steps}})', { count: steps.length }))
            : (forAll ? t('How to check, for every instance') : t('How to check'));
        return '<div class="node-detail node-how-to-check"><details>' +
            '<summary>' + escapeHtml(summary) + '</summary>' +
            '<div' + langAttr(lang) + '>' +
            (steps.length ? '<ol>' + steps.map((x) => '<li>' + escapeHtml(x) + '</li>').join('') + '</ol>' : '') +
            (passWhen ? '<p><strong>' + escapeHtml(t('Passes when:')) + '</strong> ' + escapeHtml(passWhen) + '</p>' : '') +
            (failWhen ? '<p><strong>' + escapeHtml(t('Fails when:')) + '</strong> ' + escapeHtml(failWhen) + '</p>' : '') +
            '</div></details></div>';
    }

    // The steps every listed question shares, when they all have the same:
    // shown once, above the instances, instead of under each. Null otherwise.
    function sharedHowToCheck(nodes) {
        const list = Array.isArray(nodes) ? nodes : [];
        if (list.length < 2 || !list.every((n) => n && n.howToCheck)) return null;
        const key = JSON.stringify(list[0].howToCheck);
        return list.every((n) => JSON.stringify(n.howToCheck) === key) ? list[0].howToCheck : null;
    }

    /**
     * What to make of an element, after what is wrong with it: its impact
     * and why, which way a question leans, why it is open and how to check
     * it (unless `stepsShown` above all of them), and how to fix it.
     */
    function buildOccurrenceGuidanceHtml(n, { stepsShown = false } = {}) {
        const hint = text(n && n.hint);
        const u = n && n.uncertainty && typeof n.uncertainty === 'object' ? n.uncertainty : null;
        const code = u ? text(u.code) : '';
        const needed = u ? text(u.needed) : '';

        let out = buildSeverityHtml(n) + buildLeanHtml(n);
        if (code) {
            const why = UNCERTAINTY_LABELS[code] || '';
            out += '<div class="node-detail node-uncertainty"><strong>' + escapeHtml(t('Why it is undecided:')) + '</strong> ' +
                (why ? escapeHtml(t(why)) + ' ' : '') + '<code>' + escapeHtml(code) + '</code>' +
                (needed ? '<br><strong>' + escapeHtml(t('To settle it:')) + '</strong> ' + withLang(escapeHtml(needed), n.lang) : '') +
                '</div>';
        }
        if (!stepsShown) out += buildHowToCheckHtml(n && n.howToCheck, { lang: n && n.lang });
        if (hint) {
            out += '<div class="node-detail node-hint"><strong>' + escapeHtml(t('How to fix:')) + '</strong> ' + withLang(escapeHtml(hint), n.lang) + '</div>';
        }
        return out;
    }

    // ---- What the engine found, and where the element is ----------------

    // "contrastRatio" -> "Contrast ratio": the engine's field names, read as words.
    function detailLabel(key) {
        const words = String(key).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
        return words.charAt(0).toUpperCase() + words.slice(1);
    }
    function detailValue(v) {
        if (Array.isArray(v)) return v.map(detailValue).join(', ');
        if (typeof v === 'boolean') return v ? t('yes') : t('no');
        if (typeof v === 'number') return String(Math.round(v * 100) / 100);
        return String(v);
    }

    // What the rule measured or resolved for this element (data.details),
    // and where it is when its selector alone does not lead to it: inside an
    // iframe of the page, or in a shadow tree (its selector only holds inside
    // its own shadow root).
    function buildOccurrenceDetailsHtml(n) {
        let out = '';
        const frames = Array.isArray(n && n.frameSelectors) ? n.frameSelectors.filter(Boolean) : [];
        if (frames.length || (n && n.frameUrl)) {
            out += '<div class="node-detail node-frame"><strong>' + escapeHtml(t('Inside the iframe:')) + '</strong> ' +
                frames.map((f) => '<code>' + escapeHtml(String(f)) + '</code>').join(' › ') +
                (n.frameUrl ? ' <span class="node-frame-url">(' + escapeHtml(String(n.frameUrl)) + ')</span>' : '') + '</div>';
        }
        const hosts = Array.isArray(n && n.shadowHostSelectors) ? n.shadowHostSelectors.filter(Boolean) : [];
        if (hosts.length) {
            out += '<div class="node-detail node-shadow"><strong>' + escapeHtml(t('Inside the shadow DOM of:')) + '</strong> ' +
                hosts.map((h) => '<code>' + escapeHtml(String(h)) + '</code>').join(' › ') + '</div>';
        }
        // evidenceState names the state of the second picture, which says it.
        const entries = n && n.details && typeof n.details === 'object'
            ? Object.entries(n.details).filter(([k]) => k !== 'evidenceState')
            : [];
        if (entries.length) {
            out += '<div class="node-detail node-measured"><strong>' + escapeHtml(t('What the engine found:')) + '</strong><dl class="node-details-list">' +
                entries.map(([k, v]) => '<div><dt>' + escapeHtml(detailLabel(k)) + '</dt><dd>' + escapeHtml(detailValue(v)) + '</dd></div>').join('') +
                '</dl></div>';
        }
        return out;
    }

    // ---- The element's picture ------------------------------------------

    // Why an element has no picture (the binding's reasons, and the
    // extension's, which takes them without scrolling the page).
    const SCREENSHOT_SKIP_LABELS = {
        'no-element': msg('the finding names no element, or it is no longer in the page.'),
        'page-level': msg('the finding is about the whole page.'),
        'not-rendered': msg('the element is not rendered (hidden by CSS, for instance).'),
        'zero-size': msg('the element has no width or height.'),
        'off-screen': msg('the element is outside the page.'),
        'max-reached': msg('the scan reached its limit of pictures.'),
        'rule-limit': msg('this rule reached its limit of pictures.'),
        'capture-failed': msg('the picture could not be taken.'),
        'store-failed': msg('the picture was taken but could not be saved.'),
        'time-limit': msg('the scan ran out of time for pictures.'),
        'hidden-in-container': msg('the element is scrolled out of sight inside its container.'),
        'outside-view': msg('the element is outside the visible part of the page, which this browser can’t picture without scrolling it.'),
        // A picture in a state (the text spacing).
        'state-not-applied': msg('the page kept it from being applied.'),
        'state-unavailable': msg('this version of surea11y can’t apply it.'),
        // A report's JSON taken out of the zip that holds its pictures.
        'not-included': msg('it is not included with this copy of the report.')
    };

    // Why there is no picture, as a sentence.
    function screenshotSkipText(shot) {
        const why = shot.skipped === 'max-reached' && shot.max
            ? t('the scan reached its limit of {count, plural, one {# picture} other {# pictures}}.', { count: shot.max })
            : shot.skipped === 'rule-limit' && shot.max
                ? t('this rule reached its limit of {count, plural, one {# picture} other {# pictures}}.', { count: shot.max })
                : (SCREENSHOT_SKIP_LABELS[shot.skipped] ? t(SCREENSHOT_SKIP_LABELS[shot.skipped]) : String(shot.skipped));
        const detail = shot.error ? ' (' + String(shot.error).replace(/\.$/, '') + ')' : '';
        return detail ? why.replace(/\.$/, '') + detail + '.' : why;
    }

    // The states a finding can be pictured in: the second picture's name,
    // caption and text alternative.
    function stateLabelOf(state) {
        if (state === 'text-spacing') {
            return {
                name: t('the WCAG text spacing'),
                caption: t('With the WCAG text spacing applied, where the finding shows.'),
                alt: t('with the WCAG text spacing applied')
            };
        }
        return {
            name: t('the state "{state}"', { state }),
            caption: t('In the state "{state}" the rule put the page in, where the finding shows.', { state }),
            alt: t('in the state "{state}"', { state })
        };
    }

    // The element's tag, from its markup, for the picture's text alternative.
    function elementTagOf(html) {
        const m = /^\s*<([a-zA-Z][a-zA-Z0-9-]*)/.exec(String(html || ''));
        return m ? m[1].toLowerCase() : '';
    }

    // An element's markup as shown: an attribute value too long to read (a
    // picture's data: address, a long inline style) cut to its start.
    function shortenAttrValues(html) {
        return String(html).replace(/=(["'])([^"']{60,})\1/g, (m, q, v) => {
            const head = /^data:/i.test(v) && v.indexOf(',') > 0 && v.indexOf(',') < 60 ? v.slice(0, v.indexOf(',') + 1) : v.slice(0, 40);
            return '=' + q + head + '…' + q;
        });
    }

    // A picture's address shown: a data URL (the extension's own), a stored
    // file of the lab's, or a loaded report package's.
    const PICTURE_SRC = /^(data:image\/|blob:|https?:|\/)/i;
    const pictureSrc = (shot) => (shot && typeof shot.url === 'string' && PICTURE_SRC.test(shot.url) ? shot.url : '');

    // One picture as a figure: `alt` its text alternative, `lead` a sentence
    // its caption starts with.
    function screenshotFigureHtml(n, shot, alt, lead = '') {
        // Which context the picture shows, when the element is in more than one.
        const inContext = shot.context && Array.isArray(n.contexts) && n.contexts.length > 1
            ? t('Pictured in {context}.', { context: shot.context })
            : '';
        const caption = [lead, inContext, shot.cropped ? t('Only part of the element fits in the picture.') : ''].filter(Boolean).join(' ');
        return '<figure class="node-screenshot">' +
            '<img src="' + escapeAttr(pictureSrc(shot)) + '" alt="' + escapeAttr(alt) + '" loading="lazy">' +
            (caption ? '<figcaption>' + escapeHtml(caption) + '</figcaption>' : '') +
            '</figure>';
    }

    const noPictureHtml = (label, shot) =>
        '<div class="node-detail node-screenshot-none"><strong>' + escapeHtml(label) + '</strong> ' + escapeHtml(screenshotSkipText(shot)) + '</div>';

    /**
     * The picture of the element, a box drawn around it, or why there is
     * none. `name` is its heading ("Occurrence 2"), so the text alternative
     * says whose picture it is. A finding made in a state (the text spacing)
     * shows its element as the page shows it and, beside it, in that state.
     */
    function buildElementScreenshotHtml(n, name = '') {
        const shot = n && n.elementScreenshot && typeof n.elementScreenshot === 'object' ? n.elementScreenshot : null;
        const inStates = Array.isArray(n && n.elementStateScreenshots) ? n.elementStateScreenshots.filter(Boolean) : [];
        if (!shot && !inStates.length) return '';
        const tag = elementTagOf(n.html);
        if (!inStates.length) {
            if (pictureSrc(shot)) {
                const alt = name
                    ? (tag ? t('{name}: the flagged {tag} element, with a box drawn around it', { name, tag }) : t('{name}: the flagged element, with a box drawn around it', { name }))
                    : (tag ? t('The flagged {tag} element, with a box drawn around it', { tag }) : t('The flagged element, with a box drawn around it'));
                return screenshotFigureHtml(n, shot, alt);
            }
            return shot.skipped ? noPictureHtml(t('No picture:'), shot) : '';
        }
        const element = name
            ? (tag ? t('{name}: the flagged {tag} element', { name, tag }) : t('{name}: the flagged element', { name }))
            : (tag ? t('The flagged {tag} element', { tag }) : t('The flagged element'));
        const parts = [];
        if (pictureSrc(shot)) {
            parts.push(screenshotFigureHtml(n, shot, t('{element} as the page shows it, with a box drawn around it', { element }), t('As the page shows it.')));
        } else if (shot && shot.skipped) {
            parts.push(noPictureHtml(t('No picture of the page as it is:'), shot));
        }
        for (const inState of inStates) {
            const label = stateLabelOf(inState.state);
            if (pictureSrc(inState)) {
                parts.push(screenshotFigureHtml(n, inState, t('{element} {state}, with a box drawn around it', { element, state: label.alt }), label.caption));
            } else if (inState.skipped) {
                parts.push(noPictureHtml(t('No picture with {state}:', { state: label.name }), inState));
            }
        }
        return '<div class="node-screenshots">' + parts.join('') + '</div>';
    }

    // Why an element has no picture, when that is all its picture part says:
    // the same note on many elements ("the scan reached its limit") can be
    // said once, above them. '' when it has a picture, or more than one.
    function pictureNoteOf(n) {
        const shot = n && n.elementScreenshot;
        const inStates = Array.isArray(n && n.elementStateScreenshots) ? n.elementStateScreenshots : [];
        return shot && !pictureSrc(shot) && shot.skipped && !inStates.length ? screenshotSkipText(shot) : '';
    }

    // ---- A finding's elements, in order ---------------------------------

    // An element several checks of a rollup flagged (the occurrence's
    // `checks`) is listed once per check, each with what that check said
    // and the impact it gives the element: one instance per element and check.
    function occurrencesByCheck(occ) {
        const list = (Array.isArray(occ && occ.checks) ? occ.checks : [])
            .filter((c) => c && typeof c === 'object' && String(c.checkId || '').trim());
        if (list.length < 2) return [occ];
        return list.map((c) => {
            const { checks, summary, severity, ruleSeverity, severityBasis, ...rest } = occ;
            const checkId = String(c.checkId).trim();
            return {
                ...rest,
                // The check's own impact, else the element's.
                ...(severityOf(c) ? {} : (severityOf(occ) || {})),
                failureSummary: typeof c.failureSummary === 'string' ? c.failureSummary : '',
                hint: typeof c.hint === 'string' ? c.hint : '',
                uncertainty: c.uncertainty && typeof c.uncertainty === 'object' ? c.uncertainty : null,
                lean: c.lean && (c.lean.toward === 'fail' || c.lean.toward === 'pass') ? c.lean : null,
                howToCheck: c.howToCheck && Array.isArray(c.howToCheck.steps) ? c.howToCheck : null,
                details: c.details && typeof c.details === 'object' ? c.details : null,
                ...(severityOf(c) || {}),
                atomicCheckId: checkId,
                sourceAtomicRules: [checkId]
            };
        });
    }

    /**
     * A finding's elements in the order they are listed: questions as a
     * review takes them (likely failures first), then, within that, the
     * highest impact first, so the elements that count most come first.
     * Elements without an impact of their own keep their place after them.
     */
    function orderNodes(nodes, type = 'fail') {
        const list = Array.isArray(nodes) ? nodes : [];
        const rank = (n) => {
            const s = severityOf(n);
            return s ? -SEVERITY_RANK[s.severity] : 0;
        };
        return list.map((n, i) => ({ n, i }))
            .sort((a, b) =>
                (type === 'cantTell' ? REVIEW_GROUP_RANK[reviewGroupOfNode(a.n)] - REVIEW_GROUP_RANK[reviewGroupOfNode(b.n)] : 0) ||
                (rank(a.n) - rank(b.n)) || (a.i - b.i))
            .map((x) => x.n);
    }

    return {
        t, langAttr, withLang,
        SEVERITY_RANK, severityOf, severityChipHtml, buildSeverityHtml,
        UNCERTAINTY_LABELS, REVIEW_GROUP_RANK, reviewGroupOfNode, leanBadgeHtml, leanMeasuredText,
        buildLeanHtml, buildHowToCheckHtml, sharedHowToCheck, buildOccurrenceGuidanceHtml,
        detailLabel, detailValue, buildOccurrenceDetailsHtml,
        screenshotSkipText, elementTagOf, shortenAttrValues, buildElementScreenshotHtml, pictureNoteOf,
        occurrencesByCheck, orderNodes
    };
});
