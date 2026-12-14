'use strict';

// A finding's elements as the lab and the extension both show them
// (occurrence-view.js): an element's own impact and why, its order, and the
// parts that moved here from the two apps' copies.

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const V = require('./occurrence-view.js');
const I18N = require('./ui-i18n.js');

const graded = (severity, extra = {}) => ({
    severity,
    severityBasis: { key: 'k-' + severity, why: 'Why ' + severity + '.' },
    ...extra
});

afterEach(() => { delete globalThis.A11Y_I18N; });

describe('an element\'s own impact', () => {
    test('is read from what core 1.20 gives an occurrence, and nothing else', () => {
        assert.deepEqual(V.severityOf(graded('serious')), { severity: 'serious', severityBasis: { key: 'k-serious', why: 'Why serious.' } });
        assert.equal(V.severityOf({ severity: 'info' }), null);
        assert.equal(V.severityOf({}), null);
        assert.equal(V.severityOf(null), null);
        // The rule's own, only where a profile gave another.
        assert.equal(V.severityOf({ severity: 'serious', ruleSeverity: 'serious' }).ruleSeverity, undefined);
        assert.equal(V.severityOf({ severity: 'serious', ruleSeverity: 'moderate' }).ruleSeverity, 'moderate');
    });

    test('shows as a chip whose word says it, not its colour alone', () => {
        const html = V.severityChipHtml(graded('moderate'));
        assert.match(html, /class="occ-severity occ-severity--moderate"/);
        assert.match(html, /<span class="visually-hidden">Impact: <\/span>Moderate<\/span>$/);
        assert.equal(V.severityChipHtml({}), '');
    });

    test('says why, in the rule\'s words, in the language the scan was in', () => {
        const html = V.buildSeverityHtml(graded('serious', { lang: 'fr' }));
        assert.equal(html, '<div class="node-detail node-severity"><strong>Why this impact:</strong> <span lang="fr">Why serious.</span></div>');
        assert.equal(V.buildSeverityHtml({ severity: 'serious' }), '', 'no reason, no line');
    });

    test('where a profile set the impact, says so and what the rule makes of the element', () => {
        const html = V.buildSeverityHtml({ severity: 'critical', ruleSeverity: 'moderate', severityBasis: { key: 'k', why: 'Only the end of a word is cut off.' } });
        assert.equal(html, '<div class="node-detail node-severity"><strong>Impact set by the profile:</strong> Critical. ' +
            'The rule rates this element moderate: Only the end of a word is cut off.</div>');
    });

    test('is written in the page\'s language, or the file\'s', () => {
        const catalog = require('../../extension/locales/de.json');
        globalThis.A11Y_I18N = I18N.createI18n({ locale: 'de', catalogs: { de: catalog } });
        assert.match(V.severityChipHtml(graded('serious')), />Auswirkung: <\/span>Schwerwiegend</);
        delete globalThis.A11Y_I18N;
        const fr = I18N.createI18n({ locale: 'fr', catalogs: { fr: require('../../extension/locales/fr.json') } });
        assert.match(V.buildSeverityHtml(graded('serious'), { t: fr.t }), /Pourquoi cet impact :/);
        assert.match(V.severityChipHtml(graded('serious'), { t: fr.t, className: 'pill sev-serious' }), /^<span class="pill sev-serious">/);
    });
});

