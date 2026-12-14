'use strict';

// The reorder mode in Compare (compare-reorder.js): nothing is applied until
// Apply, Cancel leaves the order as it was, and a report can be dragged,
// moved with its arrows or keys, or the list put in order by name or date.

const {test, before} = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

let M;
before(async () => { M = await import('./compare-reorder.js'); });

const e = (key, columnName, timestamp) => ({key, columnName, label: columnName, timestamp, dated: Boolean(timestamp)});

test('By name is natural, so v22.2 comes before v22.10', () => {
    const list = [e(1, 'v22.10'), e(2, 'v22.2'), e(3, 'V22.1')];
    assert.deepEqual(M.byName(list).map((x) => x.key), [3, 2, 1]);
    assert.deepEqual(list.map((x) => x.key), [1, 2, 3], 'the list given is left alone');
});

test('By date is oldest first, a report with no date last', () => {
    const list = [e(1, 'a', '2026-03-01'), e(2, 'b'), e(3, 'c', '2026-01-01')];
    assert.deepEqual(M.byDate(list).map((x) => x.key), [3, 1, 2]);
});

test('moveTo moves one entry and clamps the place', () => {
    const list = [e(1), e(2), e(3)];
    assert.deepEqual(M.moveTo(list, 3, 0).map((x) => x.key), [3, 1, 2]);
    assert.deepEqual(M.moveTo(list, '1', 99).map((x) => x.key), [2, 3, 1], 'keys may be strings');
    assert.deepEqual(M.moveTo(list, 9, 0).map((x) => x.key), [1, 2, 3], 'an unknown key changes nothing');
});

function setup({canApply = () => true} = {}) {
    const dom = new JSDOM(`<!doctype html><body>
        <div id="bar" hidden>
          <button data-reorder-sort="name">By name</button><button data-reorder-sort="date">By date</button>
          <button data-reorder-sort="reset">As it was</button><span data-reorder-count></span>
          <button data-reorder-cancel>Cancel</button><button data-reorder-apply>Apply order</button>
        </div>
        <span id="keys" hidden>Arrow keys</span><div id="live"></div><ul id="list"></ul></body>`, {pretendToBeVisual: true});
    const {document, window} = dom.window;
    // A row of chips 100px wide, 10px apart, so a drag has places to go.
    window.HTMLElement.prototype.getBoundingClientRect = function () {
        const i = this.parentElement ? [...this.parentElement.children].indexOf(this) : 0;
        const left = this.classList.contains('compare-report--draft') ? i * 110 : 0;
        return {left, right: left + 100, top: 0, bottom: 30, width: 100, height: 30, x: left, y: 0};
    };
    let list = [e(1, 'v22.10', '2026-01-03'), e(2, 'v22.2', '2026-01-01'), e(3, 'v22.0', '2026-01-02')];
    const applied = [];
    const listEl = document.getElementById('list');
    const barEl = document.getElementById('bar');
    const r = M.createCompareReorder({
        listEl, barEl, liveEl: document.getElementById('live'), keysHintId: 'keys',
        getList: () => list.slice(),
        renderNormal: () => { listEl.innerHTML = list.map((x) => `<li class="normal">${x.columnName}</li>`).join(''); },
        onApply: async (keys) => { applied.push(keys); },
        formatDate: (t) => t, canApply,
    });
    const keys = () => [...listEl.children].map((li) => li.dataset.reorderKey).join(',');
    const bar = (sel) => barEl.querySelector(sel);
    return {dom, document, window, r, listEl, barEl, applied, keys, bar, setList: (l) => { list = l; }};
}

test('opening shows the draft and the bar, with Apply off until something moves', () => {
    const {r, keys, barEl, bar, document, listEl} = setup();
    r.open();
    assert.equal(r.isEditing(), true);
    assert.equal(barEl.hidden, false);
    assert.equal(keys(), '1,2,3');
    assert.ok(listEl.classList.contains('compare-reports--editing'));
    assert.equal(bar('[data-reorder-apply]').disabled, true);
    assert.equal(bar('[data-reorder-sort="reset"]').disabled, true);
    assert.equal(bar('[data-reorder-count]').textContent, 'No change yet');
    assert.equal(document.activeElement, listEl.querySelector('.compare-report-grip'), 'the first handle has the focus');
    assert.match(document.getElementById('live').textContent, /Reorder mode\. 3 reports/);
});

test('moves change only the draft; Apply sends the order once and closes', async () => {
    const {r, keys, bar, listEl, applied, barEl} = setup();
    r.open();
    listEl.querySelector('[data-reorder-key="3"] [data-reorder-step="-1"]').click();
    listEl.querySelector('[data-reorder-key="3"] [data-reorder-step="-1"]').click();
    assert.equal(keys(), '3,1,2');
    assert.deepEqual(applied, [], 'nothing applied yet');
    assert.ok(listEl.querySelector('[data-reorder-key="3"]').classList.contains('compare-report--moved'));
    assert.match(listEl.querySelector('[data-reorder-key="3"] .compare-report-grip').getAttribute('aria-label'), /position 1 of 3, was 3/);
    assert.equal(bar('[data-reorder-count]').textContent, '3 of 3 reports in a new place');
    assert.equal(bar('[data-reorder-apply]').disabled, false);

    bar('[data-reorder-apply]').click();
    await Promise.resolve();
    assert.deepEqual(applied, [['3', '1', '2']]);
    assert.equal(r.isEditing(), false);
    assert.equal(barEl.hidden, true);
    assert.equal(listEl.querySelectorAll('.normal').length, 3, 'the chips are drawn as usual again');
});

