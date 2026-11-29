'use strict';

// The hover walk (phase 2, group 3: WCAG 1.4.13 content on hover or focus).
// For each element that may show content on hover or focus (a tooltip, a
// popover: an element described by a hidden one, one with a hidden child or
// sibling, one marked as a tooltip's trigger), it hovers the element, or
// focuses it, sees what appears that was not shown before, and measures
// what 1.4.13 asks of it:
// - dismissable: Escape hides it, the pointer and focus left where they are;
// - hoverable: the pointer can move onto it and it stays (content shown on
//   hover only);
// - persistent: it stays after a wait, the pointer still there;
// and whether it covers other content. Then it moves the pointer away and
// gives focus back. The pass checks the page is as it was (viewChanges), as
// for the other walks.

const DEFAULTS = { maxTriggers: 12, settleMs: 300, persistMs: 1500 };

const KEY = '__a11yHoverWalk';

/** The elements that may show content on hover or focus, with a selector each. */
async function triggersOf(page, max) {
    return page.evaluate((key, max) => {
        const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0; };
        const hidden = (el) => !shown(el);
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
        const byIds = (el, attr) => String(el.getAttribute(attr) || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)).filter(Boolean);
        const out = [];
        // (Children of a tooltip component, such as Shoelace's <sl-button>
        // inside <sl-tooltip content="...">, are triggers too.)
        const tipComponent = (e) => !!e && e.tagName.includes('-') && /tip|popover|hint/i.test(e.tagName);
        const slotted = [...document.querySelectorAll('*')].filter(tipComponent).flatMap((e) => [...e.children]);
        for (const el of new Set([...document.querySelectorAll('a[href], button, [role=button], [tabindex], input, [aria-describedby], [data-tooltip], [data-tippy-content], [data-bs-toggle="tooltip"], [data-toggle="tooltip"], abbr, span, img'), ...slotted])) {
            if (out.length >= max * 4) break;
            if (!shown(el) || el.closest('[aria-hidden="true"], [hidden]')) continue;
            const reasons = [];
            if (byIds(el, 'aria-describedby').some(hidden)) reasons.push('described by a hidden element');
            if (el.hasAttribute('data-tooltip') || el.hasAttribute('data-tippy-content') || /tooltip/.test(el.getAttribute('data-bs-toggle') || el.getAttribute('data-toggle') || '')) reasons.push('marked as a tooltip trigger');
            const near = [...el.children, ...(el.nextElementSibling ? [el.nextElementSibling] : [])].filter((c) => c.nodeType === 1 && hidden(c) && String(c.textContent || '').trim() && /tooltip|popover|tip|hint|dropdown|flyout|bubble/i.test(c.className + ' ' + (c.getAttribute('role') || '')));
            if (near.length) reasons.push('a hidden tooltip next to it');
            // Controls whose tooltip is made by script when hovered: icon-only
            // controls (they often carry one) and controls inside a tooltip
            // component (<sl-tooltip>, a "tooltip" wrapper).
            if (el.matches('a[href], button, [role=button]') && !String(el.innerText || '').trim() && (el.getAttribute('aria-label') || el.querySelector('img, svg, i'))) reasons.push('an icon-only control');
            if (el.parentElement && (el.parentElement.closest('[class*="tooltip" i], sl-tooltip, [data-tooltip], tool-tip') || tipComponent(el.parentElement))) reasons.push('inside a tooltip component');
            if (!reasons.length) continue;
            out.push({ focusable: el.matches('a[href], button, input, select, textarea, [tabindex]') || el.tagName.includes('-'), selector: selectorOf(el), html: el.outerHTML.slice(0, 800), name: String(el.getAttribute('aria-label') || el.innerText || el.getAttribute('alt') || (el.parentElement && el.parentElement.getAttribute('content')) || '').replace(/\s+/g, ' ').trim().slice(0, 80), reasons });
        }
        // Signs of a tooltip first; an icon-only control alone last.
        const weight = (t) => (t.reasons.some((r) => r !== 'an icon-only control') ? 1 : 0);
        return out.sort((a, b) => weight(b) - weight(a)).slice(0, max);
    }, KEY, max);
}

// Marks what is shown now, so what appears after can be told apart.
const markShown = (page, add = false) => page.evaluate((key, add) => {
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
    // Every element, open shadow roots included (a web component draws its
    // tooltip inside one).
    const deepAll = () => { const out = []; const walk = (root) => { for (const el of root.querySelectorAll('*')) { out.push(el); if (el.shadowRoot) walk(el.shadowRoot); } }; walk(document.body || document.documentElement); return out; };
    window[key] = window[key] || {};
    const now = deepAll().filter(shown);
    if (add && window[key].before) for (const el of now) window[key].before.add(el);
    else window[key].before = new WeakSet(now);
}, KEY, add);