describe('the order of a finding\'s elements', () => {
    test('puts the elements of most impact first, the rest in their place', () => {
        const nodes = [{ id: 1 }, graded('moderate', { id: 2 }), graded('critical', { id: 3 }), graded('moderate', { id: 4 }), graded('serious', { id: 5 })];
        assert.deepEqual(V.orderNodes(nodes).map((n) => n.id), [3, 5, 2, 4, 1]);
    });

    test('takes questions as a review does, likely failures first, then by impact', () => {
        const q = (id, toward, severity) => ({ id, ...(toward ? { lean: { toward } } : {}), ...(severity ? graded(severity) : {}) });
        const nodes = [q(1, null, 'critical'), q(2, 'pass', 'serious'), q(3, 'fail', 'minor'), q(4, 'fail', 'serious')];
        assert.deepEqual(V.orderNodes(nodes, 'cantTell').map((n) => n.id), [4, 3, 2, 1]);
        // A failure has no lean: impact alone.
        assert.deepEqual(V.orderNodes(nodes, 'fail').map((n) => n.id), [1, 2, 4, 3]);
    });

    test('an element two checks flagged takes each check\'s impact, else its own', () => {
        const occ = { target: ['#a'], ...graded('serious'), checks: [{ checkId: 'c1', ...graded('moderate') }, { checkId: 'c2' }] };
        const [one, two] = V.occurrencesByCheck(occ);
        assert.equal(one.severity, 'moderate');
        assert.equal(two.severity, 'serious');
        assert.equal(V.occurrencesByCheck({ target: ['#b'] })[0].target[0], '#b');
    });
});

describe('the parts both apps show', () => {
    test('guidance: the impact, the lean, why it is open, the steps, how to fix, in that order', () => {
        const html = V.buildOccurrenceGuidanceHtml({
            ...graded('serious'),
            lean: { toward: 'fail', why: 'No label.', measured: { agreed: 9, cases: 10 } },
            uncertainty: { code: 'judgement-required', needed: 'Look.' },
            howToCheck: { steps: ['Tab to it.'], passWhen: 'It shows.', failWhen: 'It hides.' },
            hint: 'Add a label.'
        });
        const order = ['node-severity', 'node-lean', 'node-uncertainty', 'node-how-to-check', 'node-hint'].map((c) => html.indexOf(c));
        assert.ok(order.every((at, i) => at > 0 && (!i || at > order[i - 1])), order.join(','));
        assert.match(html, /\(right in 9 of 10 known cases\)/);
        assert.match(html, /How to check \(1 step\)/);
    });

    test('details: the iframe and shadow hosts it is in, and what the engine measured', () => {
        const html = V.buildOccurrenceDetailsHtml({
            frameSelectors: ['#f'], frameUrl: 'https://x.test/', shadowHostSelectors: ['my-card'],
            details: { contrastRatio: 2.345, isLargeText: false, hiddenText: 'ng', evidenceState: 'text-spacing' }
        });
        assert.match(html, /Inside the iframe:<\/strong> <code>#f<\/code> <span class="node-frame-url">\(https:\/\/x.test\/\)/);
        assert.match(html, /Inside the shadow DOM of:<\/strong> <code>my-card<\/code>/);
        assert.match(html, /<dt>Contrast ratio<\/dt><dd>2.35<\/dd>/);
        assert.match(html, /<dt>Hidden text<\/dt><dd>ng<\/dd>/);
        assert.doesNotMatch(html, /Evidence state/);
    });

    test('pictures: the element, or why there is none, and only from where a picture can come', () => {
        assert.match(V.buildElementScreenshotHtml({ html: '<img>', elementScreenshot: { url: 'data:image/png;base64,AA' } }, 'Occurrence 1'),
            /alt="Occurrence 1: the flagged img element, with a box drawn around it"/);
        assert.equal(V.buildElementScreenshotHtml({ elementScreenshot: { url: 'javascript:alert(1)' } }), '');
        assert.match(V.buildElementScreenshotHtml({ elementScreenshot: { skipped: 'rule-limit', max: 1 } }), /this rule reached its limit of 1 picture\./);
        assert.equal(V.pictureNoteOf({ elementScreenshot: { skipped: 'zero-size' } }), 'the element has no width or height.');
    });

    test('words from the engine carry its language; English needs none', () => {
        assert.equal(V.withLang('x', 'de'), '<span lang="de">x</span>');
        assert.equal(V.withLang('x', 'en'), 'x');
        assert.equal(V.langAttr('not a tag'), '');
    });

    test('is a global in Node too, where the lab\'s modules import it', () => {
        assert.equal(globalThis.A11Y_OCCURRENCE_VIEW, V);
    });
});
