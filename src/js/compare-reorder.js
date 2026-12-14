'use strict';

// Arranging the reports in Compare (docs/design/compare-reorder-design.md).
//
// The chips show the order; a Reorder button opens a mode where it can be
// changed without the comparison being drawn again at every step: a report
// is dragged into place (mouse, touch or pen), or moved with its arrows or
// the arrow keys on its grip, or the whole list put in order by name or by
// date. Nothing changes until Apply; Cancel (or Escape) leaves the order as
// it was. The comparison is drawn once, with the order applied.
//
// While dragging, the chip itself stays in the list as a dashed slot where it
// will land, the others making room for it, and a copy of it follows the
// pointer. Where it lands is the chip under the pointer: before it in its
// left half, after it in its right half; between rows, the nearest chip.

const NAMES = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const START_DRAG_PX = 4;
const EDGE_PX = 64;
const MAX_SCROLL_PX = 18;

function reducedMotion() {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The order "By name" gives: natural, so v22.2 comes before v22.10. */
export function byName(entries) {
    return entries.slice().sort((a, b) => NAMES.compare(a.columnName || a.label || '', b.columnName || b.label || ''));
}

/** The order "By date" gives: oldest first, a report with no date last. */
export function byDate(entries) {
    return entries.slice().sort((a, b) => {
        if (!a.timestamp !== !b.timestamp) return a.timestamp ? -1 : 1;
        return String(a.timestamp || '').localeCompare(String(b.timestamp || ''));
    });
}

/** `list` with `key` moved to `to` (clamped). */
export function moveTo(list, key, to) {
    const from = list.findIndex((e) => String(e.key) === String(key));
    if (from < 0) return list.slice();
    const next = list.slice();
    const [item] = next.splice(from, 1);
    next.splice(Math.max(0, Math.min(next.length, to)), 0, item);
    return next;
}

/**
 * `els`: listEl (the chips' <ul>), barEl (the mode's bar), liveEl (a polite
 * live region), keysHintId (the id of the grip's key help).
 * `getList()`: the chips as the comparison has them (controller.list()).
 * `renderNormal()`: draws the chips outside the mode.
 * `onApply(keys, control)`: applies the order, when `canApply()` says the
 * comparison is free to change; `onChange()`: after the mode opens or closes.
 */
export function createCompareReorder({ listEl, barEl, liveEl, keysHintId, getList, renderNormal, onApply, onChange, formatDate, canApply = () => true }) {
    let original = null; // the order when the mode opened: [{ key, ... }]
    let draft = null;    // the order being made
    let drag = null;
    const doc = listEl.ownerDocument;

    const isEditing = () => draft !== null;
    const keysOf = (list) => list.map((e) => String(e.key));
    const changedCount = () => (draft ? draft.filter((e, i) => String(original[i] && original[i].key) !== String(e.key)).length : 0);
    const dirty = () => draft && keysOf(draft).join(',') !== keysOf(original).join(',');
    const nameOf = (e) => e.columnName || e.label || 'Report';

    function say(text) {
        if (!liveEl) return;
        liveEl.textContent = '';
        // A new node each time, so the same words said twice are said twice.
        const span = doc.createElement('span');
        span.textContent = text;
        liveEl.append(span);
    }

    // ---- the mode ----

    function open() {
        if (isEditing()) return;
        original = getList();
        if (original.length < 2) { original = null; return; }
        draft = original.slice();
        render();
        onChange && onChange(true);
        const grip = listEl.querySelector('.compare-report-grip');
        if (grip) grip.focus();
        say(`Reorder mode. ${draft.length} reports. Drag a report, or use the arrow keys on its handle. Apply when done.`);
    }

    function close({ focusButton = true } = {}) {
        if (!isEditing()) return;
        endDrag(true);
        original = null;
        draft = null;
        barEl.hidden = true;
        listEl.classList.remove('compare-reports--editing');
        renderNormal();
        onChange && onChange(false, { focusButton });
    }

    function cancel() {
        const had = dirty();
        close();
        say(had ? 'Reorder cancelled. The order is as it was.' : 'Reorder closed.');
    }

    async function apply(control) {
        if (!isEditing()) return;
        if (!dirty()) { close(); return; }
        // Not while the comparison is busy: the draft stays for later.
        if (!canApply()) return;
        const keys = keysOf(draft);
        close({ focusButton: false });
        await onApply(keys, control);
    }

    /** The list changed under the mode (a load, a removal): keep the draft's order for what is still there, the rest at the end. */
    function sync() {
        if (!isEditing()) return false;
        const now = getList();
        if (now.length < 2) { close({ focusButton: false }); return true; }
        const byKey = new Map(now.map((e) => [String(e.key), e]));
        const kept = draft.filter((e) => byKey.has(String(e.key))).map((e) => byKey.get(String(e.key)));
        const added = now.filter((e) => !draft.some((d) => String(d.key) === String(e.key)));
        draft = kept.concat(added);
        original = now;
        render();
        return true;
    }

    function setDraft(next, { focusKey = null, focusPart = 'grip', words = null } = {}) {
        draft = next;
        render();
        if (focusKey != null) {
            const li = [...listEl.children].find((el) => el.dataset.reorderKey === String(focusKey));
            let target = li && (focusPart === 'grip' ? li.querySelector('.compare-report-grip')
                : li.querySelector(`[data-reorder-step="${focusPart}"]`));
            if (target && target.disabled) target = li.querySelector('.compare-report-grip');
            if (target) target.focus();
        }
        if (words) say(words);
    }

    function positionWords(key) {
        const i = draft.findIndex((e) => String(e.key) === String(key));
        return `${nameOf(draft[i])}, position ${i + 1} of ${draft.length}.`;
    }

    // ---- drawing ----

    function render() {
        listEl.classList.add('compare-reports--editing');
        listEl.replaceChildren(...draft.map((entry, i) => chip(entry, i)));
        renderBar();
    }

    function chip(entry, i) {
        const li = doc.createElement('li');
        li.className = 'compare-report compare-report--draft';
        li.dataset.reorderKey = String(entry.key);
        const was = original.findIndex((e) => String(e.key) === String(entry.key));
        if (was !== i) li.classList.add('compare-report--moved');
        if (!entry.dated) li.classList.add('compare-report--undated');

        const grip = doc.createElement('button');
        grip.type = 'button';
        grip.className = 'compare-report-grip';
        grip.setAttribute('aria-label', `Move ${nameOf(entry)}, position ${i + 1} of ${draft.length}${was !== i ? `, was ${was + 1}` : ''}`);
        if (keysHintId) grip.setAttribute('aria-describedby', keysHintId);
        grip.innerHTML = '<svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true" focusable="false">'
            + [3, 8, 13].map((y) => `<circle cx="2.5" cy="${y}" r="1.4"/><circle cx="7.5" cy="${y}" r="1.4"/>`).join('') + '</svg>';

        const n = doc.createElement('span');
        n.className = 'compare-report-n';
        n.textContent = String(i + 1);
        n.setAttribute('aria-hidden', 'true');

        const meta = doc.createElement('span');
        meta.className = 'compare-report-meta';
        meta.textContent = [entry.label, entry.dated ? formatDate(entry.timestamp) : 'no date'].filter(Boolean).join(' · ');

        const moves = doc.createElement('span');
        moves.className = 'compare-report-move';
        for (const [step, glyph, word] of [[-1, '←', 'earlier'], [1, '→', 'later']]) {
            const b = doc.createElement('button');
            b.type = 'button';
            b.className = 'compare-report-arrow';
            b.dataset.reorderStep = String(step);
            b.setAttribute('aria-label', `Move ${nameOf(entry)} ${word}`);
            b.textContent = glyph;
            b.disabled = step < 0 ? i === 0 : i === draft.length - 1;
            moves.append(b);
        }
        li.append(grip, n, meta, moves);
        return li;
    }

    function renderBar() {
        barEl.hidden = false;
        const moved = changedCount();
        const count = barEl.querySelector('[data-reorder-count]');
        if (count) count.textContent = moved ? `${moved} of ${draft.length} reports in a new place` : 'No change yet';
        const applyBtn = barEl.querySelector('[data-reorder-apply]');
        if (applyBtn) applyBtn.disabled = !dirty();
        const reset = barEl.querySelector('[data-reorder-sort="reset"]');
        if (reset) reset.disabled = !dirty();
        const same = (list) => keysOf(list).join(',') === keysOf(draft).join(',');
        for (const [kind, sorter] of [['name', byName], ['date', byDate]]) {
            const b = barEl.querySelector(`[data-reorder-sort="${kind}"]`);
            if (b) b.setAttribute('aria-pressed', String(same(sorter(draft))));
        }
    }

    // ---- keyboard and buttons ----

    function stepMove(key, step, focusPart) {
        const i = draft.findIndex((e) => String(e.key) === String(key));
        const to = step === 'home' ? 0 : step === 'end' ? draft.length - 1 : i + step;
        if (i < 0 || to < 0 || to >= draft.length || to === i) return;
        // Said after the move, so the position is the new one.
        setDraft(moveTo(draft, key, to), { focusKey: key, focusPart });
        say(positionWords(key));
    }

    barEl.addEventListener('click', (e) => {
        const b = e.target.closest && e.target.closest('button');
        if (!b || !isEditing()) return;
        if (b.hasAttribute('data-reorder-cancel')) { cancel(); return; }
        if (b.hasAttribute('data-reorder-apply')) { apply(b); return; }
        const kind = b.getAttribute('data-reorder-sort');
        if (kind === 'name') setDraft(byName(draft), { words: 'Put in order by name.' });
        else if (kind === 'date') setDraft(byDate(draft), { words: 'Put in order by date, oldest first.' });
        else if (kind === 'reset') setDraft(original.slice(), { words: 'Back to the order as it was.' });
    });

    listEl.addEventListener('click', (e) => {
        if (!isEditing()) return;
        const b = e.target.closest && e.target.closest('[data-reorder-step]');
        if (!b) return;
        const li = b.closest('[data-reorder-key]');
        const step = Number(b.dataset.reorderStep);
        stepMove(li.dataset.reorderKey, step, String(step));
    });

    listEl.addEventListener('keydown', (e) => {
        if (!isEditing()) return;
        const grip = e.target.closest && e.target.closest('.compare-report-grip');
        if (!grip || drag) return;
        const key = grip.closest('[data-reorder-key]').dataset.reorderKey;
        const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1, Home: 'home', End: 'end' }[e.key];
        if (step === undefined) return;
        e.preventDefault();
        stepMove(key, step, 'grip');
    });

    // Escape: a drag first, then the mode.
    doc.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !isEditing()) return;
        if (drag) { e.preventDefault(); endDrag(true); say('Move cancelled.'); return; }
        const inside = listEl.contains(doc.activeElement) || barEl.contains(doc.activeElement);
        if (inside) { e.preventDefault(); cancel(); }
    });

    // ---- drag and drop ----

    function rectsOf() {
        return new Map([...listEl.children].map((li) => [li, li.getBoundingClientRect()]));
    }
    // The others slide to their new places rather than jump (FLIP).
    function animateFrom(before) {
        if (reducedMotion()) return;
        for (const [li, r] of before) {
            if (!li.isConnected) continue;
            const now = li.getBoundingClientRect();
            const dx = r.left - now.left, dy = r.top - now.top;
            if ((dx || dy) && typeof li.animate === 'function') {
                li.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 160, easing: 'cubic-bezier(.2, 0, 0, 1)' });
            }
        }
    }

    // Where the dragged chip goes for a pointer at (x, y): before or after
    // the chip under it, by which half; between rows, the nearest chip.
    function placeFor(x, y) {
        const others = [...listEl.children].filter((li) => li !== drag.li);
        if (!others.length) return null;
        const slot = drag.li.getBoundingClientRect();
        if (x >= slot.left && x <= slot.right && y >= slot.top && y <= slot.bottom) return null;
        let best = null, bestD = Infinity;
        for (const li of others) {
            const r = li.getBoundingClientRect();
            const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
            const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
            const d = dy * 4 + dx; // a row counts more than a column
            if (d < bestD) { bestD = d; best = { li, r }; }
        }
        const after = x > best.r.left + best.r.width / 2;
        return { li: best.li, after };
    }

    function placeAt(x, y) {
        const p = placeFor(x, y);
        if (!p) return;
        const ref = p.after ? p.li.nextElementSibling : p.li;
        // Already there: before what it is before.
        if (ref === drag.li || ref === drag.li.nextElementSibling) return;
        const before = rectsOf();
        listEl.insertBefore(drag.li, ref);
        animateFrom(before);
        renumber();
    }

    // Numbers follow the slot while dragging; everything else on drop.
    function renumber() {
        [...listEl.children].forEach((li, i) => {
            const n = li.querySelector('.compare-report-n');
            if (n) n.textContent = String(i + 1);
        });
    }

    function startDrag(e) {
        const li = drag.li;
        const r = li.getBoundingClientRect();
        const ghost = li.cloneNode(true);
        ghost.classList.add('compare-report--ghost');
        ghost.removeAttribute('data-reorder-key');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.querySelectorAll('button').forEach((b) => b.setAttribute('tabindex', '-1'));
        Object.assign(ghost.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0', zIndex: '1000', pointerEvents: 'none' });
        doc.body.append(ghost);
        drag.ghost = ghost;
        drag.offset = { x: drag.startX - r.left, y: drag.startY - r.top };
        drag.from = [...listEl.children].indexOf(li);
        drag.started = true;
        li.classList.add('compare-report--slot');
        listEl.classList.add('compare-reports--dragging');
        doc.documentElement.classList.add('compare-reorder-grabbing');
        say(`Picked up ${nameOf(draft[drag.from])}.`);
        scrollLoop();
    }

    function moveGhost() {
        drag.ghost.style.left = `${drag.x - drag.offset.x}px`;
        drag.ghost.style.top = `${drag.y - drag.offset.y}px`;
    }

    // Near the top or bottom of the window, the page scrolls, faster the
    // closer the pointer is to the edge.
    function scrollLoop() {
        if (!drag || !drag.started) return;
        const view = doc.defaultView;
        const h = view.innerHeight;
        let by = 0;
        if (drag.y < EDGE_PX) by = -Math.ceil(MAX_SCROLL_PX * (1 - drag.y / EDGE_PX));
        else if (drag.y > h - EDGE_PX) by = Math.ceil(MAX_SCROLL_PX * (1 - (h - drag.y) / EDGE_PX));
        if (by) {
            view.scrollBy(0, by);
            placeAt(drag.x, drag.y);
        }
        drag.frame = view.requestAnimationFrame(scrollLoop);
    }

    function endDrag(cancelled) {
        if (!drag) return;
        const d = drag;
        drag = null;
        doc.removeEventListener('pointermove', onMove);
        doc.removeEventListener('pointerup', onUp);
        doc.removeEventListener('pointercancel', onCancel);
        if (d.frame) doc.defaultView.cancelAnimationFrame(d.frame);
        if (!d.started) return;
        doc.documentElement.classList.remove('compare-reorder-grabbing');
        listEl.classList.remove('compare-reports--dragging');
        const finish = () => {
            if (d.ghost) d.ghost.remove();
            d.li.classList.remove('compare-report--slot');
            if (!isEditing()) return;
            const order = [...listEl.children].map((li) => li.dataset.reorderKey);
            const byKey = new Map(draft.map((e) => [String(e.key), e]));
            const next = order.map((k) => byKey.get(k)).filter(Boolean);
            if (!cancelled) {
                setDraft(next, { focusKey: d.key, words: `Dropped. ${positionWordsIn(next, d.key)}` });
            } else render(); // the draft is untouched: as it was

        };
        // The copy settles into the slot, then the slot is the chip again.
        if (!cancelled && d.ghost && !reducedMotion() && typeof d.ghost.animate === 'function' && d.li.isConnected) {
            const r = d.li.getBoundingClientRect();
            const g = d.ghost.getBoundingClientRect();
            const run = d.ghost.animate([{ transform: 'none' }, { transform: `translate(${r.left - g.left}px, ${r.top - g.top}px)` }], { duration: 140, easing: 'cubic-bezier(.2, 0, 0, 1)', fill: 'forwards' });
            run.onfinish = finish;
            run.oncancel = finish;
        } else finish();
        // The click that ends a drag is not a click on what is under it.
        const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
        doc.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => doc.removeEventListener('click', swallow, { capture: true }), 0);
    }
    function positionWordsIn(list, key) {
        const i = list.findIndex((e) => String(e.key) === String(key));
        return `${nameOf(list[i])}, position ${i + 1} of ${list.length}.`;
    }

    function onMove(e) {
        if (!drag || e.pointerId !== drag.pointerId) return;
        drag.x = e.clientX;
        drag.y = e.clientY;
        if (!drag.started) {
            if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < START_DRAG_PX) return;
            startDrag(e);
        }
        e.preventDefault();
        moveGhost();
        placeAt(drag.x, drag.y);
    }
    function onUp(e) {
        if (!drag || e.pointerId !== drag.pointerId) return;
        endDrag(false);
    }
    function onCancel(e) {
        if (!drag || e.pointerId !== drag.pointerId) return;
        endDrag(true);
    }

    listEl.addEventListener('pointerdown', (e) => {
        if (!isEditing() || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
        const li = e.target.closest && e.target.closest('[data-reorder-key]');
        if (!li || (e.target.closest('[data-reorder-step]'))) return;
        drag = { li, key: li.dataset.reorderKey, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, started: false };
        doc.addEventListener('pointermove', onMove, { passive: false });
        doc.addEventListener('pointerup', onUp);
        doc.addEventListener('pointercancel', onCancel);
    });

    return { open, close, cancel, apply, sync, isEditing, get draftKeys() { return draft ? keysOf(draft) : null; } };
}
