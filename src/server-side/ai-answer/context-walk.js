'use strict';

// The context walk (phase 2, group 3: WCAG 3.2.1 on focus, 3.2.2 on input).
// It acts on the page, so the pass's checks hold as for the other walks:
// - on focus: Tab through the page from the top (only Tab), and at each stop
//   see whether focusing it changed the context: a navigation (stopped at
//   the request, the page stays), a new window (window.open is caught and
//   opens nothing), focus moved elsewhere, a dialog that appeared;
// - on input: for each select, checkbox and radio button (not a form's
//   submit, never typed text), change it as a user would (its value, then
//   input and change events) and see the same, then put its value back.
// Every request that could change something on a server (not GET, HEAD or
// OPTIONS) is stopped, as in the open walk; focus and scroll are put back.

const DEFAULTS = { maxStops: 25, maxInputs: 10, settleMs: 400 };
const KEY = '__a11yContextWalk';

// (Each in-page function holds its own copy of what it needs: a page's
// content security policy may forbid building functions from text.)
// In the page: catches window.open and focus, counts dialogs.
function setUp(key) {
    const st = { opened: [], lastFocus: null, active: document.activeElement, scroll: [window.scrollX, window.scrollY] };
    st.open = window.open;
    window.open = function (url) { st.opened.push(String(url || '').slice(0, 200)); return null; };
    // Every element that received focus since the last snap, in order: the
    // first is the one Tab reached; a later one, focus moved by the page.
    st.focused = [];
    st.onFocus = (e) => { const t = e.composedPath ? e.composedPath()[0] : e.target; st.lastFocus = t; st.focused.push(t); };
    document.addEventListener('focus', st.onFocus, true);
    window[key] = st;
}

// In the page: what the page looks like now, to compare after an action.
function snap(key) {
    const st = window[key];
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const dialogs = [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]')].filter(shown).length;
    st.snap = { opened: st.opened.length, dialogs, url: location.href, title: document.title };
    st.lastFocus = null;
    st.focused = [];
}

// In the page: what changed since snap, for the element acted on.
function changes(key, sel) {
    const st = window[key];
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const target = sel ? document.querySelector(sel) : st.focused[0];
    const a = document.activeElement;
    const dialogs = [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]')].filter(shown);
    const out = [];
    if (st.opened.length > st.snap.opened) out.push('opened a new window (' + st.opened[st.opened.length - 1] + ')');
    if (dialogs.length > st.snap.dialogs) out.push('a dialog appeared ("' + String(dialogs[dialogs.length - 1].innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80) + '")');
    if (target && a && a !== document.body && a !== target && !target.contains(a)) out.push('focus moved to ' + a.tagName.toLowerCase() + ' "' + String(a.getAttribute('aria-label') || a.innerText || a.value || '').replace(/\s+/g, ' ').trim().slice(0, 60) + '"');
    if (document.title !== st.snap.title) out.push('the page title changed to "' + document.title.slice(0, 80) + '"');
    return out;
}

function tearDown(key) {
    const st = window[key];
    if (!st) return false;
    window.open = st.open;
    document.removeEventListener('focus', st.onFocus, true);
    if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();
    if (st.active && st.active !== document.body && st.active.isConnected && st.active.focus) st.active.focus({ preventScroll: true });
    window.scrollTo(st.scroll[0], st.scroll[1]);
    delete window[key];
    return true;
}

/**
 * The walk. `mode`: 'focus' (3.2.1) or 'input' (3.2.2). Resolves with
 * { mode, tried, events: [{ selector, name, kind, changes, wouldLeave }] },
 * never rejects; `events` holds only the actions that changed something.
 */
