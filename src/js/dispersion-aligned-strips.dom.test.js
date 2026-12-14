'use strict';

// The series' scan strips lined up by page
// (seriesStripsHTML with an alignment from scan-alignment.js), and the switch
// between them and the strips as each run scanned.

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

const D = require('../shared/issue-dispersion.js');
const V = require('../shared/issue-dispersion-view.js');
const {alignRuns} = require('../shared/scan-alignment.js');

function scan(v, page, fails) {
    return {
        id: `${v}-${page}`, label: page, url: `https://docs.test/sdk/${v}/#/${page}`,
        canonical: {
            findings: Object.entries(fails).map(([ruleId, n]) => ({
                ruleId, outcome: 'fail', impact: 'serious',
                occurrences: Array.from({length: n}, (_, k) => ({target: [`#e${k}`]})),
            })),
        },
    };
}
// v1 scans home, cart, pay; v2 adds "new" after home and fails on cart.
const reports = [
    [scan('1', 'home', {}), scan('1', 'cart', {}), scan('1', 'pay', {region: 1})],
    [scan('2', 'home', {}), scan('2', 'new', {}), scan('2', 'cart', {'link-name': 2}), scan('2', 'pay', {region: 1})],
];

function build(order) {
    const results = reports.map((scans) => D.analyseDispersion(scans));
    const alignment = alignRuns(reports.map((scans) => ({scans: scans.filter(D.isAnalyzed)})));
    return V.seriesStripsHTML(D.seriesDispersion(results), {labels: ['v1', 'v2'], alignment, order});
}
function mount(html) {
    const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {pretendToBeVisual: true});
    V.installDispersionInteractions(dom.window.document);
    return dom;
}
const rowsOf = (strip) => JSON.parse(strip.getAttribute('data-dsp-strip'));

test('lined up, each strip has a column per page and a gap where its run did not scan one', () => {
    const {window: {document: doc}} = mount(build('aligned'));
    const set = doc.querySelector('[data-dsp-set="aligned"]');
    assert.equal(set.hidden, false);
    assert.equal(doc.querySelector('[data-dsp-set="run"]').hidden, true);
    const [a, b] = set.querySelectorAll('[data-dsp-strip]');
    assert.deepEqual(rowsOf(a).map((r) => [r[0], r[7]]), [['home', 0], ['new', 1], ['cart', 0], ['pay', 0]]);
    assert.deepEqual(rowsOf(b).map((r) => r[8]), [1, 2, 3, 4]);
    assert.equal(a.querySelectorAll('.dsp-s-gap').length, 1);
    assert.equal(b.querySelectorAll('.dsp-s-gap').length, 0);
    assert.match(set.querySelector('.dsp-align-note').textContent, /Lined up on 4 pages, 3 of them in every run.*\(1, 2\)/);
});

test('as each run scanned, the strips are the report-order ones, and the switch shows the other set', () => {
    const dom = mount(build());
    const doc = dom.window.document;
    const run = doc.querySelector('[data-dsp-set="run"]');
    assert.equal(run.hidden, false);
    assert.deepEqual(rowsOf(run.querySelector('[data-dsp-strip]')).map((r) => r.length), [7, 7, 7]);
    const radio = doc.querySelector('[data-dsp-order-switch] input[value="aligned"]');
    radio.checked = true;
    radio.dispatchEvent(new dom.window.Event('change', {bubbles: true}));
    assert.equal(run.hidden, true);
    assert.equal(doc.querySelector('[data-dsp-set="aligned"]').hidden, false);
    // The height switch still works, and leaves the order switch as it is.
    const height = doc.querySelector('.dsp-seg input[value="elements"]');
    height.checked = true;
    height.dispatchEvent(new dom.window.Event('change', {bubbles: true}));
    assert.equal(radio.checked, true);
});

test('a gap says so on the slider, and a scanned page names its own scan number', () => {
    const {window: {document: doc}} = mount(build('aligned'));
    const [a, b] = doc.querySelectorAll('[data-dsp-set="aligned"] [data-dsp-strip]');
    assert.match(a.getAttribute('aria-label'), /lined up by page: 4 pages, 3 scanned/);
    assert.match(b.getAttribute('aria-valuetext'), /^Page 3 of 4 · cart: 1 failing rule/);
});

