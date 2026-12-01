'use strict';

/**
 * occurrence-pager.js (shared: the lab and the exported report)
 *
 * A finding's "View details" dialog, one occurrence at a time, as the
 * extension's cards show them: a pager over the list ("‹ Occurrence 2 of 60
 * ›"), the arrow keys moving it too. What every occurrence shares stays
 * above it; the page an occurrence was found on stays over it.
 *
 *   A11Y_OCCURRENCE_PAGER.enhance(dialogBody)   once its occurrences are drawn
 *
 * Browser: globalThis.A11Y_OCCURRENCE_PAGER. Node: module.exports.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.A11Y_OCCURRENCE_PAGER = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

    const PREV = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 6l-6 6 6 6"/></svg>';
    const NEXT = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"/></svg>';

    function nodesOf(body) {
        return Array.from(body.querySelectorAll('.occurrence-group > .example-node'));
    }

    // "Occurrence" or "Instance", as the list names its items.
    function wordOf(nodes) {
        const first = nodes[0] && nodes[0].querySelector('.example-node-header h3');
        const word = first ? String(first.textContent).trim().split(/\s+/)[0] : '';
        return /^instance$/i.test(word) ? 'Instance' : 'Occurrence';
    }

    function show(body, index) {
        const nodes = nodesOf(body);
        if (!nodes.length) return -1;
        const at = Math.max(0, Math.min(nodes.length - 1, index));
        nodes.forEach((node, i) => { node.hidden = i !== at; });
        // Only the page the shown one was found on.
        body.querySelectorAll('.occurrence-group').forEach((group) => {
            group.hidden = !group.contains(nodes[at]);
        });
        const bar = body.querySelector('.occ-pager-bar');
        if (bar) {
            bar.querySelector('.occ-pager-pos').textContent = bar.getAttribute('data-word') + ' ' + (at + 1) + ' of ' + nodes.length;
            bar.querySelector('.occ-pager-prev').disabled = at === 0;
            bar.querySelector('.occ-pager-next').disabled = at === nodes.length - 1;
        }
        body.setAttribute('data-occ-at', String(at));
        return at;
    }

    function step(body, by) {
        const at = Number(body.getAttribute('data-occ-at')) || 0;
        const next = show(body, at + by);
        // The new one read from its top.
        if (next !== at) body.scrollTo?.({ top: 0 });
        return next;
    }

    /** Pages the occurrences of a dialog body; one alone needs no pager. */
    function enhance(body) {
        // Once per body on this page. A body copied with its pager (an
        // exported report is a copy of the lab's page) has the pager's markup
        // but not its handlers: it is paged again, from its first.
        if (!body || body.__occPager) return false;
        const nodes = nodesOf(body);
        if (nodes.length < 2) return false;
        body.querySelectorAll('.occ-pager-bar').forEach((old) => old.remove());
        body.__occPager = true;
        body.setAttribute('data-occ-paged', 'true');
        const word = wordOf(nodes);
        const bar = body.ownerDocument.createElement('div');
        bar.className = 'occ-pager-bar';
        bar.setAttribute('role', 'group');
        bar.setAttribute('aria-label', word + 's');
        bar.setAttribute('data-word', word);
        bar.innerHTML =
            '<button type="button" class="occ-pager-btn occ-pager-prev" aria-label="Previous ' + word.toLowerCase() + '" title="Previous (←)">' + PREV + '</button>' +
            '<span class="occ-pager-pos" aria-live="polite"></span>' +
            '<button type="button" class="occ-pager-btn occ-pager-next" aria-label="Next ' + word.toLowerCase() + '" title="Next (→)">' + NEXT + '</button>';
        // Found on one page: its count is the pager's "of 60" again.
        const groups = body.querySelectorAll('.occurrence-group');
        if (groups.length === 1) groups[0].querySelector('.occurrence-group__count')?.setAttribute('hidden', '');
        const firstGroup = groups[0];
        firstGroup.parentNode.insertBefore(bar, firstGroup);
        bar.addEventListener('click', (event) => {
            if (event.target.closest('.occ-pager-prev')) step(body, -1);
            else if (event.target.closest('.occ-pager-next')) step(body, 1);
        });
        // ← and → (or [ and ]) in the dialog, but not in a field.
        const dialog = body.closest('dialog');
        if (dialog && !dialog.__occPagerKeys) {
            dialog.__occPagerKeys = true;
            dialog.addEventListener('keydown', (event) => {
                if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
                const tag = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : '';
                if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
                const paged = dialog.querySelector('.src-dialog-body[data-occ-paged="true"]');
                if (!paged) return;
                const back = event.key === 'ArrowLeft' || event.key === '[';
                if (!back && event.key !== 'ArrowRight' && event.key !== ']') return;
                event.preventDefault();
                step(paged, back ? -1 : 1);
            });
        }
        show(body, 0);
        return true;
    }

    return { enhance, show, step };
}));
