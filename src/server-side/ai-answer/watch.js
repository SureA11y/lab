'use strict';

// The watch (phase 2, group 3: WCAG 2.2.2 pause, stop, hide). Nothing is
// pressed or moved: the page is looked at three times over a few seconds,
// and what changed by itself (text, a picture, a position) is moving or
// updating content a script drives: a carousel on a timer, a ticker, a feed.
// CSS animations are left to the engine's own check (moving-content-pausable).
// With it, the page's controls named for pausing, stopping or hiding.

const DEFAULTS = { looks: 3, gapMs: 3000, max: 5 };
const KEY = '__a11yWatch';

function look(key) {
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
    const st = window[key] || (window[key] = { ids: new WeakMap(), next: 1, looks: [] });
    const now = new Map();
    for (const el of document.querySelectorAll('body *')) {
        if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue;
        if (!st.ids.has(el)) st.ids.set(el, st.next++);
        const id = st.ids.get(el);
        if (!shown(el)) { now.set(id, null); continue; }
        const r = el.getBoundingClientRect();
        // Its own text (not its children's), its picture, where it is on the page.
        const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(' ').replace(/\s+/g, ' ').trim();
        now.set(id, [own, el.currentSrc || el.getAttribute('src') || '', Math.round(r.left + scrollX), Math.round(r.top + scrollY)].join('|'));
    }
    st.looks.push(now);
}

function changed(key, max) {
    const st = window[key];
    if (!st || st.looks.length < 2) return [];
    const first = st.looks[0];
    const ids = new Set();
    for (const l of st.looks.slice(1)) for (const [id, v] of l) if (first.has(id) && first.get(id) !== v) ids.add(id);
    const els = [...document.querySelectorAll('body *')].filter((el) => ids.has(st.ids.get(el)));
    // Moved by a CSS animation or transition: the engine's own check asks.
    const animated = new Set((document.getAnimations ? document.getAnimations() : []).map((a) => a.effect && a.effect.target).filter(Boolean));
    const moving = els.filter((el) => ![...animated].some((t) => t === el || t.contains(el)));
    // The containers of what changed: the nearest region-like ancestor.
    const box = (el) => el.closest('[aria-roledescription="carousel" i], [class*=carousel i]:not([class*=item i]):not([class*=slide i])') || el.closest('[role=region], [role=marquee], [role=timer], [role=log], [aria-live], section, article, aside, [class*=carousel i], [class*=slider i], [class*=ticker i], [class*=banner i], ul, ol') || el.parentElement || el;
    const groups = new Map();
    for (const el of moving) { const b = box(el); if (b === document.body) continue; if (!groups.has(b)) groups.set(b, []); groups.get(b).push(el); }
    const tops = [...groups.keys()].filter((b) => ![...groups.keys()].some((o) => o !== b && o.contains(b)));
    const selectorOf = (el) => { if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); const parts = []; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) { if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; } const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : []; parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : '')); } return parts.join(' > '); };
    const clip = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const controls = [...document.querySelectorAll('button, a[href], [role=button], input[type=checkbox]')].map((c) => ({ c, name: clip(c.getAttribute('aria-label') || c.innerText || c.value || c.title, 60) })).filter(({ name }) => /\b(pause|stop|play|hide|freeze|start|animation|motion|rotation)\b/i.test(name));
    return tops.slice(0, max).map((b) => ({
        selector: selectorOf(b),
        html: b.outerHTML.slice(0, 1200),
        text: clip(b.innerText, 600),
        what: [...new Set(groups.get(b).map((el) => (el.tagName === 'IMG' ? 'a picture' : 'text or position')))],
        changedCount: groups.get(b).length,
        // Its controls: in it, or in the section or carousel around it (a
        // carousel's buttons sit beside its slides).
        controls: controls.filter(({ c }) => (b.closest('section, article, [aria-roledescription="carousel" i], [class*=carousel i]') || b).contains(c)).map(({ name }) => name).slice(0, 5),
        pageControls: controls.map(({ name }) => name).slice(0, 8),
    }));
}

/** Watches the page; resolves with { changed: [...] }, never rejects. */
async function watchPage(page, options = {}) {
    const opt = { ...DEFAULTS, ...Object.fromEntries(Object.entries(options || {}).filter(([, v]) => v !== undefined)) };
    if (!page || typeof page.evaluate !== 'function') return { changed: [], error: 'not-possible' };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        for (let i = 0; i < opt.looks; i++) {
            if (i) await wait(opt.gapMs);
            await page.evaluate(look, KEY);
        }
        const out = await page.evaluate(changed, KEY, opt.max);
        await page.evaluate((key) => { delete window[key]; }, KEY);
        return { changed: out, seconds: ((opt.looks - 1) * opt.gapMs) / 1000 };
    } catch (e) {
        return { changed: [], error: String((e && e.message) || e).slice(0, 200) };
    }
}

module.exports = { watchPage, DEFAULTS };
