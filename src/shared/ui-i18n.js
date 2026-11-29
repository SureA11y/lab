'use strict';

/**
 * ui-i18n.js (shared)
 *
 * The interface's words in the language chosen, with English as the key:
 * code says t('Scan page'), and a language's catalog maps that English to
 * its own. A string no catalog has shows in English, so a missing
 * translation never breaks a view. See docs/design/interface-translations.md.
 *
 *   const i18n = createI18n({ locale: 'de', catalogs: { de: {...} } });
 *   i18n.t('Scan page')                          'Seite prüfen'
 *   i18n.t('Kept highlighted: {name}.', { name }) values by name
 *   i18n.t('{count, plural, one {# element} other {# elements}}', { count: 1 })
 *
 * A message with a count says its plural forms in ICU MessageFormat's
 * plural syntax, the one translation tools know: each form by its
 * Intl.PluralRules category (one, other, and few, many… where a language has
 * them), # standing for the count. The English key holds English's forms, so
 * English needs no catalog; a language's entry holds its own.
 *
 * translateMarkup(root) translates static markup, as ui.html is: every
 * text and label attribute (aria-label, title, placeholder, alt) is read as
 * its English key; what must stay as written says translate="no" (code,
 * kbd and svg are left as they are too). translateTree(root) translates only
 * the elements marked data-i18n, and the attributes data-i18n-attr names.
 *
 * The pseudo-locale "en-XA" turns every string into an accented, longer
 * one ("[Ŝçåñ þåĝé ·····]"): English left on screen is a string not
 * translated, and what overflows is a layout a longer language breaks.
 *
 * Browser: globalThis.A11Y_UI_I18N. Node: module.exports.
 */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.A11Y_UI_I18N = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

    /** The interface's languages, each with its own name for itself. */
    const LANGUAGES = [
        { locale: 'en', name: 'English' },
        { locale: 'de', name: 'Deutsch' },
        { locale: 'es', name: 'Español' },
        { locale: 'fr', name: 'Français' },
        { locale: 'ja', name: '日本語' }
    ];
    const PSEUDO = 'en-XA';
    const SUPPORTED = LANGUAGES.map((l) => l.locale);

    /** The supported language a tag asks for ('de-AT' → 'de'), else English. */
    function matchLocale(tag) {
        const t = String(tag || '').trim();
        if (t === PSEUDO) return PSEUDO;
        const base = t.toLowerCase().split(/[-_]/)[0];
        return SUPPORTED.includes(base) ? base : 'en';
    }

    const hasOwn = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

    function interpolate(text, values) {
        if (!values) return text;
        return text.replace(/\{(\w+)\}/g, (m, name) => (hasOwn(values, name) ? String(values[name]) : m));
    }

    const ACCENTS = {
        a: 'å', b: 'ƀ', c: 'ç', d: 'ð', e: 'é', f: 'ƒ', g: 'ĝ', h: 'ĥ', i: 'î', j: 'ĵ', k: 'ķ', l: 'ļ', m: 'ɱ',
        n: 'ñ', o: 'ö', p: 'þ', r: 'ŕ', s: 'š', t: 'ţ', u: 'û', w: 'ŵ', y: 'ý', z: 'ž',
        A: 'Å', C: 'Ç', D: 'Ð', E: 'É', G: 'Ĝ', H: 'Ĥ', I: 'Î', L: 'Ļ', N: 'Ñ', O: 'Ö', R: 'Ŕ', S: 'Ŝ', T: 'Ţ', U: 'Û', Y: 'Ý', Z: 'Ž'
    };

    /** The pseudo-locale's form of a string: accented, a third longer, marked. Placeholders stay. */
    function pseudo(text) {
        const parts = String(text).split(/(\{\w+\})/);
        const out = parts.map((p) => (/^\{\w+\}$/.test(p) ? p : p.replace(/[A-Za-z]/g, (c) => ACCENTS[c] || c))).join('');
        const pad = Math.max(1, Math.round(String(text).length * 0.35));
        return '[' + out + ' ' + '·'.repeat(pad) + ']';
    }

    function createI18n({ locale = 'en', catalogs = {} } = {}) {
        let current = matchLocale(locale);
        const rules = new Map();
        const pluralOf = (loc, n) => {
            const key = loc === PSEUDO ? 'en' : loc;
            if (!rules.has(key)) {
                try { rules.set(key, new Intl.PluralRules(key)); } catch { rules.set(key, new Intl.PluralRules('en')); }
            }
            return rules.get(key).select(n);
        };

        function entryFor(loc, key) {
            const catalog = catalogs[loc];
            return hasOwn(catalog, key) ? catalog[key] : undefined;
        }

        // ICU plural blocks, {name, plural, one {…} other {…}}, resolved
        // for the value named, its count shown where # is.
        const PLURAL = /\{(\w+), *plural, *((?:[=\w]+ *\{(?:[^{}]|\{\w+\})*\} *)+)\}/g;
        function resolvePlurals(text, loc, values) {
            return text.replace(PLURAL, (m, name, body) => {
                const n = values && typeof values[name] === 'number' ? values[name] : NaN;
                const forms = {};
                for (const f of body.matchAll(/([=\w]+) *\{((?:[^{}]|\{\w+\})*)\}/g)) forms[f[1]] = f[2];
                const pick = Number.isFinite(n) ? (forms['=' + n] ?? forms[pluralOf(loc, n)] ?? forms.other) : forms.other;
                return pick == null ? m : pick.replace(/#/g, Number.isFinite(n) ? formatNumber(n) : '#');
            });
        }

        function t(key, values) {
            const text = String(key);
            let form = current !== 'en' && current !== PSEUDO ? entryFor(current, text) : undefined;
            const loc = typeof form === 'string' ? current : 'en';
            if (typeof form !== 'string') form = text;
            form = resolvePlurals(form, loc, values);
            if (current === PSEUDO) form = pseudo(form);
            const formatted = values && typeof values.count === 'number' ? { ...values, count: formatNumber(values.count) } : values;
            return interpolate(form, formatted);
        }

        function formatNumber(n) {
            try { return new Intl.NumberFormat(current === PSEUDO ? 'en' : current).format(n); } catch { return String(n); }
        }

        /** Translates the marked elements and attributes under root, in place. */
        function translateTree(rootNode) {
            if (!rootNode || typeof rootNode.querySelectorAll !== 'function') return;
            const nodes = [...(rootNode.matches && rootNode.matches('[data-i18n], [data-i18n-attr]') ? [rootNode] : []),
                ...rootNode.querySelectorAll('[data-i18n], [data-i18n-attr]')];
            for (const el of nodes) {
                if (el.hasAttribute('data-i18n')) {
                    // The key: the attribute's value, else the element's own text.
                    if (!el.dataset.i18nKey) el.dataset.i18nKey = el.getAttribute('data-i18n') || el.textContent.trim().replace(/\s+/g, ' ');
                    el.textContent = t(el.dataset.i18nKey);
                }
                const attrs = (el.getAttribute('data-i18n-attr') || '').split(/\s+/).filter(Boolean);
                for (const name of attrs) {
                    const store = 'i18nAttr' + name.replace(/(^|-)(\w)/g, (m, d, c) => c.toUpperCase());
                    if (!el.dataset[store]) el.dataset[store] = el.getAttribute(name) || '';
                    if (el.dataset[store]) el.setAttribute(name, t(el.dataset[store]));
                }
            }
        }

        // Each text node's and attribute's English, kept so the markup can be
        // translated again into another language.
        const textKeys = new WeakMap();
        const attrKeys = new WeakMap();
        const TRANSLATED_ATTRS = ['aria-label', 'title', 'placeholder', 'alt', 'aria-description'];
        // As HTML's translate attribute: the nearest one decides.
        const optedOut = (el) => {
            if (!el || !el.closest) return false;
            if (el.closest('script, style, code, pre, kbd, svg')) return true;
            const marked = el.closest('[translate]');
            return !!marked && marked.getAttribute('translate') === 'no';
        };

        /**
         * Translates every text and every label attribute under root, as
         * static markup is: what has no catalog entry stays as it is, and
         * what must stay as written (a standard's name, a key, an example)
         * says so with translate="no", HTML's own attribute for it.
         */
        function translateMarkup(rootNode) {
            if (!rootNode) return;
            const doc = rootNode.ownerDocument || rootNode;
            const walker = doc.createTreeWalker(rootNode, 4 /* NodeFilter.SHOW_TEXT */);
            const texts = [];
            for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n);
            for (const node of texts) {
                if (optedOut(node.parentElement)) continue;
                if (!textKeys.has(node)) {
                    const raw = node.nodeValue;
                    const key = raw.trim().replace(/\s+/g, ' ');
                    if (!key || !/[A-Za-z]/.test(key)) continue;
                    textKeys.set(node, { key, lead: raw.match(/^\s*/)[0], trail: raw.match(/\s*$/)[0] });
                }
                const { key, lead, trail } = textKeys.get(node);
                node.nodeValue = lead + t(key) + trail;
            }
            const els = rootNode.querySelectorAll ? [...rootNode.querySelectorAll('*')] : [];
            if (rootNode.nodeType === 1) els.unshift(rootNode);
            for (const el of els) {
                if (optedOut(el)) continue;
                let keys = attrKeys.get(el);
                if (!keys) {
                    keys = {};
                    for (const name of TRANSLATED_ATTRS) {
                        const v = el.getAttribute(name);
                        if (v && /[A-Za-z]/.test(v)) keys[name] = v;
                    }
                    attrKeys.set(el, keys);
                }
                for (const [name, key] of Object.entries(keys)) el.setAttribute(name, t(key));
            }
        }

        return {
            t,
            translateTree,
            translateMarkup,
            formatNumber,
            get locale() { return current; },
            /** The language tag for lang attributes: the pseudo-locale's is English. */
            get lang() { return current === PSEUDO ? 'en' : current; },
            setLocale(loc) { current = matchLocale(loc); },
            addCatalog(loc, catalog) { catalogs[loc] = { ...(catalogs[loc] || {}), ...catalog }; }
        };
    }

    // Until a page sets its own, an English one: shared code can call t()
    // whether or not the page translates.
    const fallback = createI18n();

    return { LANGUAGES, PSEUDO, SUPPORTED, matchLocale, pseudo, interpolate, createI18n, fallback };
}));
