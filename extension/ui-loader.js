'use strict';

/**
 * Loads the interface's language, then the shared markup (ui.html),
 * translated, into #root. The language is the one chosen in Settings
 * (uiLanguage, in the extension's local storage), else the browser's own;
 * its catalog is locales/<lang>.json (English, the keys, has none).
 * Sets globalThis.A11Y_I18N, which the rest of the interface translates
 * with (t), before main.js finds the markup.
 */

const UI_LANGUAGE_KEY = 'uiLanguage';

async function readUiLanguageSetting(ext) {
    try {
        const local = ext.storage && ext.storage.local;
        if (!local) return '';
        const data = await local.get([UI_LANGUAGE_KEY]);
        return data && typeof data[UI_LANGUAGE_KEY] === 'string' ? data[UI_LANGUAGE_KEY] : '';
    } catch {
        return '';
    }
}

function browserUiLanguage(ext) {
    try {
        if (ext.i18n && typeof ext.i18n.getUILanguage === 'function') return ext.i18n.getUILanguage();
    } catch {
        // Not offered here.
    }
    return (globalThis.navigator && navigator.language) || 'en';
}

async function fetchCatalog(ext, locale) {
    try {
        const res = await fetch(ext.runtime.getURL(`locales/${locale}.json`));
        return res.ok ? await res.json() : {};
    } catch {
        return {};
    }
}

async function loadUiLanguage(ext) {
    const I18N = globalThis.A11Y_UI_I18N;
    if (!I18N) return null;
    const chosen = await readUiLanguageSetting(ext);
    const locale = I18N.matchLocale(chosen || browserUiLanguage(ext));
    const catalogs = {};
    if (locale !== 'en' && locale !== I18N.PSEUDO) catalogs[locale] = await fetchCatalog(ext, locale);
    const i18n = I18N.createI18n({ locale, catalogs });
    globalThis.A11Y_I18N = i18n;
    document.documentElement.lang = i18n.lang;
    return i18n;
}

async function loadSharedUi(defaultOutText) {
    const root = document.getElementById('root');
    if (!root) return;

    const ext = globalThis.browser || globalThis.chrome;
    const [i18n, html] = await Promise.all([
        loadUiLanguage(ext),
        fetch(ext.runtime.getURL('ui.html')).then((res) => res.text())
    ]);
    // Translated before it is shown, so no English shows first.
    const template = document.createElement('template');
    template.innerHTML = html;
    if (i18n) i18n.translateMarkup(template.content);
    root.replaceChildren(template.content);
    if (i18n) i18n.translateMarkup(document.querySelector('.ext-brand'));

    if (i18n) document.dispatchEvent(new CustomEvent('a11y-i18n-ready'));

    const out = document.getElementById('out');
    if (out && typeof defaultOutText === 'string') out.textContent = defaultOutText;
}

globalThis.__loadSharedUi = loadSharedUi;