test('without an alignment, the series strips are as before, with no switch', () => {
    const results = reports.map((scans) => D.analyseDispersion(scans));
    const html = V.seriesStripsHTML(D.seriesDispersion(results), {labels: ['v1', 'v2']});
    assert.doesNotMatch(html, /data-dsp-order-switch|data-dsp-set/);
    assert.equal((html.match(/data-dsp-strip=/g) || []).length, 2);
});

test('hovering a lined-up column lists every run: scanned or not, and what fails, the hovered run marked', () => {
    const dom = mount(build('aligned'));
    const doc = dom.window.document;
    const [a, b] = doc.querySelectorAll('[data-dsp-set="aligned"] [data-dsp-strip]');
    for (const s of [a, b]) s.getBoundingClientRect = () => ({left: 0, top: 0, width: 400, height: 44});
    const hover = (strip, x) => strip.querySelector('svg').dispatchEvent(new dom.window.MouseEvent('mousemove', {bubbles: true, clientX: x, clientY: 10}));
    const tip = () => doc.querySelector('.dsp-tip');
    const lines = () => [...tip().querySelectorAll('.dsp-tip-runs tr')].map((tr) => tr.textContent);

    hover(b, 150); // column 2: "new", which only v2 scanned
    assert.match(tip().textContent, /^Page 2 of 4 · newScanned in 1 of 2 runs; fails in 0/);
    assert.deepEqual(lines(), ['1 · v1not scanned', '2 · v2no failures']);
    assert.equal(tip().querySelector('.dsp-tip-me').textContent, '2 · v2no failures');
    // Every strip's cursor stands on that column.
    assert.deepEqual([...doc.querySelectorAll('[data-dsp-set="aligned"] .dsp-s-cursor')].map((c) => c.getAttribute('x')), ['4', '4']);

    hover(a, 250); // column 3: "cart", failing in v2 only
    assert.match(tip().textContent, /Scanned in 2 of 2 runs; fails in 1/);
    assert.deepEqual(lines(), ['1 · v1no failures', '2 · v21 rule2 elements↑']);
    assert.equal(tip().querySelector('.dsp-tip-me').textContent, '1 · v1no failures');

    // With the filter on a rule that passes there, the counts follow it.
    const box = doc.querySelector('.dsp-filter-panel input[value="region"]');
    box.checked = true;
    box.dispatchEvent(new dom.window.Event('change', {bubbles: true}));
    hover(b, 250);
    assert.match(tip().textContent, /the selected rules fail in 0/);
    assert.deepEqual(lines(), ['1 · v1selected rules pass', '2 · v2selected rules pass']);
});

test('the order switch is kept in the markup, so a copy (an exported comparison) opens on it', () => {
    const dom = mount(build());
    const doc = dom.window.document;
    const radio = doc.querySelector('[data-dsp-order-switch] input[value="aligned"]');
    radio.checked = true;
    radio.dispatchEvent(new dom.window.Event('change', {bubbles: true}));
    const copy = doc.createElement('div');
    copy.innerHTML = doc.querySelector('[data-dsp-strips]').outerHTML;
    assert.equal(copy.querySelector('[data-dsp-order-switch] input[value="aligned"]').checked, true);
    assert.equal(copy.querySelector('[data-dsp-set="aligned"]').hidden, false);
    assert.equal(copy.querySelector('[data-dsp-set="run"]').hidden, true);
});