test('arrow keys, Home and End move the report on the focused handle', () => {
    const {r, keys, listEl, window, document} = setup();
    r.open();
    const press = (key) => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', {key, bubbles: true}));
    press('ArrowRight');
    assert.equal(keys(), '2,1,3');
    assert.equal(document.activeElement, listEl.querySelector('[data-reorder-key="1"] .compare-report-grip'), 'the focus follows the report');
    press('End');
    assert.equal(keys(), '2,3,1');
    press('Home');
    assert.equal(keys(), '1,2,3');
    assert.match(document.getElementById('live').textContent, /v22\.10, position 1 of 3/);
});

test('By name, By date and As it was; the pressed one says which order is shown', () => {
    const {r, keys, bar} = setup();
    r.open();
    bar('[data-reorder-sort="name"]').click();
    assert.equal(keys(), '3,2,1');
    assert.equal(bar('[data-reorder-sort="name"]').getAttribute('aria-pressed'), 'true');
    bar('[data-reorder-sort="date"]').click();
    assert.equal(keys(), '2,3,1');
    assert.equal(bar('[data-reorder-sort="date"]').getAttribute('aria-pressed'), 'true');
    assert.equal(bar('[data-reorder-sort="name"]').getAttribute('aria-pressed'), 'false');
    bar('[data-reorder-sort="reset"]').click();
    assert.equal(keys(), '1,2,3');
});

test('Cancel and Escape leave the order as it was', () => {
    const {r, bar, applied, window, document} = setup();
    r.open();
    bar('[data-reorder-sort="name"]').click();
    bar('[data-reorder-cancel]').click();
    assert.equal(r.isEditing(), false);
    assert.deepEqual(applied, []);

    r.open();
    assert.equal(r.draftKeys.join(','), '1,2,3', 'a new draft, from the comparison');
    bar('[data-reorder-sort="name"]').focus();
    bar('[data-reorder-sort="name"]').click();
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    assert.equal(r.isEditing(), false);
    assert.deepEqual(applied, []);
});

test('Apply waits while the comparison is busy, keeping the draft', async () => {
    let busy = true;
    const {r, bar, applied} = setup({canApply: () => !busy});
    r.open();
    bar('[data-reorder-sort="name"]').click();
    bar('[data-reorder-apply]').click();
    assert.equal(r.isEditing(), true);
    assert.deepEqual(applied, []);
    busy = false;
    bar('[data-reorder-apply]').click();
    await Promise.resolve();
    assert.deepEqual(applied, [['3', '2', '1']]);
});

test('a report dragged past another lands there; the drop is the only change', async () => {
    const {r, keys, listEl, window, document, applied} = setup();
    r.open();
    const fire = (target, type, x) => target.dispatchEvent(new window.MouseEvent(type, {bubbles: true, cancelable: true, clientX: x, clientY: 15, button: 0}));
    const first = listEl.querySelector('[data-reorder-key="1"] .compare-report-meta');
    fire(first, 'pointerdown', 50);
    fire(document, 'pointermove', 52);
    assert.equal(document.querySelector('.compare-report--ghost'), null, 'a nudge under 4px is not a drag');
    fire(document, 'pointermove', 170); // the right half of the second chip
    assert.ok(document.querySelector('.compare-report--ghost'), 'a copy follows the pointer');
    assert.equal(keys(), '2,1,3', 'the slot moved after the second chip');
    assert.ok(listEl.querySelector('[data-reorder-key="1"]').classList.contains('compare-report--slot'));
    fire(document, 'pointerup', 170);
    assert.equal(document.querySelector('.compare-report--ghost'), null);
    assert.equal(keys(), '2,1,3');
    assert.equal(r.draftKeys.join(','), '2,1,3');
    assert.deepEqual(applied, [], 'a drop changes the draft, not the comparison');
    assert.match(document.getElementById('live').textContent, /Dropped\. v22\.10, position 2 of 3/);
});

test('Escape during a drag puts the report back and keeps the mode', () => {
    const {r, keys, listEl, window, document} = setup();
    r.open();
    const fire = (target, type, x) => target.dispatchEvent(new window.MouseEvent(type, {bubbles: true, cancelable: true, clientX: x, clientY: 15, button: 0}));
    fire(listEl.querySelector('[data-reorder-key="1"] .compare-report-meta'), 'pointerdown', 50);
    fire(document, 'pointermove', 280);
    document.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    assert.equal(r.isEditing(), true);
    assert.equal(keys(), '1,2,3');
    assert.equal(document.querySelector('.compare-report--ghost'), null);
});

test('a report loaded or removed during the mode joins or leaves the draft', () => {
    const {r, setList} = setup();
    r.open();
    setList([e(3, 'v22.0', '2026-01-02'), e(1, 'v22.10', '2026-01-03'), e(4, 'v22.4', '2026-01-04')]);
    assert.equal(r.sync(), true);
    assert.equal(r.draftKeys.join(','), '1,3,4', 'the draft\'s order for what is left, the new one last');
    setList([e(1, 'v22.10')]);
    r.sync();
    assert.equal(r.isEditing(), false, 'one report left: nothing to arrange');
});
