'use strict';

// A shadow at each edge of a box that scrolls, while there is more past that
// edge: at the bottom while rows wait below, at the top once some have
// scrolled away, and at the sides of a table that scrolls sideways. The box
// gets data-scroll-shadow, and data-scroll-more names the edges with more
// past them ("top bottom left right", or empty); the stylesheets draw the
// shadows from those (the .scroll-shadow rules in results.css and
// report.css). A sticky caption or header at the top of the box keeps its
// place: the top shadow starts under it.
// Nothing here moves focus or changes what a box is to assistive technology:
// it sets data attributes and custom properties only.
// The app and the downloaded reports run it.

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.A11Y_SCROLL_SHADOW = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    // The boxes that take it: the results tables, the scan list and a merged
    // group's pages, the scan notes' and logs' boxes, the comparison's tables
    // and the code panes, the mode tabs on a narrow screen, and the chat.
    const BOXES = [
        '.table-container',
        '.scan-summary-list',
        '.scan-members__list',
        '.a11y-margins-wrap',
        '.a11y-cov-tablewrap',
        '.dsp-table-wrap',
        '.dsp-filter-list',
        '.dash-table-scroll',
        '.dash-grid-scroll',
        '.dash-chart-scroll',
        '.queue-table-wrap',
        '.live-totals-tagscroll',
        '.run-timeline__list',
        '.log-panel',
        '.src-dialog-body',
        '.axd-body',
        '.sr-preview-body',
        '.sr-asklist',
        '.steps-panel-edit',
        '.dash-csv-text',
        '.mode-switch',
        '.chat-log',
    ].join(', ');

    // Under a pixel of slack: a box scrolled to its end can stop a fraction
    // short of it at some zoom levels.
    const SLACK = 1;

    /** The edges of `box` with content past them, in the order top bottom left right. */
    function edgesOf(box) {
        const edges = [];
        const maxY = box.scrollHeight - box.clientHeight;
        const maxX = box.scrollWidth - box.clientWidth;
        if (maxY > SLACK) {
            const y = box.scrollTop;
            if (y > SLACK) edges.push('top');
            if (y < maxY - SLACK) edges.push('bottom');
        }
        if (maxX > SLACK) {
            // Right to left, scrollLeft runs from 0 to -maxX: the start is
            // the right-hand edge. Left and right name where the shadow is
            // drawn, so they are measured from the left.
            const rtl = box.ownerDocument?.defaultView?.getComputedStyle?.(box).direction === 'rtl';
            const fromLeft = rtl ? maxX + box.scrollLeft : box.scrollLeft;
            if (fromLeft > SLACK) edges.push('left');
            if (fromLeft < maxX - SLACK) edges.push('right');
        }
        return edges.join(' ');
    }

    // The height a sticky caption and header take at the top of the box: the
    // top shadow is drawn under them, not over them.
    function stickyTopOf(box) {
        const win = box.ownerDocument?.defaultView;
        if (!win || typeof box.getBoundingClientRect !== 'function') return 0;
        const top = box.getBoundingClientRect().top + box.clientTop;
        // From the top down, each one that starts where the last ended.
        const rects = Array.from(box.querySelectorAll(':scope > table > caption, :scope > table > thead'))
            .filter((el) => win.getComputedStyle(el).position === 'sticky')
            .map((el) => el.getBoundingClientRect())
            .filter((rect) => rect.height > 0)
            .sort((a, b) => a.top - b.top);
        let bottom = top;
        for (const rect of rects) {
            if (rect.top > bottom + 2) break;
            bottom = Math.max(bottom, rect.bottom);
        }
        return Math.max(0, Math.round(bottom - top));
    }

    // The scrollport's size, unrounded: clientWidth and clientHeight round a
    // box 54.5px tall up to 55, and an overlay that much bigger than the box
    // makes it scroll. A transformed box, whose rect is not its layout size,
    // keeps the rounded one.
    function scrollportOf(box) {
        const rect = typeof box.getBoundingClientRect === 'function' ? box.getBoundingClientRect() : null;
        const exact = (size, offset, client) => (rect && Math.abs(size - offset) < 1
            ? Math.min(client, size - (offset - client))
            : client);
        return {
            width: exact(rect ? rect.width : 0, box.offsetWidth, box.clientWidth),
            height: exact(rect ? rect.height : 0, box.offsetHeight, box.clientHeight),
        };
    }

    // The overlay the shadows are drawn on is as big as the box's scrollport,
    // and starts where its padding does. These are what it needs, read from
    // the box; null for a box not shown (in a closed dialog, say), measured
    // once it is.
    function metricsOf(box) {
        if (box.clientWidth === 0 && box.clientHeight === 0) return null;
        const cs = box.ownerDocument?.defaultView?.getComputedStyle?.(box);
        const px = (value) => parseFloat(value) || 0;
        // In a grid or among flex items the overlay is an item too: the gap
        // after it is taken back, so the items stay where they were. In a
        // row of flex items it takes its room back along the row.
        const flex = !!cs && /flex/.test(cs.display);
        const row = flex && !/column/.test(cs.flexDirection);
        const stacked = !!cs && (/grid/.test(cs.display) || flex);
        const port = scrollportOf(box);
        return {
            '--scroll-shadow-w': port.width + 'px',
            '--scroll-shadow-h': port.height + 'px',
            '--scroll-shadow-pt': (cs ? px(cs.paddingTop) : 0) + 'px',
            '--scroll-shadow-pl': (cs ? px(cs.paddingLeft) : 0) + 'px',
            '--scroll-shadow-pr': (cs ? px(cs.paddingRight) : 0) + 'px',
            '--scroll-shadow-under': stickyTopOf(box) + 'px',
            '--scroll-shadow-gap': (stacked ? px(row ? cs.columnGap : cs.rowGap) : 0) + 'px',
            '--scroll-shadow-row': row ? '1' : '0',
        };
    }

    function applyMetrics(box, metrics) {
        if (!metrics) return;
        for (const name of Object.keys(metrics)) {
            if (box.style.getPropertyValue(name) !== metrics[name]) box.style.setProperty(name, metrics[name]);
        }
    }

    /** Gives the overlay of `box` the size of its scrollport. */
    function measure(box) {
        applyMetrics(box, metricsOf(box));
    }

    /** Marks `box` with the edges that have more past them. */
    function sync(box) {
        if (!box.hasAttribute('data-scroll-shadow')) box.setAttribute('data-scroll-shadow', '');
        const edges = edgesOf(box);
        if (box.getAttribute('data-scroll-more') !== edges) box.setAttribute('data-scroll-more', edges);
    }

    /**
     * Gives every box under `root` that `selector` names its edge shadows:
     * those there now and those drawn later, kept up as they scroll, as their
     * size changes (a narrower window, a section opened) and as what is in
     * them changes.
     */
    function keepScrollShadows(root, selector = BOXES) {
        if (!root || typeof root.querySelectorAll !== 'function') return;
        // The window the boxes are in, for its observers and its frames.
        const win = (root.ownerDocument || root).defaultView || globalThis;
        const seen = new WeakSet();
        const later = typeof win.requestAnimationFrame === 'function' ? (fn) => win.requestAnimationFrame(fn) : (fn) => setTimeout(fn, 16);
        const pending = new Set();
        let queued = false;
        // Each time, the box is measured again, not only when an observer
        // saw it change size: a scrollbar that comes or goes changes its
        // scrollport and not the size the observers see, and an overlay
        // left too big would let the box scroll by the difference.
        // All are read, then all written: one layout for a batch of boxes.
        const flush = () => {
            queued = false;
            const boxes = Array.from(pending).filter((box) => box.isConnected);
            pending.clear();
            const metrics = boxes.map(metricsOf);
            boxes.forEach((box, i) => applyMetrics(box, metrics[i]));
            boxes.forEach(sync);
        };
        const queue = (box) => {
            pending.add(box);
            if (queued) return;
            queued = true;
            later(flush);
        };

        // Its own size and its children's: rows added, a section opened.
        // Its children are watched from the first time it is shown: a page
        // can hold many boxes in closed dialogs that are never opened.
        const shown = new WeakSet();
        const watchChildren = (box) => {
            if (!resized || !shown.has(box)) return;
            Array.prototype.forEach.call(box.children, (child) => resized.observe(child));
        };
        const resized = typeof win.ResizeObserver === 'function'
            ? new win.ResizeObserver((entries) => entries.forEach((entry) => {
                const target = entry.target;
                const box = seen.has(target) ? target : target.parentElement?.closest(selector);
                if (!box) return;
                if (box === target && !shown.has(box) && box.clientHeight > 0) {
                    shown.add(box);
                    watchChildren(box);
                }
                queue(box);
            }))
            : null;
        const adopt = (box) => {
            if (seen.has(box)) return;
            seen.add(box);
            box.addEventListener('scroll', () => queue(box), { passive: true });
            // Its border box: a scrollbar that comes or goes changes that,
            // not its content box.
            if (resized) resized.observe(box, { box: 'border-box' });
            queue(box);
        };
        const scan = () => root.querySelectorAll(selector).forEach(adopt);
        scan();

        if (typeof win.MutationObserver === 'function') {
            const holdsBox = (node) => node.nodeType === 1
                && (node.matches(selector) || !!node.querySelector(selector));
            let full = false;
            let scanQueued = false;
            new win.MutationObserver((records) => {
                for (const rec of records) {
                    const target = rec.target.nodeType === 1 ? rec.target : rec.target.parentElement;
                    const box = target && target.closest(selector);
                    if (box && seen.has(box)) {
                        if (rec.target === box) watchChildren(box);
                        queue(box);
                    }
                    if (!full && Array.prototype.some.call(rec.addedNodes, holdsBox)) full = true;
                }
                if (!full || scanQueued) return;
                scanQueued = true;
                later(() => {
                    scanQueued = false;
                    full = false;
                    scan();
                });
            }).observe(root, { childList: true, subtree: true });
        }
    }

    return { keepScrollShadows, sync, measure, edgesOf, BOXES };
});