// Three runs of a site with two areas, Shop and Help, four pages each:
// Shop is fixed from run 2 on, Help's last page starts failing in run 3,
// and Help's first page goes back and forth.
const PAGES = ['Shop - Home', 'Shop - Cart', 'Shop - Pay', 'Shop - Done', 'Help - FAQ', 'Help - Contact', 'Help - Terms', 'Help - Map'];
function areaRun(v, failing) {
    return PAGES.map((label, i) => ({
        id: `${v}-${i}`, label, url: `https://site.test/${v}/${label.replace(/\W+/g, '-').toLowerCase()}`,
        canonical: {findings: failing(i) ? [{ruleId: 'link-name', outcome: 'fail', impact: 'serious', occurrences: [{target: ['#a']}]}] : []},
    }));
}
const areaReports = [
    areaRun('1', (i) => i < 4 || i === 4),
    areaRun('2', () => false),
    areaRun('3', (i) => i === 7 || i === 4),
];
function areaHTML(mode, engines) {
    const results = areaReports.map((scans) => D.analyseDispersion(scans));
    const alignment = alignRuns(areaReports.map((scans) => ({scans: scans.filter(D.isAnalyzed)})));
    return V.seriesStripsHTML(D.seriesDispersion(results), {labels: ['r1', 'r2', 'r3'], alignment, order: 'aligned', mode, engines});
}

test('areas come from the page names, with a band above the strips and a table run by run', () => {
    const {window: {document: doc}} = mount(areaHTML('trend'));
    const set = doc.querySelector('[data-dsp-set="aligned"]');
    assert.deepEqual(JSON.parse(set.getAttribute('data-dsp-areas')), [{name: 'Shop', from: 0, to: 3}, {name: 'Help', from: 4, to: 7}]);
    assert.deepEqual([...set.querySelectorAll('.dsp-area')].map((a) => a.textContent), ['Shop', 'Help']);
    assert.deepEqual([...set.querySelectorAll('.dsp-areas-table tbody tr')].map((tr) => tr.getAttribute('data-dsp-area-row')), ['0', '1']);
    const rows = [...set.querySelectorAll('.dsp-areas-table tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent));
    assert.deepEqual(rows, [
        ['Shop', '4', '4/4', '0/4', '0/4', '↓ 100% → 0%'],
        ['Help', '4', '1/4', '0/4', '2/4', '↑ 25% → 50%'],
    ]);
});

test('the areas rail picks an area out in every strip: pointer, keys, kept by a click, let go by Escape', () => {
    const dom = mount(areaHTML('trend'));
    const {document: doc, MouseEvent, KeyboardEvent, FocusEvent} = dom.window;
    const set = doc.querySelector('[data-dsp-set="aligned"]');
    const rail = set.querySelector('.dsp-areas');
    const [shop, help] = rail.querySelectorAll('[data-dsp-area]');
    const now = () => set.querySelector('[data-dsp-area-now]').textContent;
    const veils = () => [...set.querySelectorAll('[data-dsp-strip] .dsp-s-area')].map((g) => [...g.querySelectorAll('.dsp-s-veil')].map((r) => [r.getAttribute('x'), r.getAttribute('width')]));

    assert.equal(rail.getAttribute('role'), 'toolbar');
    assert.deepEqual([shop.tabIndex, help.tabIndex], [0, -1], 'one stop on Tab');
    assert.equal(shop.getAttribute('aria-label'), 'Shop, pages 1–4');
    assert.match(now(), /^Point at an area/);

    // The pointer: the other pages veiled in every strip, the change rows too.
    help.dispatchEvent(new MouseEvent('mousemove', {bubbles: true}));
    assert.ok(set.classList.contains('dsp-set--area'));
    const cw = Number(set.querySelector('[data-dsp-strip] svg').getAttribute('viewBox').split(' ')[2]) / 8;
    assert.deepEqual(veils(), Array(3).fill([['0', String(4 * cw)], [String(8 * cw), '0']]));
    assert.equal(set.querySelectorAll('[data-dsp-change] .dsp-s-area').length, 2);
    assert.equal(set.querySelectorAll('[data-dsp-strip] .dsp-s-edge').length, 6);
    assert.equal(now(), 'Help · pages 5–8 (4) · run 3: 2 of 4 pages failing; run 1: 1 of 4 pages failing');
    assert.ok(set.querySelector('[data-dsp-area-row="1"]').classList.contains('dsp-area-row--on'), 'the table row too');
    // The cursor stays on top of the veil.
    const svg = set.querySelector('[data-dsp-strip] svg');
    assert.ok(svg.lastElementChild.classList.contains('dsp-s-cursor'));
    help.dispatchEvent(new MouseEvent('mouseout', {bubbles: true, relatedTarget: doc.body}));
    assert.equal(set.classList.contains('dsp-set--area'), false);
    assert.equal(set.querySelectorAll('.dsp-s-area').length, 0);

    // The keyboard: the focus picks out, the arrows move along the rail.
    shop.focus();
    assert.match(now(), /^Shop · pages 1–4 \(4\) · run 3: 0 of 4 pages failing; run 1: 4 of 4 pages failing$/);
    shop.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true}));
    assert.equal(doc.activeElement, help);
    assert.deepEqual([shop.tabIndex, help.tabIndex], [-1, 0]);
    assert.ok(help.classList.contains('dsp-area--on'));

    // Kept: a click (Enter on a button) keeps it after the focus leaves.
    help.click();
    assert.equal(help.getAttribute('aria-pressed'), 'true');
    assert.match(now(), /Kept: click it again or press Escape to let go\.$/);
    help.blur();
    help.dispatchEvent(new FocusEvent('focusout', {bubbles: true, relatedTarget: null}));
    assert.ok(set.classList.contains('dsp-set--area'), 'still picked out');
    // Redrawn for another height, the area stays picked out, its words follow.
    V.setStripsView(doc.querySelector('[data-dsp-strips]'), {mode: 'elements', rules: []});
    assert.equal(set.querySelectorAll('[data-dsp-strip] .dsp-s-area').length, 3);
    assert.match(now(), /^Help · pages 5–8 \(4\) · run 3: \d+ failing elements?; run 1: \d+ failing elements?/);
    help.focus();
    help.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    assert.equal(help.getAttribute('aria-pressed'), 'false');
    assert.equal(set.getAttribute('data-dsp-area-pin'), null);
});