async function contextWalk(page, options = {}) {
    const opt = { ...DEFAULTS, ...Object.fromEntries(Object.entries(options || {}).filter(([, v]) => v !== undefined)) };
    const result = { mode: opt.mode, tried: 0, events: [] };
    if (!page || typeof page.evaluate !== 'function' || !page.keyboard) return { ...result, error: 'not-possible' };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const stopped = [];
    let intercepting = false;
    const onRequest = (req) => {
        if (typeof req.isInterceptResolutionHandled === 'function' && req.isInterceptResolutionHandled()) return;
        try {
            if (req.isNavigationRequest() && req.frame() === page.mainFrame()) { stopped.push(req.url()); req.abort('aborted'); }
            else if (!['GET', 'HEAD', 'OPTIONS'].includes(String(req.method()).toUpperCase())) { stopped.push(req.method() + ' ' + req.url()); req.abort('aborted'); }
            else req.continue();
        } catch { /* already handled */ }
    };
    try {
        if (typeof page.setRequestInterception === 'function') { await page.setRequestInterception(true); page.on('request', onRequest); intercepting = true; }
        await page.evaluate(setUp, KEY);
        if (opt.mode === 'focus') {
            await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); window.scrollTo(0, 0); });
            const seen = new Set();
            for (let i = 0; i < opt.maxStops; i++) {
                await page.evaluate(snap, KEY);
                const before = stopped.length;
                await page.keyboard.press('Tab');
                await wait(opt.settleMs);
                const stop = await page.evaluate((key) => {
                    const selectorOf = (el) => { if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); const parts = []; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) { if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; } const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : []; parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : '')); } return parts.join(' > '); };
                    const st = window[key];
                    const el = st.focused[0] || document.activeElement;
                    if (!el || el === document.body) return null;
                    return { selector: selectorOf(el), name: String(el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].innerText) || el.innerText || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 80), kind: el.tagName.toLowerCase() + (el.getAttribute('type') ? '[type=' + el.getAttribute('type') + ']' : '') };
                }, KEY).catch(() => null);
                if (!stop || seen.has(stop.selector)) break;
                seen.add(stop.selector);
                result.tried++;
                const found = await page.evaluate(changes, KEY, null).catch(() => []);
                const left = stopped.slice(before);
                if (found.length || left.length) result.events.push({ ...stop, changes: found, ...(left.length ? { wouldLeave: left.slice(0, 3) } : {}) });
            }
        } else {
            const inputs = await page.evaluate((max) => {
                const selectorOf = (el) => { if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); const parts = []; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) { if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; } const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : []; parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : '')); } return parts.join(' > '); };
                const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
                const out = [];
                for (const el of document.querySelectorAll('select, input[type=checkbox], input[type=radio]')) {
                    if (out.length >= max) break;
                    if (el.disabled || !shown(el) && !(el.labels && el.labels[0] && shown(el.labels[0]))) continue;
                    if (el.tagName === 'SELECT' && el.options.length < 2) continue;
                    // Its label, else what names it: aria-label, a title, a select's
                    // chosen option (an unlabelled menu shows it), its name.
                    const label = (el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute('aria-label') || el.getAttribute('title') || (el.tagName === 'SELECT' && el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : '') || el.name || '';
                    out.push({ selector: selectorOf(el), name: String(label).replace(/\s+/g, ' ').trim().slice(0, 80), kind: el.tagName.toLowerCase() + (el.getAttribute('type') ? '[type=' + el.getAttribute('type') + ']' : '') });
                }
                return out;
            }, opt.maxInputs);
            for (const inp of inputs) {
                result.tried++;
                await page.evaluate(snap, KEY);
                const before = stopped.length;
                // Change it as a user would; keep what it was.
                const was = await page.evaluate((sel) => {
                    const el = document.querySelector(sel);
                    if (!el) return null;
                    el.focus();
                    const was = el.tagName === 'SELECT' ? el.selectedIndex : el.checked;
                    if (el.tagName === 'SELECT') el.selectedIndex = (el.selectedIndex + 1) % el.options.length; else el.checked = !el.checked;
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                    return was;
                }, inp.selector).catch(() => null);
                if (was === null) continue;
                await wait(opt.settleMs);
                const found = await page.evaluate(changes, KEY, inp.selector).catch(() => []);
                const left = stopped.slice(before);
                if (found.length || left.length) result.events.push({ ...inp, changes: found, ...(left.length ? { wouldLeave: left.slice(0, 3) } : {}) });
                // Put its value back (quietly: no events, so nothing acts again).
                await page.evaluate((sel, was) => {
                    const el = document.querySelector(sel);
                    if (!el) return;
                    if (el.tagName === 'SELECT') el.selectedIndex = was; else el.checked = was;
                }, inp.selector, was).catch(() => {});
            }
        }
        await page.evaluate(tearDown, KEY).catch(() => {});
    } catch (e) {
        result.error = String((e && e.message) || e).slice(0, 200);
        try { await page.evaluate(tearDown, KEY); } catch { /* the fingerprint will say */ }
    } finally {
        if (intercepting) { page.off('request', onRequest); try { await page.setRequestInterception(false); } catch { /* the page is gone */ } }
    }
    return result;
}

module.exports = { contextWalk, DEFAULTS };
