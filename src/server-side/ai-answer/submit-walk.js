'use strict';

// The submit walk (phase 2, group 3: WCAG 3.3.1 error identification, 3.3.3
// error suggestion). Only on test hosts (the step's `forms`, the server's
// A11Y_AI_FORM_HOSTS), as the paste probe. For each form on the page:
// - its fields are left empty, or given a value in a wrong format (an email
//   without "@", letters in a phone or number field), as a user might;
// - its submit button is pressed; every request that would leave the page
//   or change something on a server is stopped, so only what the page
//   itself checks is seen (errors only a server returns are not);
// - what the page then shows is recorded: the browser's own messages
//   (validationMessage), text that appeared, fields marked aria-invalid and
//   the text they are described by, where focus went, and a picture;
// - the values are put back (with no events). Messages the page's script
//   added may stay: the pass's fingerprint says so, as for the other walks.

const DEFAULTS = { maxForms: 5, settleMs: 600 };
const KEY = '__a11ySubmitWalk';

// In the page: the forms to try, each with a selector.
function formsOf(max) {
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const selectorOf = (el) => { if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id); const parts = []; for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) { if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; } const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : []; parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : '')); } return parts.join(' > '); };
    const out = [];
    for (const f of document.querySelectorAll('form')) {
        if (out.length >= max) break;
        if (!shown(f)) continue;
        const fields = [...f.elements].filter((e) => e.matches('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]):not([type=checkbox]):not([type=radio]):not([type=file]), textarea') && shown(e) && !e.disabled && !e.readOnly);
        const submit = [...f.querySelectorAll('button:not([type]), button[type=submit], input[type=submit], input[type=image]')].find(shown) || null;
        // A search box alone is not a form a user corrects.
        if (!fields.length || !submit || (fields.length === 1 && (fields[0].type === 'search' || f.getAttribute('role') === 'search'))) continue;
        out.push({ selector: selectorOf(f), submit: selectorOf(submit), html: f.outerHTML.slice(0, 1500) });
    }
    return out;
}

// In the page: fills the form's fields wrongly, marks what is shown, then
// presses submit. Returns the fields as tried.
function tryForm(key, sel, submitSel) {
    const f = document.querySelector(sel);
    const submit = document.querySelector(submitSel);
    if (!f || !submit) return null;
    const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
    const deepAll = () => { const out = []; const walk = (root) => { for (const el of root.querySelectorAll('*')) { out.push(el); if (el.shadowRoot) walk(el.shadowRoot); } }; walk(document.body || document.documentElement); return out; };
    const st = { invalid: [], before: new WeakSet(deepAll().filter(shown)), active: document.activeElement, scroll: [window.scrollX, window.scrollY] };
    st.onInvalid = (e) => { st.invalid.push(e.target); };
    document.addEventListener('invalid', st.onInvalid, true);
    const fields = [...f.elements].filter((e) => e.matches('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]):not([type=checkbox]):not([type=radio]):not([type=file]), textarea') && shown(e) && !e.disabled && !e.readOnly);
    st.fields = fields.map((e) => {
        const type = (e.getAttribute('type') || e.tagName.toLowerCase()).toLowerCase();
        const name = (e.labels && e.labels[0] && e.labels[0].innerText) || e.getAttribute('aria-label') || e.getAttribute('placeholder') || e.name || '';
        // A wrong format where the field says what it expects; else empty.
        const wrong = type === 'email' || /e-?mail/i.test(name + e.name) ? 'name.example.com' : type === 'tel' || /phone|mobile/i.test(name + e.name) ? 'abc' : type === 'url' ? 'not a web address' : e.getAttribute('pattern') ? '!!' : '';
        const was = e.value;
        e.value = wrong;
        if (type === 'number' && wrong) e.value = '';
        e.dispatchEvent(new Event('input', { bubbles: true }));
        e.dispatchEvent(new Event('change', { bubbles: true }));
        return { el: e, was, tried: e.value, type, name: String(name).replace(/\s+/g, ' ').trim().slice(0, 80), ariaInvalid: e.getAttribute('aria-invalid'), border: getComputedStyle(e).borderTopColor };
    });
    st.hadValues = st.fields.some((x) => x.was) || fields.some((e) => e.type === 'password');
    window[key] = st;
    submit.click();
    return st.fields.map((x) => ({ type: x.type, name: x.name, tried: x.tried }));
}