test('a kept area holds: the pointer and the focus move without changing it until it is let go; a click that lets go leaves with the pointer', () => {
    const dom = mount(areaHTML('trend'));
    const {document: doc, MouseEvent, KeyboardEvent} = dom.window;
    const set = doc.querySelector('[data-dsp-set="aligned"]');
    const [shop, help] = set.querySelectorAll('[data-dsp-area]');
    const on = () => (set.querySelector('.dsp-area--on') || {}).textContent || null;
    const hover = (el) => el.dispatchEvent(new MouseEvent('mousemove', {bubbles: true}));
    const leave = (el) => el.dispatchEvent(new MouseEvent('mouseout', {bubbles: true, relatedTarget: doc.body}));
    const click = (el) => el.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 1}));
    const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', {key: k, bubbles: true}));

    // Mouse: kept, the pointer elsewhere changes nothing.
    hover(shop); click(shop); leave(shop);
    assert.equal(on(), 'Shop');
    hover(help);
    assert.equal(on(), 'Shop', 'hovering another area waits');
    hover(set.querySelector('[data-dsp-area-row="1"]'));
    assert.equal(on(), 'Shop', 'and so does its table row');
    leave(help);
    // Clicking another area moves what is kept.
    hover(help); click(help);
    assert.equal(on(), 'Help');
    assert.deepEqual([shop.getAttribute('aria-pressed'), help.getAttribute('aria-pressed')], ['false', 'true']);
    assert.deepEqual([shop.tabIndex, help.tabIndex], [-1, 0], 'Tab comes back to it');
    // Let go by a click: still under the pointer, gone with it, focus or not.
    click(help);
    assert.equal(help.getAttribute('aria-pressed'), 'false');
    assert.equal(on(), 'Help', 'the pointer is still on it');
    leave(help);
    assert.equal(on(), null);
    assert.equal(set.querySelectorAll('.dsp-s-area').length, 0);

    // Keyboard: Enter keeps, the arrows wait; Escape lets go and they move again.
    shop.focus();
    assert.equal(on(), 'Shop');
    shop.click(); // Enter or Space on a button: a click with no pointer
    key(shop, 'ArrowRight');
    assert.equal(doc.activeElement, help, 'the focus moves while it is kept');
    assert.equal(on(), 'Shop', 'what is picked out does not');
    key(help, 'ArrowLeft');
    key(shop, 'Escape');
    assert.equal(shop.getAttribute('aria-pressed'), 'false');
    assert.equal(on(), 'Shop', 'still the focused one');
    key(shop, 'ArrowRight');
    assert.equal(doc.activeElement, help);
    assert.equal(on(), 'Help');
    // Kept, then the focus moved on: Enter there keeps that one, Escape lets go.
    help.click();
    key(help, 'ArrowLeft');
    assert.equal(on(), 'Help');
    shop.click();
    assert.equal(on(), 'Shop');
    assert.equal(shop.getAttribute('aria-pressed'), 'true');
    key(shop, 'ArrowRight');
    key(help, 'Escape');
    assert.equal(shop.getAttribute('aria-pressed'), 'false');
    assert.equal(on(), 'Help', 'let go, the focused one picks out');
    key(help, 'ArrowLeft');
    // Enter again on a kept one lets go too, the focus still picking out.
    help.click(); help.click();
    assert.equal(help.getAttribute('aria-pressed'), 'false');
    assert.equal(on(), 'Help');
});