// What appeared since markShown: the outermost newly shown elements with text
// or an image, other than the trigger itself (a tooltip inside it counts:
// it was hidden before). Kept on the window, to check later whether they
// still show.
const appeared = (page, triggerSel) => page.evaluate((key, sel) => {
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
    // Every element, open shadow roots included (a web component draws its
    // tooltip inside one).
    const deepAll = () => { const out = []; const walk = (root) => { for (const el of root.querySelectorAll('*')) { out.push(el); if (el.shadowRoot) walk(el.shadowRoot); } }; walk(document.body || document.documentElement); return out; };
    const st = window[key] || {};
    const trigger = document.querySelector(sel);
    // (Not what is too small to see: text hidden for screen readers.)
    const fresh = deepAll().filter((el) => shown(el) && el.getBoundingClientRect().width >= 4 && el.getBoundingClientRect().height >= 4 && !(st.before && st.before.has(el)) && el !== trigger && !el.contains(trigger) && (String(el.innerText || '').trim() || el.querySelector('img, svg')));
    const top = fresh.filter((el) => !fresh.some((o) => o !== el && o.contains(el))).slice(0, 3);
    st.content = top;
    return top.map((el) => {
        const r = el.getBoundingClientRect();
        // Whether it covers other content: what is drawn at its corners and
        // middle, under it, is not part of it.
        const points = [[r.left + 2, r.top + 2], [r.right - 2, r.top + 2], [r.left + r.width / 2, r.top + r.height / 2]];
        el.style.setProperty('pointer-events', 'none', 'important');
        // (Not the content's own containers: they hold it, it covers nothing of theirs.)
        const under = points.map(([x, y]) => document.elementFromPoint(x, y)).filter((u) => u && u !== document.body && u !== document.documentElement && !el.contains(u) && !u.contains(el) && String(u.innerText || '').trim());
        el.style.removeProperty('pointer-events');
        return { text: String(el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200), tag: el.tagName.toLowerCase(), role: el.getAttribute('role'), box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], coversOther: under.length > 0 };
    });
}, KEY, triggerSel);

// Whether the content that appeared still shows (the elements themselves).
const stillShown = (page) => page.evaluate((key) => {
    const shown = (el) => { if (!el.isConnected) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
    const st = window[key] || {};
    return (st.content || []).some(shown);
}, KEY);

/**
 * The walk. Resolves with { triggers: [{ selector, name, reasons, how,
 * content, escapeHides, hoverable, persistent }], tried }, never rejects.
 */
async function hoverWalk(page, options = {}) {
    const opt = { ...DEFAULTS, ...Object.fromEntries(Object.entries(options || {}).filter(([, v]) => v !== undefined)) };
    const result = { triggers: [], tried: 0 };
    if (!page || typeof page.evaluate !== 'function' || !page.mouse || !page.keyboard) return { ...result, error: 'not-possible' };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let candidates = [];
    // A control before the wrapper around it, so the content it shows is
    // reported under the control.
    try { candidates = (await triggersOf(page, opt.maxTriggers)).sort((a, b) => b.focusable - a.focusable); } catch (e) { return { ...result, error: String(e && e.message || e).slice(0, 200) }; }
    const active = await page.evaluate(() => { const a = document.activeElement; return a && a !== document.body ? (a.id ? '#' + CSS.escape(a.id) : null) : null; }).catch(() => null);
    const scroll = await page.evaluate(() => [window.scrollX, window.scrollY]).catch(() => [0, 0]);
    const seenContent = new Set();
    for (const t of candidates) {
        result.tried++;
        try {
            await page.mouse.move(0, 0);
            await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
            // Scroll to it first, and note what shows after a pause: what a
            // scroll shows (a "back to top" link) or what changes by itself
            // (a rotating slide) is then not taken for content on hover.
            await page.evaluate((sel) => { const el = document.querySelector(sel); if (el) el.scrollIntoView({ block: 'center' }); }, t.selector);
            await wait(opt.settleMs);
            await markShown(page);
            await wait(opt.settleMs);
            await markShown(page, true);
            let how = 'hover';
            await page.hover(t.selector);
            await wait(opt.settleMs);
            let content = await appeared(page, t.selector);
            if (!content.length) {
                how = 'focus';
                await page.mouse.move(0, 0);
                await page.focus(t.selector).catch(() => {});
                await wait(opt.settleMs);
                content = await appeared(page, t.selector);
            }
            if (!content.length) continue;
            // The same content shown by an element inside another trigger (a
            // button in its wrapper) is asked about once.
            const said = content.map((c) => c.text).join('|');
            if (seenContent.has(said)) continue;
            seenContent.add(said);
            await wait(opt.persistMs);
            const persistent = await stillShown(page);
            let hoverable = null;
            if (how === 'hover') {
                const [x, y, w, h] = content[0].box;
                await page.mouse.move(x + w / 2, y + h / 2, { steps: 5 });
                await wait(opt.settleMs);
                hoverable = await stillShown(page);
                await page.hover(t.selector);
                await wait(opt.settleMs);
            }
            await page.keyboard.press('Escape');
            await wait(opt.settleMs);
            const escapeHides = !(await stillShown(page));
            result.triggers.push({ ...t, how, content, persistent, hoverable, escapeHides });
        } catch {
            // A trigger that could not be hovered or focused is left out.
        }
    }
    // Put back: the pointer away, focus where it was, the scroll.
    try {
        await page.mouse.move(0, 0);
        await page.evaluate((sel, s) => {
            const a = document.activeElement;
            if (a && a !== document.body && a.blur) a.blur();
            if (sel) { const el = document.querySelector(sel); if (el) el.focus({ preventScroll: true }); }
            window.scrollTo(s[0], s[1]);
        }, active, scroll);
        await wait(opt.settleMs);
        await page.evaluate((key) => { delete window[key]; }, KEY);
    } catch { /* checked by the pass's fingerprint */ }
    return result;
}

module.exports = { hoverWalk, triggersOf, DEFAULTS };
