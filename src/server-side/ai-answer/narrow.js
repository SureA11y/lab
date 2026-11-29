'use strict';

// The narrow walk (phase 2, group 4: WCAG 1.4.10 reflow, its visual side).
// The engine measures what scrolls sideways at 320 CSS pixels; this sees
// what it cannot: the page is drawn 320 pixels wide (a 1280 pixel window
// zoomed to 400%), and compared with the page as it was:
// - content lost: text shown at the full width that is not shown at 320,
//   not shown elsewhere either (a copy for small screens), and not behind a
//   control that shows it (a menu button);
// - text over text: two pieces of text drawn over each other at 320 that
//   were apart at the full width, with a picture of them at 320.
// The same comparison serves 1.4.4 (`zoom`: the page as 200% zoom draws
// it) and 1.4.12 (`css`: the text spacing applied).
// Then the window is put back to its size (the style removed); the pass checks the page is as it
// was (its fingerprint), as for the other walks.

const DEFAULTS = { width: 320, height: 640, settleMs: 700, max: 8 };

// 1.4.12's text spacing, as the criterion states it (and as the usual
// bookmarklets apply it): line height 1.5, paragraph spacing 2, letter
// spacing 0.12 and word spacing 0.16 times the font size.
const SPACING_CSS = '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }';
const STYLE_ID = '__a11yNarrowWalkStyle';
const KEY = '__a11yNarrowWalk';

// In the page: the blocks of text shown now, with their boxes. With `mark`,
// they are kept on the window, to compare after.
function readBlocks(key, mark) {
    const shown = (el) => { if (!el.isConnected) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
    const clip = (t, n = 160) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const SEL = 'p, li, h1, h2, h3, h4, h5, h6, td, th, dd, dt, blockquote, figcaption, label, a[href], button, caption, legend';
    const st = window[key] || (window[key] = {});
    if (mark) {
        st.blocks = [...document.querySelectorAll(SEL)].filter((el) => shown(el) && clip(el.innerText).length >= 3 && !el.closest('[aria-hidden="true"]'))
            .slice(0, 1500).map((el) => { const r = el.getBoundingClientRect(); return { el, text: clip(el.innerText), box: [r.left + scrollX, r.top + scrollY, r.width, r.height], lines: [...el.getClientRects()].slice(0, 20).map((q) => [q.left + scrollX, q.top + scrollY, q.width, q.height]) }; });
    }
    return st.blocks ? st.blocks.length : 0;
}

// In the page, at 320: what was lost, and what text is drawn over other text.
function compare(key, max) {
    const shown = (el) => { if (!el.isConnected) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
    const clip = (t, n = 160) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const selectorOf = (el) => { if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); const parts = []; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) { if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; } const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : []; parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : '')); } return parts.join(' > '); };
    const st = window[key] || {};
    const blocks = st.blocks || [];
    const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const shownText = squash(document.body ? document.body.innerText : '');
    const out = [];
    // Content lost: grouped by the outermost element that is no longer shown.
    const lost = new Map();
    for (const b of blocks) {
        if (shown(b.el) || b.text.length < 20) continue;
        if (b.el.closest('nav, header, [role=navigation], [role=menu], [role=menubar], [role=dialog], dialog, details')) continue;
        if (shownText.includes(squash(b.text).slice(0, 60))) continue;
        let root = b.el;
        while (root.parentElement && root.parentElement !== document.body && !shown(root.parentElement)) root = root.parentElement;
        if (!root.isConnected) continue;
        // Behind a control that shows it: one that names it, or one that
        // says it is collapsed, just before it.
        const prev = root.previousElementSibling;
        const toggle = (root.id && [...document.querySelectorAll('[aria-controls]')].some((c) => shown(c) && String(c.getAttribute('aria-controls')).split(/\s+/).includes(root.id)))
            || (prev && shown(prev) && (prev.matches('[aria-expanded]') || prev.querySelector('[aria-expanded]')));
        if (toggle) continue;
        if (!lost.has(root)) lost.set(root, []);
        lost.get(root).push(b.text);
    }
    for (const [root, texts] of lost) {
        if (out.length >= max) break;
        out.push({ kind: 'hidden', selector: selectorOf(root), html: root.outerHTML.slice(0, 1200), texts: texts.slice(0, 6) });
    }
    // Text over text: leaf blocks shown at 320 that overlap, apart before.
    const leaves = blocks.filter((b) => shown(b.el) && !blocks.some((o) => o !== b && b.el.contains(o.el) && shown(o.el)));
    const area = (r) => Math.max(0, r[2]) * Math.max(0, r[3]);
    const inter = (a, b) => { const x = Math.max(a[0], b[0]); const y = Math.max(a[1], b[1]); const w = Math.min(a[0] + a[2], b[0] + b[2]) - x; const h = Math.min(a[1] + a[3], b[1] + b[3]) - y; return w > 0 && h > 0 ? [x, y, w, h] : null; };
    // Compared line box by line box: a link that wraps has a box around both
    // its lines that covers its neighbours, though nothing is drawn over.
    const linesOf = (el) => [...el.getClientRects()].slice(0, 20).map((q) => [q.left + scrollX, q.top + scrollY, q.width, q.height]);
    const meet = (as, bs) => { let best = null; for (const p of as) for (const q of bs) { const x = inter(p, q); if (x && area(x) >= 40 && area(x) >= 0.25 * Math.min(area(p), area(q)) && (!best || area(x) > area(best))) best = x; } return best; };
    const now = leaves.slice(0, 600).map((b) => { const r = b.el.getBoundingClientRect(); return { ...b, at: [r.left + scrollX, r.top + scrollY, r.width, r.height], atLines: linesOf(b.el) }; });
    const seen = new Set();
    for (let i = 0; i < now.length && out.length < max; i++) {
        for (let j = i + 1; j < now.length && out.length < max; j++) {
            const a = now[i]; const b = now[j];
            if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
            if (!inter(a.at, b.at)) continue;
            const x = meet(a.atLines, b.atLines);
            if (!x) continue;
            if (meet(a.lines || [a.box], b.lines || [b.box])) continue;
            // Drawn there: what the page shows at the middle of the overlap is
            // one of the two (not something clipped away or covered by both).
            const cx = x[0] + x[2] / 2; const cy = x[1] + x[3] / 2;
            window.scrollTo(0, Math.max(0, cy - innerHeight / 2));
            const hit = document.elementFromPoint(cx - scrollX, cy - scrollY);
            if (!hit || !(a.el.contains(hit) || b.el.contains(hit))) continue;
            const k = a.text + '|' + b.text;
            if (seen.has(k)) continue;
            seen.add(k);
            const u = [Math.min(a.at[0], b.at[0]), Math.min(a.at[1], b.at[1])];
            u.push(Math.max(a.at[0] + a.at[2], b.at[0] + b.at[2]) - u[0], Math.max(a.at[1] + a.at[3], b.at[1] + b.at[3]) - u[1]);
            // A value typed in a field in the picture: kept, never sent.
            const typed = [...document.querySelectorAll('input, textarea')].some((f) => { const r = f.getBoundingClientRect(); const fb = [r.left + scrollX, r.top + scrollY, r.width, r.height]; return inter(fb, u) && (f.type === 'password' || (!['hidden', 'submit', 'button', 'reset', 'image', 'checkbox', 'radio', 'range', 'color', 'file'].includes(f.type) && f.value)); });
            out.push({ kind: 'overlap', selector: selectorOf(b.el), html: (a.el.outerHTML.slice(0, 500) + '\n' + b.el.outerHTML.slice(0, 500)), texts: [a.text, b.text], box: u.map(Math.round), ...(typed ? { typed: true } : {}) });
        }
    }
    return out;
}