test('pointer and keyboard: whichever moved last picks out, the other when it goes', () => {
    const dom = mount(areaHTML('trend'));
    const {document: doc, MouseEvent, KeyboardEvent, FocusEvent} = dom.window;
    const set = doc.querySelector('[data-dsp-set="aligned"]');
    const [shop, help] = set.querySelectorAll('[data-dsp-area]');
    const on = () => (set.querySelector('.dsp-area--on') || {}).textContent || null;
    const move = (el, x) => el.dispatchEvent(new MouseEvent('mousemove', {bubbles: true, clientX: x, clientY: 5}));

    shop.focus();
    assert.equal(on(), 'Shop', 'the keyboard');
    move(help, 300);
    assert.equal(on(), 'Help', 'the pointer moved last');
    shop.dispatchEvent(new KeyboardEvent('keydown', {key: 'End', bubbles: true}));
    assert.equal(doc.activeElement, help);
    help.dispatchEvent(new KeyboardEvent('keydown', {key: 'Home', bubbles: true}));
    assert.equal(doc.activeElement, shop);
    assert.equal(on(), 'Shop', 'the keyboard moved last, over the pointer resting on Help');
    move(help, 300);
    assert.equal(on(), 'Shop', 'a mousemove where the pointer already was is not a move');
    move(help, 302);
    assert.equal(on(), 'Help', 'a real one is');
    help.dispatchEvent(new MouseEvent('mouseout', {bubbles: true, relatedTarget: doc.body}));
    assert.equal(on(), 'Shop', 'the pointer gone, the focus again');
    move(help, 310);
    shop.blur();
    shop.dispatchEvent(new FocusEvent('focusout', {bubbles: true, relatedTarget: null}));
    assert.equal(on(), 'Help');
});

test('each page over the runs, the summary, and the change rows between neighbouring runs', () => {
    const {window: {document: doc}} = mount(areaHTML('trend'));
    const set = doc.querySelector('[data-dsp-set="aligned"]');
    assert.deepEqual([...set.querySelectorAll('.dsp-history summary')].map((s) => s.textContent),
        ['Fixed, and stayed fixed 4', 'Started failing, and still fail 1', 'Fail in some runs and not in others 1']);
    assert.match(set.querySelector('[data-dsp-aligned-summary]').textContent,
        /^Of the 8 pages scanned in two runs or more: 4 pages fixed for good, 1 page started failing for good, 1 back and forth\. Shop improved most: 100% .* 0% in the last\. Help got worse: 25% .* 50% in the last\.$/);
    const changes = [...set.querySelectorAll('[data-dsp-change]')];
    assert.equal(changes.length, 2);
    assert.equal(changes[0].querySelectorAll('.dsp-c-better').length, 5);
    assert.equal(changes[1].querySelectorAll('.dsp-c-worse').length, 2);
});