// In the page: what the page shows after the press.
function readOutcome(key, sel) {
    const st = window[key];
    const f = document.querySelector(sel);
    if (!st || !f) return null;
    const clip = (t, n = 200) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const shown = (el) => { if (!el.isConnected) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
    const deepAll = () => { const out = []; const walk = (root) => { for (const el of root.querySelectorAll('*')) { out.push(el); if (el.shadowRoot) walk(el.shadowRoot); } }; walk(document.body || document.documentElement); return out; };
    const fresh = deepAll().filter((el) => shown(el) && !st.before.has(el) && clip(el.innerText));
    const appeared = fresh.filter((el) => !fresh.some((o) => o !== el && o.contains(el))).slice(0, 8).map((el) => ({ text: clip(el.innerText, 300), role: el.getAttribute('role'), live: el.getAttribute('aria-live') }));
    const byIds = (el, attr) => String(el.getAttribute(attr) || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)).filter(Boolean);
    const fields = st.fields.map((x) => {
        const e = x.el;
        const cs = getComputedStyle(e);
        return {
            name: x.name, type: x.type, tried: x.tried,
            ...(st.invalid.includes(e) ? { browserMessage: clip(e.validationMessage, 200) } : {}),
            ...(e.getAttribute('aria-invalid') !== x.ariaInvalid ? { ariaInvalid: e.getAttribute('aria-invalid') } : {}),
            ...(byIds(e, 'aria-describedby').length ? { describedBy: clip(byIds(e, 'aria-describedby').map((d) => d.innerText || d.textContent).join(' '), 300) } : {}),
            ...(byIds(e, 'aria-errormessage').length ? { errorMessage: clip(byIds(e, 'aria-errormessage').map((d) => d.innerText || d.textContent).join(' '), 300) } : {}),
            ...(cs.borderTopColor !== x.border ? { borderNow: cs.borderTopColor } : {}),
        };
    });
    const a = document.activeElement;
    const box = f.getBoundingClientRect();
    return {
        fields,
        appeared,
        focus: a && a !== document.body && a !== st.active ? clip(a.getAttribute('aria-label') || (a.labels && a.labels[0] && a.labels[0].innerText) || a.innerText || a.tagName, 100) : null,
        hadValues: st.hadValues,
        box: [Math.round(box.left + scrollX), Math.round(box.top + scrollY), Math.round(box.width), Math.round(box.height)],
    };
}

// In the page: the values back (no events), focus and scroll back.
function putBack(key) {
    const st = window[key];
    if (!st) return;
    document.removeEventListener('invalid', st.onInvalid, true);
    for (const x of st.fields) x.el.value = x.was;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (st.active && st.active !== document.body && st.active.isConnected && st.active.focus) st.active.focus({ preventScroll: true });
    window.scrollTo(st.scroll[0], st.scroll[1]);
    delete window[key];
}

/**
 * The walk. Resolves with { tried, forms: [{ selector, html, fields,
 * appeared, focus, stopped, picture? }], silent }, never rejects. `forms`
 * holds only forms where the page showed something; `silent` counts those
 * where it showed nothing (their errors, if any, come from a server).
 */
async function submitWalk(page, options = {}) {
    const opt = { ...DEFAULTS, ...Object.fromEntries(Object.entries(options || {}).filter(([, v]) => v !== undefined)) };
    const result = { tried: 0, forms: [], silent: 0 };
    if (!page || typeof page.evaluate !== 'function') return { ...result, error: 'not-possible' };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const stopped = [];
    let intercepting = false;
    const onRequest = (req) => {
        if (typeof req.isInterceptResolutionHandled === 'function' && req.isInterceptResolutionHandled()) return;
        try {
            if (req.isNavigationRequest() && req.frame() === page.mainFrame()) { stopped.push(req.method() + ' ' + req.url()); req.abort('aborted'); }
            else if (!['GET', 'HEAD', 'OPTIONS'].includes(String(req.method()).toUpperCase())) { stopped.push(req.method() + ' ' + req.url()); req.abort('aborted'); }
            else req.continue();
        } catch { /* already handled */ }
    };
    try {
        if (typeof page.setRequestInterception === 'function') { await page.setRequestInterception(true); page.on('request', onRequest); intercepting = true; }
        else return { ...result, error: 'not-possible' };
        const forms = await page.evaluate(formsOf, opt.maxForms);
        for (const form of forms) {
            result.tried++;
            const before = stopped.length;
            const tried = await page.evaluate(tryForm, KEY, form.selector, form.submit).catch(() => null);
            if (!tried) continue;
            await wait(opt.settleMs);
            const out = await page.evaluate(readOutcome, KEY, form.selector).catch(() => null);
            const left = stopped.slice(before, before + 3);
            if (out && (out.appeared.length || out.fields.some((x) => x.browserMessage || x.ariaInvalid || x.borderNow))) {
                let picture = null;
                if (!out.hadValues && typeof page.screenshot === 'function' && out.box[2] > 0 && out.box[3] > 0) {
                    try {
                        const data = await page.screenshot({ type: 'jpeg', quality: 60, clip: { x: Math.max(0, out.box[0] - 8), y: Math.max(0, out.box[1] - 8), width: Math.min(1200, out.box[2] + 16), height: Math.min(900, out.box[3] + 16), scale: 1 }, captureBeyondViewport: true, encoding: 'base64' });
                        if (data) picture = 'data:image/jpeg;base64,' + data;
                    } catch { /* no picture */ }
                }
                result.forms.push({ selector: form.selector, html: form.html, fields: out.fields, appeared: out.appeared, focus: out.focus, ...(left.length ? { stopped: left } : {}), ...(picture ? { picture } : {}), ...(out.hadValues ? { pictureNotSent: 'the form held values before the lab tried it' } : {}) });
            } else result.silent++;
            await page.evaluate(putBack, KEY).catch(() => {});
            await wait(opt.settleMs / 2);
        }
    } catch (e) {
        result.error = String((e && e.message) || e).slice(0, 200);
        try { await page.evaluate(putBack, KEY); } catch { /* the fingerprint will say */ }
    } finally {
        if (intercepting) { page.off('request', onRequest); try { await page.setRequestInterception(false); } catch { /* the page is gone */ } }
    }
    return result;
}

module.exports = { submitWalk, DEFAULTS };