/**
 * The walk. Resolves with { width, tried, places: [{ kind, selector, html,
 * texts, picture? }] }, never rejects; `tried` is the blocks compared.
 */
async function narrowWalk(page, options = {}) {
    const opt = { ...DEFAULTS, ...Object.fromEntries(Object.entries(options || {}).filter(([, v]) => v !== undefined)) };
    const result = { width: opt.width, tried: 0, places: [] };
    if (!page || typeof page.evaluate !== 'function' || typeof page.setViewport !== 'function' || typeof page.viewport !== 'function') return { ...result, error: 'not-possible' };
    const was = page.viewport();
    if (!was || !was.width) return { ...result, error: 'not-possible' };
    // `zoom`: the page as a browser zoomed to that much draws it (half the
    // width at 200%); `css`: a style applied at the page's own width.
    if (opt.zoom) opt.width = Math.round(was.width / opt.zoom);
    if (!opt.css && was.width <= opt.width) return { ...result, error: 'already-narrow' };
    result.width = opt.css ? was.width : opt.width;
    if (opt.css || opt.zoom) result.view = opt.css ? 'text spacing applied' : 'zoomed to ' + Math.round(opt.zoom * 100) + '%';
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const scroll = await page.evaluate(() => [window.scrollX, window.scrollY]).catch(() => [0, 0]);
    try {
        result.tried = await page.evaluate(readBlocks, KEY, true);
        if (opt.css) await page.evaluate((id, css) => { const st = document.createElement('style'); st.id = id; st.textContent = css; document.head.appendChild(st); }, STYLE_ID, opt.css);
        else await page.setViewport({ ...was, width: opt.width, height: opt.zoom ? was.height : opt.height });
        await wait(opt.settleMs);
        const found = await page.evaluate(compare, KEY, opt.max);
        for (const f of found) {
            if (f.kind === 'overlap' && typeof page.screenshot === 'function') {
                const [x, y, w, h] = f.box;
                const clip = { x: Math.max(0, x - 8), y: Math.max(0, y - 8), width: Math.min(result.width, w + 16), height: Math.min(600, h + 16), scale: 1 };
                try {
                    const data = await page.screenshot({ type: 'jpeg', quality: 60, clip, captureBeyondViewport: true, encoding: 'base64' });
                    if (data) f.picture = 'data:image/jpeg;base64,' + data;
                } catch { /* no picture */ }
            }
            result.places.push(f);
        }
    } catch (e) {
        result.error = String((e && e.message) || e).slice(0, 200);
    } finally {
        try {
            await page.evaluate((id) => { const st = document.getElementById(id); if (st) st.remove(); }, STYLE_ID);
            if (!opt.css) await page.setViewport(was);
            // Scrolled back, then a pause: what a scroll shows (a "back to
            // top" link) has time to hide again.
            await page.evaluate((key, s) => { delete window[key]; window.scrollTo(s[0], s[1]); }, KEY, scroll);
            await wait(opt.settleMs);
        } catch { /* checked by the pass's fingerprint */ }
    }
    return result;
}

module.exports = { narrowWalk, DEFAULTS, SPACING_CSS };