test('the extras follow the rule filter', () => {
    const dom = mount(areaHTML('trend'));
    const doc = dom.window.document;
    const box = doc.querySelector('.dsp-filter-panel input[value="link-name"]');
    assert.ok(box);
    // Filter on a rule that fails nowhere: nothing fails any more.
    const group = doc.querySelector('[data-dsp-strips]');
    V.setStripsView(group, {mode: 'rules', rules: ['link-name']});
    assert.match(doc.querySelector('[data-dsp-aligned-summary]').textContent, /^Counting the selected rules\./);
    assert.match(doc.querySelector('.dsp-areas-table caption').textContent, /Counting the selected rules\./);
});

test('variants have no order: no change rows, no history, no summary, but areas', () => {
    const {window: {document: doc}} = mount(areaHTML('matrix'));
    const set = doc.querySelector('[data-dsp-set="aligned"]');
    assert.equal(set.getAttribute('data-dsp-trend'), '0');
    assert.equal(set.querySelectorAll('[data-dsp-change]').length, 0);
    assert.equal(set.querySelector('[data-dsp-history]'), null);
    assert.equal(set.querySelector('[data-dsp-aligned-summary]').textContent, '');
    assert.equal(set.querySelectorAll('.dsp-areas-table tbody tr').length, 2);
    assert.equal(set.querySelector('.dsp-areas-table thead').textContent.includes('First to last'), false);
});

test('a checker that changed between runs is said, with a rule that jumped across many pages there', () => {
    const many = PAGES.map((_, i) => i);
    const jump = [areaRun('1', () => false), areaRun('2', () => true), areaRun('3', () => true)];
    const results = jump.map((scans) => D.analyseDispersion(scans));
    const alignment = alignRuns(jump.map((scans) => ({scans})));
    const html = V.seriesStripsHTML(D.seriesDispersion(results), {labels: ['r1', 'r2', 'r3'], alignment, order: 'aligned',
        engines: ['core 1.19.2', 'core 1.20.0', 'core 1.20.0']});
    assert.equal(many.length, 8);
    assert.match(html, /The checker changed between r1 and r2 \(core 1\.19\.2 → core 1\.20\.0\)\. There, link-name started failing on 8 pages at once: that may come from the checker rather than the site\./);
    // The same jump with one checker throughout is the site's, and not flagged.
    const same = V.seriesStripsHTML(D.seriesDispersion(results), {labels: ['r1', 'r2', 'r3'], alignment, order: 'aligned', engines: ['core 1.20.0', 'core 1.20.0', 'core 1.20.0']});
    assert.doesNotMatch(same, /checker changed/);
});

test('a click on a lined-up column, or a page in the history, opens that page in every run', () => {
    const dom = mount(areaHTML('trend'));
    const doc = dom.window.document;
    dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    const strips = [...doc.querySelectorAll('[data-dsp-set="aligned"] [data-dsp-strip]')];
    strips[2].getBoundingClientRect = () => ({left: 0, top: 0, width: 800, height: 44});
    strips[2].querySelector('svg').dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, clientX: 750}));
    const dialog = doc.querySelector('.dsp-page-dialog');
    assert.ok(dialog.hasAttribute('open'));
    assert.match(dialog.querySelector('h2').textContent, /^Page 8 of 8 · Help - Map$/);
    const rows = [...dialog.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent));
    assert.deepEqual(rows, [
        ['1 · r1', 'No automatic failures', ''],
        ['2 · r2', 'No automatic failures', ''],
        ['3 · r3', '1 failing rule, 1 failing element ↑ worse', 'link-name (1)'],
    ]);
    dialog.querySelector('[data-dsp-page-close]').dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true}));
    dialog.removeAttribute('open');
    doc.querySelector('.dsp-history-group--flips [data-dsp-page]').dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true}));
    assert.match(doc.querySelector('.dsp-page-dialog h2').textContent, /^Page 5 of 8 · Help - FAQ$/);
});
