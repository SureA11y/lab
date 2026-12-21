'use strict';

// The app's sections (run workflow, open report, compare, queue, saved) and the
// links of its menu. All of them stay in the page, one shown at a time, so each
// keeps what it holds; the address (#saved) and the browser's history say which.

const SECTIONS = [
    {mode: 'run', link: 'mode-run', pane: 'pane-run', title: 'Run workflow'},
    {mode: 'report', link: 'mode-open', pane: 'pane-open', title: 'Open report'},
    {mode: 'compare', link: 'mode-compare', pane: 'pane-compare', title: 'Compare'},
    {mode: 'queue', link: 'mode-queue', pane: 'pane-queue', title: 'Queue'},
    {mode: 'saved', link: 'mode-saved', pane: 'pane-saved', title: 'Saved'},
];
// Frames to wait for a section to be tall enough to scroll to where it was.
const SCROLL_FRAMES = 120;
const USER_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'];

/** The section an address names (#saved), or null. */
export function modeOfHash(hash) {
    return SECTIONS.find(({mode}) => hash === `#${mode}`)?.mode ?? null;
}

const isShown = (el) => !!el?.isConnected && el !== document.body && el.getClientRects().length > 0;

/**
 * -> { setActive }. `scroller()` is what scrolls the page; `closeDialog()`
 * closes the modal dialog on screen and says whether there was one.
 */
export function setupModeSwitch({initialMode, scroller = () => document.scrollingElement, closeDialog = () => false} = {}) {
    const defs = SECTIONS.map((s) => ({...s, link: document.getElementById(s.link), pane: document.getElementById(s.pane)}))
        .filter((d) => d.link && d.pane);

    // The run and report sections are required; the others are optional.
    if (defs.length < 2) return;

    const defOf = (mode) => defs.find((d) => d.mode === mode) || defs[0];
    const product = document.title;
    // Where each section was left: { top, focus }.
    const places = new Map();
    let current = null;
    // This entry's place in the history, to tell Back from Forward.
    let position = history.state?.at ?? 0;
    let scrolling = 0;

    function leave() {
        if (!current) return;
        const active = document.activeElement;
        places.set(current, {top: scroller()?.scrollTop ?? 0, focus: active?.closest('header') ? null : active});
    }

    /** Scrolls to where the section was, once what it draws makes it tall enough; the user moving ends it. */
    function scrollBack(top) {
        const turn = ++scrolling;
        const stop = () => { if (turn === scrolling) scrolling += 1; };
        for (const type of USER_MOVES) window.addEventListener(type, stop, {once: true, passive: true, capture: true});
        let frames = 0;
        let settled = 0;
        const step = () => {
            const box = scroller();
            if (turn === scrolling && box && settled < 3 && frames < SCROLL_FRAMES) {
                frames += 1;
                if (Math.abs(box.scrollTop - top) > 1) box.scrollTop = top;
                settled = Math.abs(box.scrollTop - top) > 1 ? 0 : settled + 1;
                requestAnimationFrame(step);
                return;
            }
            for (const type of USER_MOVES) window.removeEventListener(type, stop, {capture: true});
        };
        step();
    }

    /** Shows a section, and nothing else: its link, pane and title change before the listeners draw it. */
    function show(mode, {dispatch = true, fromClick = false} = {}) {
        if (mode !== current) {
            leave();
            scrolling += 1;
        }
        current = mode;
        document.documentElement.removeAttribute('data-initial-mode');
        for (const d of defs) {
            if (d.mode === mode) d.link.setAttribute('aria-current', 'page');
            else d.link.removeAttribute('aria-current');
            d.pane.hidden = d.mode !== mode;
        }
        document.title = `${defOf(mode).title} · ${product}`;
        // `fromClick`: a results area to draw again can wait a frame, so the
        // section is seen to change first. Calls from code draw at once.
        if (dispatch) document.dispatchEvent(new CustomEvent('a11ylab:modechange', {detail: {mode, fromClick}}));
    }

    /** Goes to a section, as a new entry of the history when it is another one. */
    function setActive(which, dispatch = true, moveFocus = true, {fromClick = false} = {}) {
        const {mode, link} = defOf(which);
        const changes = mode !== current;
        if (changes) history.pushState({at: ++position}, '', `#${mode}`);
        show(mode, {dispatch, fromClick});
        if (moveFocus) link.focus();
        if (changes && fromClick) scrollBack(places.get(mode)?.top ?? 0);
    }

    for (const d of defs) {
        d.link.addEventListener('click', (e) => {
            // With a modifier, the browser opens the section in a tab or window of its own.
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            setActive(d.mode, true, true, {fromClick: true});
        });
    }

    // Back, Forward, or an address typed.
    window.addEventListener('popstate', (e) => {
        const mode = modeOfHash(location.hash);
        const at = e.state?.at ?? position + 1;
        if (!mode) return;
        if (e.state?.at === undefined) history.replaceState({at}, '');
        if (mode === current) {
            position = at;
            return;
        }
        // A dialog is what Back leaves first: the section stays, and so does its entry.
        if (closeDialog()) {
            history.go(position - at);
            return;
        }
        position = at;
        show(mode, {fromClick: true});
        const {top = 0, focus = null} = places.get(mode) ?? {};
        const active = document.activeElement;
        // Focus elsewhere that stays on screen, such as in the chat, is left there.
        if (!isShown(active) || active.closest('nav')) (isShown(focus) ? focus : defOf(mode).link).focus({preventScroll: true});
        scrollBack(top);
    });
    // Each section goes back to where it was left, which the browser does not know.
    history.scrollRestoration = 'manual';

    const first = defOf(initialMode).mode;
    history.replaceState({at: position}, '', `#${first}`);
    show(first, {dispatch: false});

    return {setActive};
}
