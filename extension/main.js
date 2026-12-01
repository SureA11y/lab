'use strict';

// Prefer browser (Firefox), fall back to chrome (Chrome/Edge)
const api = globalThis.browser || globalThis.chrome;

const SERVER_BASE = 'http://127.0.0.1:3000';

const SHARED = globalThis.A11Y_CANONICAL;
if (!SHARED) throw new Error('A11Y_CANONICAL shared module not loaded. Ensure popup.html loads canonical-shared.js before main.js');

const { isoNow, makeLocalId } = SHARED;

const DEFAULT_EXTENSION_ENGINE_ID = '@surea11y';

// The interface's words in its language (ui-i18n.js, loaded by ui-loader.js),
// English the key: t('Scan page'), t('{count, plural, one {# scan} other {# scans}}', { count }).
function t(key, values) {
    const i18n = globalThis.A11Y_I18N || (globalThis.A11Y_UI_I18N && globalThis.A11Y_UI_I18N.fallback);
    if (i18n) return i18n.t(key, values);
    return String(key).replace(/\{(\w+)\}/g, (m, k) => (values && k in values ? String(values[k]) : m));
}

function createFallbackExtensionUiEngineFacade() {
    return {
        getDefaultEngineId() {
            return DEFAULT_EXTENSION_ENGINE_ID;
        },
        resolveEngine(engineId) {
            const id = String(engineId || DEFAULT_EXTENSION_ENGINE_ID).trim() || DEFAULT_EXTENSION_ENGINE_ID;
            const registry = Object.create(null);
            if (globalThis.A11Y_EXTENSION_A11Y_LABS_ENGINE && globalThis.A11Y_EXTENSION_A11Y_LABS_ENGINE.engineId) {
                registry[globalThis.A11Y_EXTENSION_A11Y_LABS_ENGINE.engineId] = globalThis.A11Y_EXTENSION_A11Y_LABS_ENGINE;
            }
            const engine = registry[id];
            if (!engine) {
                throw new Error(`Unsupported extension engine: ${id}`);
            }
            return engine;
        }
    };
}

const EXTENSION_UI_ENGINE = (globalThis.A11Y_EXTENSION_UI_ENGINE && typeof globalThis.A11Y_EXTENSION_UI_ENGINE.resolveEngine === 'function')
    ? globalThis.A11Y_EXTENSION_UI_ENGINE
    : createFallbackExtensionUiEngineFacade();

// --------------------------- Metrics (browser) ---------------------------
// Extracted to main-metrics.js
const METRICS = globalThis.A11Y_METRICS;
if (!METRICS) throw new Error('A11Y_METRICS module not loaded. Ensure main.html loads main-metrics.js before main.js');

const buildA11ySummary = METRICS.buildA11ySummary;
const ISSUES_TABLE = globalThis.A11Y_ISSUES_TABLE;
if (!ISSUES_TABLE) throw new Error('A11Y_ISSUES_TABLE module not loaded. Ensure popup.html loads main-issues-table.js before main.js');

// --------------------------- Workflow payload (shared builder) ---------------------------
const WORKFLOW_BUILDER_API = globalThis.A11Y_WORKFLOW_PAYLOAD_BUILDER || null;
const WORKFLOW_DEPS_API = globalThis.A11Y_WORKFLOW_DEPS || null;

function runtimeSendMessage(message) {
    return new Promise((resolve, reject) => {
        try {
            api.runtime.sendMessage(message, (res) => {
                const err = api.runtime && api.runtime.lastError;
                if (err) reject(new Error(err.message || String(err)));
                else resolve(res);
            });
        } catch (e) {
            reject(e);
        }
    });
}

function tabsQuery(queryInfo) {
    return new Promise((resolve, reject) => {
        try {
            api.tabs.query(queryInfo, (tabs) => {
                const err = api.runtime && api.runtime.lastError;
                if (err) reject(new Error(err.message || String(err)));
                else resolve(tabs || []);
            });
        } catch (e) {
            reject(e);
        }
    });
}

// storage.session is Chrome MV3-only. Fallback to storage.local when absent (Firefox MV2).
const sessionStore = (api.storage && api.storage.session) ? api.storage.session : (api.storage ? api.storage.local : null);

function isContextInvalidatedError(e) {
    const msg = String((e && e.message) ? e.message : e);
    return /context.*invalidated/i.test(msg) || /extension.*invalidated/i.test(msg);
}

function sessionGet(keys) {
    try {
        if (!sessionStore || typeof sessionStore.get !== 'function') return Promise.resolve({});
        const p = sessionStore.get(keys);
        // Chrome MV3 returns a Promise, MV2 may return via callback in some APIs, but storage.get is Promise in MV3.
        if (p && typeof p.then === 'function') {
            return p.catch((e) => {
                if (isContextInvalidatedError(e)) return {};
                throw e;
            });
        }
        return Promise.resolve(p || {});
    } catch (e) {
        if (isContextInvalidatedError(e)) return Promise.resolve({});
        return Promise.reject(e);
    }
}

function sessionSet(obj) {
    try {
        if (!sessionStore || typeof sessionStore.set !== 'function') return Promise.resolve();
        const p = sessionStore.set(obj);
        if (p && typeof p.then === 'function') {
            return p.catch((e) => {
                if (isContextInvalidatedError(e)) return;
                throw e;
            });
        }
        return Promise.resolve();
    } catch (e) {
        if (isContextInvalidatedError(e)) return Promise.resolve();
        return Promise.reject(e);
    }
}

async function getTargetTab() {
    // DevTools panel path
    const panelTabId = getPanelTargetTabId();
    if (typeof panelTabId === 'number' && Number.isFinite(panelTabId)) {
        return { id: panelTabId };
    }

    if (!api.tabs || typeof api.tabs.query !== 'function') {
        throw new Error('tabs API is not available, and no target tab could be resolved.');
    }

    let tabs = [];

    // Best popup path
    try {
        tabs = await tabsQuery({ active: true, lastFocusedWindow: true });
    } catch {}

    // Fallback
    if (!tabs || !tabs.length) {
        try {
            tabs = await tabsQuery({ active: true, currentWindow: true });
        } catch {}
    }

    // Extra defensive fallback for rare popup / focus edge cases
    if (!tabs || !tabs.length) {
        try {
            tabs = await tabsQuery({ active: true });
        } catch {}
    }

    // Prefer a real page tab, not an extension/internal page
    const tab = (tabs || []).find((t) => {
        const url = String(t && t.url || '');
        return typeof t?.id === 'number'
            && !url.startsWith('chrome-extension://')
            && !url.startsWith('moz-extension://')
            && !url.startsWith('edge-extension://')
            && !url.startsWith('devtools://');
    }) || (tabs && tabs[0]);

    if (!tab || typeof tab.id !== 'number' || !Number.isFinite(tab.id)) {
        throw new Error('No target tab');
    }

    return tab;
}

function getPanelTargetTabId() {
    try {
        const tabId = globalThis.__A11Y_TARGET_TAB_ID;
        if (typeof tabId === 'number' && Number.isFinite(tabId)) {
            return tabId;
        }
    } catch {}

    return null;
}

function initUi() {
    const runBtn = document.getElementById('run');
    const downloadBtn = document.getElementById('download');
    const openInLabBtn = document.getElementById('openInLab');
    const newSessionBtn = document.getElementById('newSession');
    const newSessionConfirm = document.getElementById('newSessionConfirm');
    const newSessionConfirmText = document.getElementById('newSessionConfirmText');
    const newSessionDiscardBtn = document.getElementById('newSessionDiscard');
    const newSessionKeepBtn = document.getElementById('newSessionKeep');
    const sessionListEl = document.getElementById('sessionList');
    const sessionEmptyEl = document.getElementById('sessionEmpty');
    const sessionCountEl = document.getElementById('sessionCount');
    const sessionShowAllBtn = document.getElementById('sessionShowAll');

    const out = document.getElementById('out');
    // The output scrolls past 350px: reachable by keyboard while it does.
    if (out && globalThis.A11Y_SCROLL_REACH) globalThis.A11Y_SCROLL_REACH.keepScrollBoxesReachable(out.parentElement || document.body, '.out');
    const statusEl = document.getElementById('status');
    const labelInput = document.getElementById('label');
    const profileField = document.getElementById('profile');
    const includeBestPracticeInput = document.getElementById('includeBestPractice');
    // Pictures of flagged elements: which outcomes, and at most how many.
    const elementShotsSelect = document.getElementById('elementShots');
    const elementShotsMaxInput = document.getElementById('elementShotsMax');
    const ELEMENT_SHOTS_DEFAULT = { choice: 'fail', max: 50 };
    const contextInput = document.getElementById('context');
    const excludeInput = document.getElementById('exclude');

    // DS Disclosure (button + aria-expanded/aria-controls), for the Profile
    // and the Advanced options: both folded at first, in the popup and in
    // the devtools panel, so the scan's own controls come first. A toggle is
    // named by what it shows (its label, and what is chosen in it), its
    // state said by aria-expanded.
    function wireDisclosure(toggle, content) {
        if (!toggle || !content) return;
        const set = (expanded) => {
            toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
            content.hidden = !expanded;
        };
        set(false);
        toggle.addEventListener('click', () => set(toggle.getAttribute('aria-expanded') !== 'true'));
    }
    wireDisclosure(document.getElementById('profileToggle'), document.getElementById('profileContent'));
    wireDisclosure(document.getElementById('advancedToggle'), document.getElementById('advancedContent'));

    // The views (Results, Session, Settings) as tabs, by the APG tabs
    // pattern: one tab in the tab order, arrows, Home and End move between
    // them, and choosing one shows its panel.
    const tabs = Array.from(document.querySelectorAll('.tabs [role="tab"]'));
    function selectTab(name, { focusTab = false, focusPanel = false } = {}) {
        for (const tab of tabs) {
            const on = tab.dataset.tab === name;
            tab.setAttribute('aria-selected', on ? 'true' : 'false');
            tab.tabIndex = on ? 0 : -1;
            const panel = document.getElementById(tab.getAttribute('aria-controls'));
            if (panel) panel.hidden = !on;
            if (on && focusTab) try { tab.focus(); } catch {}
            if (on && focusPanel && panel) try { panel.focus(); } catch {}
        }
        try { document.dispatchEvent(new CustomEvent('a11y-tab-selected', { detail: { name } })); } catch {}
    }
    tabs.forEach((tab, i) => {
        tab.addEventListener('click', () => selectTab(tab.dataset.tab));
        tab.addEventListener('keydown', (e) => {
            const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
            if (to === undefined) return;
            e.preventDefault();
            selectTab(tabs[(to + tabs.length) % tabs.length].dataset.tab, { focusTab: true });
        });
    });

    // What the scan checks against, beside the Scan button: it opens the
    // settings where that is chosen.
    document.getElementById('profileChip')?.addEventListener('click', () => {
        selectTab('settings');
        const first = document.querySelector('#profile input:checked') || document.querySelector('#profile input');
        try { first?.focus(); } catch {}
    });

    // On a Mac the shortcut is Command, not Ctrl.
    if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '')) {
        const firstKey = document.querySelector('.scan-shortcut kbd');
        if (firstKey) firstKey.textContent = '⌘';
    }

    // The page a scan will check: its icon, title and address, refreshed
    // when it navigates.
    const targetTitleEl = document.getElementById('targetTitle');
    const targetUrlEl = document.getElementById('targetUrl');
    const targetFaviconEl = document.getElementById('targetFavicon');
    let targetTabId = null;
    let targetPageUrl = '';
    async function refreshTargetPage() {
        try {
            const t = await getTargetTab();
            targetTabId = t.id;
            let tab = t;
            if ((!tab.url || !tab.title) && api.tabs && typeof api.tabs.get === 'function') {
                tab = await new Promise((resolve) => {
                    try {
                        const r = api.tabs.get(t.id, (x) => resolve(x || t));
                        if (r && typeof r.then === 'function') r.then(resolve, () => resolve(t));
                    } catch { resolve(t); }
                });
            }
            let host = '';
            try { const u = new URL(tab.url); host = u.host + (u.pathname !== '/' ? u.pathname : ''); } catch { host = tab.url || ''; }
            targetPageUrl = tab.url || '';
            if (targetTitleEl) targetTitleEl.textContent = tab.title || host || t('This page');
            if (targetUrlEl) { targetUrlEl.textContent = host; targetUrlEl.title = tab.url || ''; }
            if (targetFaviconEl) {
                const icon = tab.favIconUrl && /^(https?:|data:)/.test(tab.favIconUrl) ? tab.favIconUrl : '';
                targetFaviconEl.hidden = !icon;
                if (icon) targetFaviconEl.src = icon; else targetFaviconEl.removeAttribute('src');
            }
        } catch {}
    }
    refreshTargetPage();
    try {
        api.tabs?.onUpdated?.addListener((id, change) => {
            if (id === targetTabId && (change.title || change.url || change.favIconUrl || change.status === 'complete')) refreshTargetPage();
        });
    } catch {}

    // How many advanced options are set (selectors to exclude, to scan
    // within, best-practice rules, custom CSS), as a badge on their toggle,
    // so a scan changed by one is seen with the section folded. Part of the
    // toggle's name ("Advanced options 2 applied"). Set again wherever a
    // value is: typed, restored, picked or reset.
    /** The pictures chosen: { choice: 'fail'|'failCantTell'|'off', max }. */
    function elementShotChoices() {
        const choice = ['fail', 'failCantTell', 'off'].includes(elementShotsSelect?.value) ? elementShotsSelect.value : ELEMENT_SHOTS_DEFAULT.choice;
        const n = Number(String(elementShotsMaxInput?.value || '').trim());
        return { choice, max: Number.isInteger(n) && n >= 1 ? n : ELEMENT_SHOTS_DEFAULT.max };
    }

    function syncElementShotsMax() {
        if (elementShotsMaxInput) elementShotsMaxInput.disabled = elementShotsSelect?.value === 'off';
    }

    function syncAdvancedBadge() {
        const badge = document.getElementById('advancedBadge');
        if (!badge) return;
        const filled = (el) => !!String(el?.value || '').trim();
        const shots = elementShotChoices();
        const applied = [
            filled(excludeInput),
            filled(contextInput),
            !!includeBestPracticeInput?.checked,
            filled(document.getElementById('custom-css')),
            // Pictures count once changed from what a scan takes by default.
            shots.choice !== ELEMENT_SHOTS_DEFAULT.choice || (shots.choice !== 'off' && shots.max !== ELEMENT_SHOTS_DEFAULT.max)
        ].filter(Boolean).length;
        badge.hidden = !applied;
        badge.textContent = applied ? t('{count} applied', { count: applied }) : '';
    }
    document.getElementById('advancedContent')?.addEventListener('input', syncAdvancedBadge);
    document.getElementById('advancedContent')?.addEventListener('change', syncAdvancedBadge);

    const customCssInput = document.getElementById('custom-css');
    const customCssAddBtn = document.getElementById('customCssAdd');
    const customCssRemoveBtn = document.getElementById('customCssRemove');

    const shotWrap = document.getElementById('shotWrap');
    const shotBox = document.getElementById('shotBox');
    const shotImg = document.getElementById('shotImg');
    const shotMeta = document.getElementById('shotMeta');

    const screenshotDialogApi =
        globalThis.A11Y_SCREENSHOT_DIALOG &&
        typeof globalThis.A11Y_SCREENSHOT_DIALOG.createScreenshotDialog === 'function'
            ? globalThis.A11Y_SCREENSHOT_DIALOG.createScreenshotDialog()
            : null;

    let currentScreenshotButtons = [];

    let lastScreenshotDataUrl = null;
    // The session scans the results panel shows now (by scanId).
    let shownScanIds = [];

    const CUSTOM_CSS_STYLE_ID = '__a11y_ext_custom_css__';
    let customCssInjected = false;

    let pickerActive = false;

    // The session (scan-session.js): the pages scanned since it started,
    // kept by the extension, shared by the popup and the devtools panel, and
    // needing no server. Open in the lab and Download give all of it.
    const scanSession = globalThis.A11Y_SCAN_SESSION.createScanSession();

    function getCustomCssText() {
        return String(customCssInput?.value || '').trim();
    }

    function syncCustomCssButtons() {
        if (customCssAddBtn) customCssAddBtn.disabled = !getCustomCssText();
        if (customCssRemoveBtn) customCssRemoveBtn.disabled = !customCssInjected;
    }

    function forceImportant(css) {
        const s = String(css || '');
        return s.replace(/:\s*[^;}{]+(?=\s*[;}])/g, (decl) => {
            if (/!important/i.test(decl)) return decl;
            return `${decl} !important`;
        });
    }

    async function injectOrReplaceCustomCss(tabId, cssText) {
        const rawCSS = String(cssText || '').trim();
        if (!rawCSS) return;

        const css = forceImportant(rawCSS);
        await execInTab(tabId, { ...pageAction('injectCss', [CUSTOM_CSS_STYLE_ID, css]), allFrames: false });
    }

    async function removeCustomCss(tabId) {
        await execInTab(tabId, { ...pageAction('removeCss', [CUSTOM_CSS_STYLE_ID]), allFrames: false });
    }

    function clearScreenshotUi() {
        clearScreenshotDialogItems();
        lastScreenshotDataUrl = null;
        if (shotImg) shotImg.removeAttribute('src');
        if (shotMeta) shotMeta.textContent = '';
        if (shotBox) shotBox.style.removeProperty('--shot-ratio');
        if (shotWrap) shotWrap.hidden = true;
        syncOverviewShot();
    }

    function renderScreenshotUi(screenshotObj, viewportRatio) {
        const dataUrl = screenshotObj && typeof screenshotObj.dataUrl === 'string'
            ? screenshotObj.dataUrl
            : null;

        if (!dataUrl) {
            clearScreenshotUi();
            return;
        }

        lastScreenshotDataUrl = dataUrl;

        if (shotImg) shotImg.src = dataUrl;

        if (shotBox) {
            const r =
                (typeof viewportRatio === 'number' && Number.isFinite(viewportRatio) && viewportRatio > 0)
                    ? viewportRatio
                    : (16 / 9);
            shotBox.style.setProperty('--shot-ratio', `${r} / 1`);
        }

        let metaText = 'screenshot';

        if (shotMeta) {
            const mode = screenshotObj && screenshotObj.mode ? String(screenshotObj.mode) : '';
            const ratio =
                typeof viewportRatio === 'number' && Number.isFinite(viewportRatio)
                    ? viewportRatio.toFixed(3)
                    : '';

            metaText = /fullpage/i.test(mode) ? t('Full page') : t('Visible area');

            shotMeta.textContent = metaText;
        }

        if (shotWrap) {
            const dialogApi =
                globalThis.A11Y_SCREENSHOT_DIALOG &&
                typeof globalThis.A11Y_SCREENSHOT_DIALOG.createScreenshotDialog === 'function'
                    ? (window.__shotDialog ||= globalThis.A11Y_SCREENSHOT_DIALOG.createScreenshotDialog())
                    : null;

            // remove old wrapper if present
            const existingBtn = shotWrap.querySelector('.shotButton');
            if (existingBtn) {
                existingBtn.replaceWith(shotBox);
            }

            if (dialogApi && shotBox && shotImg) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'shotButton';
                btn.setAttribute('aria-label', t('Open screenshot preview'));

                btn.appendChild(shotBox);

                btn.addEventListener('click', () => {
                    dialogApi.open({
                        src: shotImg.src,
                        alt: t('Screenshot preview'),
                        title: t('Screenshot preview'),
                        meta: metaText
                    });
                });

                shotWrap.insertBefore(btn, shotMeta);
            }

            shotWrap.hidden = false;
        }
        syncOverviewShot();
    }

    // The page's picture, small, beside the summary's counts instead of a
    // band above them: a button that opens the same preview. The full one
    // is left out while it shows (ui.css).
    function syncOverviewShot() {
        const slot = out && out.querySelector('.overview-shot');
        if (!slot) return;
        const src = shotWrap && !shotWrap.hidden && shotImg ? shotImg.getAttribute('src') : '';
        slot.textContent = '';
        slot.hidden = !src;
        document.querySelector('.resultsRow')?.classList.toggle('has-overview-shot', !!src);
        if (!src) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'overview-shot-btn';
        btn.setAttribute('aria-label', t('Open screenshot preview'));
        const img = document.createElement('img');
        img.src = src;
        img.alt = '';
        btn.appendChild(img);
        btn.addEventListener('click', () => shotWrap.querySelector('.shotButton')?.click());
        slot.appendChild(btn);
    }

    function clearScreenshotDialogItems() {
        for (const btn of currentScreenshotButtons) {
            if (btn && btn.isConnected) {
                btn.replaceWith(...btn.childNodes);
            }
        }
        currentScreenshotButtons = [];

        if (screenshotDialogApi && screenshotDialogApi.dialog && screenshotDialogApi.dialog.open) {
            screenshotDialogApi.close();
        }
    }

    function buildScreenshotMetaText(screenshotObj, viewportRatio) {
        const mode = screenshotObj && screenshotObj.mode ? String(screenshotObj.mode) : '';
        const ratio = (typeof viewportRatio === 'number' && Number.isFinite(viewportRatio))
            ? viewportRatio.toFixed(3)
            : '';

        return /fullpage/i.test(mode) ? t('Full page') : t('Visible area');
    }

    function makeScreenshotButton({ boxEl, imgEl, metaText, titleText }) {
        if (!boxEl || !imgEl) return boxEl;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'shotButton';
        btn.setAttribute('aria-label', metaText ? `${titleText}, ${metaText}` : titleText);

        btn.appendChild(boxEl);

        btn.addEventListener('click', () => {
            if (!screenshotDialogApi) return;
            screenshotDialogApi.open({
                src: imgEl.src,
                alt: imgEl.alt || titleText,
                title: titleText,
                meta: metaText
            });
        });

        currentScreenshotButtons.push(btn);
        return btn;
    }

    const CUSTOM_CSS_STORAGE_KEYS = ['customCssText', 'customCssInjected'];

    async function loadCustomCssState() {
        try {
            const data = await api.storage.local.get(CUSTOM_CSS_STORAGE_KEYS);
            if (customCssInput && typeof data?.customCssText === 'string') {
                customCssInput.value = data.customCssText;
            }
            syncAdvancedBadge();
            customCssInjected = !!data?.customCssInjected;
            try {
                const tab = await getTargetTab();
                if (tab?.id) customCssInjected = await detectCustomCssInjected(tab.id);
            } catch {}
        } catch {
            // ignore
        }

        syncCustomCssButtons();
    }

    async function saveCustomCssState() {
        try {
            await api.storage.local.set({
                customCssText: String(customCssInput?.value || ''),
                customCssInjected: !!customCssInjected
            });
        } catch {
            // ignore
        }
    }

    async function detectCustomCssInjected(tabId) {
        try {
            return !!(await execInTab(tabId, { ...pageAction('hasCss', [CUSTOM_CSS_STYLE_ID]), allFrames: false, wantResult: true }));
        } catch {
            return false;
        }
    }

    function downloadJson(filename, obj) {
        const safeName = String(filename || 'extension-report.json')
            .replace(/[\\/:*?"<>|]+/g, '-')
            .trim() || 'extension-report.json';

        const json = JSON.stringify(obj, null, 2);
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = safeName;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();

        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // "Where the failures are" for a run of several scans: the same analysis,
    // wording and charts as the lab's report view (src/shared/issue-dispersion*.js,
    // copied here by build:extension-shared). The panel has no scan anchors, so
    // strip columns read out their scan but do not link to it.
    function renderDispersionBlock(outEl, scans) {
        const core = globalThis.A11Y_ISSUE_DISPERSION;
        const view = globalThis.A11Y_ISSUE_DISPERSION_VIEW;
        if (!core || !view || !Array.isArray(scans) || scans.length < 2) return;

        view.installDispersionInteractions(document);

        const holder = document.createElement('div');
        holder.innerHTML = view.reportSectionHTML(core.analyseDispersion(scans), { id: 'dsp-panel', linkScans: false });
        outEl.append(...holder.childNodes);
    }

    function renderGlobalFindingsBlock(outEl, payload) {
        // By outcome, built from the scans: a report does not keep them
        // (report-format.js).
        const global = payload && Array.isArray(payload.scans) && WORKFLOW_DEPS_API && typeof WORKFLOW_DEPS_API.findingsByOutcome === 'function'
            ? WORKFLOW_DEPS_API.findingsByOutcome(payload.scans)
            : null;
        const gf = global ? [...(global.fail || []), ...(global.cantTell || [])] : [];
        if (!gf.length) return;

        const header = document.createElement('div');
        header.className = 'muted muted-block';
        header.textContent = t('Global findings, aggregated across all scans ({count, plural, one {# rule} other {# rules}})', { count: gf.length });
        outEl.appendChild(header);

        const row = document.createElement('div');
        row.className = 'resultsRow';

        // RIGHT container, reuse the same issues table renderer
        const scanOut = document.createElement('div');
        scanOut.className = 'scanOut';
        row.appendChild(scanOut);

        outEl.appendChild(row);

        const pseudoScan = {
            id: 'global',
            scanId: 'global',
            label: t('Global findings'),
            url: (payload && payload.url) ? String(payload.url) : null,
            // Passes too, so its summary counts them across the scans as it
            // counts failures and questions: they show in no list, only in
            // the summary's ring and Passed tile.
            canonical: { findings: [...gf, ...((global && global.pass) || [])] }
        };

        ISSUES_TABLE.renderInto(scanOut, pseudoScan, { enableDialogs: true });

        const sep = document.createElement('hr');
        sep.className = 'result-sep';
        outEl.appendChild(sep);
    }

    customCssInput?.addEventListener('input', () => {
        // Only "Preview on page" depends on textarea content. "Remove preview" depends on injected state.
        syncCustomCssButtons();
        saveCustomCssState().catch(() => {});
    });

    customCssAddBtn?.addEventListener('click', async () => {
        const css = getCustomCssText();
        if (!css) return;

        try {
            setStatus(t('Previewing custom CSS on the page…'));
            const tab = await getTargetTab();
            if (!tab || !tab.id) throw new Error('No target tab');

            await injectOrReplaceCustomCss(tab.id, css);
            customCssInjected = true;
            syncCustomCssButtons();
            await saveCustomCssState();

            setStatus(t('Preview applied. Remove it when done, or run a scan (it will be applied automatically either way).'));
        } catch (e) {
            setStatus(t('Could not preview custom CSS: {error}', { error: String(e && e.message ? e.message : e) }));
        }
    });

    customCssRemoveBtn?.addEventListener('click', async () => {
        try {
            setStatus(t('Removing custom CSS preview…'));
            const tab = await getTargetTab();
            if (!tab || !tab.id) throw new Error('No target tab');

            await removeCustomCss(tab.id);
            customCssInjected = false;
            syncCustomCssButtons();
            await saveCustomCssState();

            setStatus(t('Preview removed.'));
        } catch (e) {
            setStatus(t('Could not remove custom CSS preview: {error}', { error: String(e && e.message ? e.message : e) }));
        }
    });

    // -------------------------------- Picker helpers -------------------------------
    // NOTE: ui.html is loaded into #root by ui-loader.js, which often means inline <script> tags
    // do not execute (innerHTML). We therefore wire the picker buttons here, in main.js,
    // so it works reliably in both the popup and the DevTools panel.

    /**
     * Runs something in the page scanned: a function (with its arguments),
     * a page action by name (page-actions.js), or files. Returns the result
     * of a function or an action when asked (wantResult). Never a string to
     * evaluate: Chrome's Manifest V3 refuses that in an injected script.
     */
    async function execInTab(tabId, details) {
        const allFrames = !!details.allFrames;
        // MV3 path (Chrome/Edge, Firefox MV3)
        if (api.scripting && typeof api.scripting.executeScript === 'function') {
            const target = { tabId, allFrames };
            if (details.func) {
                const res = await api.scripting.executeScript({ target, func: details.func, args: details.args || [] });
                return details.wantResult ? (res && res[0] ? res[0].result : undefined) : undefined;
            }
            if (details.files && details.files.length) {
                await api.scripting.executeScript({ target, files: details.files });
            }
            return undefined;
        }

        // MV2 path (Firefox): its source, called with its arguments as data.
        if (api.tabs && typeof api.tabs.executeScript === 'function') {
            const files = details.files && details.files.length ? details.files : (details.file ? [details.file] : []);
            const run = (opts) => new Promise((resolve, reject) => {
                try {
                    api.tabs.executeScript(tabId, { allFrames, ...opts }, (res) => {
                        const err = api.runtime && api.runtime.lastError;
                        if (err) reject(new Error(err.message || String(err)));
                        else resolve(res);
                    });
                } catch (e) {
                    reject(e);
                }
            });
            if (typeof details.code === 'string') {
                const res = await run({ code: details.code });
                return details.wantResult ? (Array.isArray(res) ? res[0] : undefined) : undefined;
            }
            for (const f of files) await run({ file: String(f) });
            return undefined;
        }

        // DevTools panel: it can inject nothing itself, so it asks the
        // background, by the action's name (or the files), never with code.
        if (api.runtime && typeof api.runtime.sendMessage === 'function') {
            const res = await runtimeSendMessage({
                type: 'A11Y_EXEC_IN_TAB',
                tabId,
                details: {
                    allFrames,
                    action: details.action || undefined,
                    args: details.action ? (details.args || []) : undefined,
                    file: details.file ? String(details.file) : undefined,
                    files: Array.isArray(details.files) ? details.files.map(String) : undefined
                }
            });
            return details.wantResult && res ? res.result : undefined;
        }

        throw new Error('No available injection mechanism in this extension context.');
    }

    // A page action by name, ready for execInTab on any path.
    const pageAction = (name, args) => globalThis.A11Y_PAGE_ACTIONS.pageActionCall(name, args);

    async function startPicker(targetKey, selectorType) {
        const tab = await getTargetTab();
        if (!tab || !tab.id) throw new Error('No target tab');

        pickerActive = true;
        setStatus(t('Picker active. Use arrows, Enter, Escape in this panel. Click in page to select.'));

        const sessionId = String(Date.now()) + ':' + Math.random().toString(16).slice(2);
        const payload = {
            target: String(targetKey || ''),
            selectorType: String(selectorType || '').trim() || 'selector',
            sessionId,
            clipboardPrefix: ''
        };

        // Its parameters, for css-selector.js to read, then the picker.
        await execInTab(tab.id, { ...pageAction('setPickerParam', [payload]), allFrames: false });
        await execInTab(tab.id, { files: ['css-selector.js'], file: 'css-selector.js', allFrames: false });
    }

    function applyPickedValueToUi(rawTarget, pickedValue, selectorType) {
        const target = String(rawTarget || '');
        const value = String(pickedValue || '').trim();
        const type = String(selectorType || 'selector').trim().toLowerCase();

        if (!value) return;

        // Your button uses data-selector="contentSelector", but the field id is "context".
        const fieldId = (target === 'contentSelector') ? 'context' : target;
        const field = document.getElementById(fieldId);
        if (!field) return;

        // Keep the existing comma-append behavior only for selector lists.
        if (fieldId === 'exclude' && type !== 'gettext') {
            const current = String(field.value || '').trim();
            if (!current) field.value = value;
            else field.value = current.replace(/\s*,\s*$/, '') + ', ' + value;
        } else {
            field.value = value;
        }

        try { field.focus(); } catch {}
        syncAdvancedBadge();
        saveContextAndExclude().catch(() => {});
    }

    function clearSelectorField(rawTarget) {
        const target = String(rawTarget || '');
        const fieldId = (target === 'contentSelector') ? 'context' : target;

        const field = document.getElementById(fieldId);
        if (!field) return;

        field.value = '';
        try { field.focus(); } catch {}
        syncAdvancedBadge();

        // Persist the cleared value
        saveContextAndExclude().catch(() => {});
    }

    function wirePickerButtons() {
        // Use event delegation so wiring survives UI re-renders (ui.html is injected into #root).
        if (globalThis.__A11Y_PICKER_DELEGATION__) return;
        globalThis.__A11Y_PICKER_DELEGATION__ = true;

        document.addEventListener('click', async (e) => {
            // Delegate picker buttons
            const pickerBtn = e && e.target && typeof e.target.closest === 'function'
                ? e.target.closest('.pickerBtn')
                : null;
            if (pickerBtn) {
                e.preventDefault();
                e.stopPropagation();
                try {
                    const target = pickerBtn.getAttribute('data-selector');
                    const selectorType = pickerBtn.getAttribute('data-selector-type');
                    try { pickerBtn.blur(); } catch {}
                    await startPicker(target, selectorType);
                    setStatus(t('Pick an element in the page, press Escape to cancel.'));
                } catch (err) {
                    setStatus(t('Picker failed.'));
                    console.warn(err);
                }
                return;
            }

            const clearBtnLocal = e && e.target && typeof e.target.closest === 'function'
                ? e.target.closest('.clearBtn')
                : null;
            if (clearBtnLocal) {
                e.preventDefault();
                e.stopPropagation();
                try {
                    const target = clearBtnLocal.getAttribute('data-selector');
                    clearSelectorField(target);
                    setStatus(t('Cleared.'));
                } catch (err) {
                    console.warn(err);
                }
                return;
            }
        }, true);

        // Listen for picker results coming from css-selector.js
        if (api && api.runtime && api.runtime.onMessage && typeof api.runtime.onMessage.addListener === 'function') {
            api.runtime.onMessage.addListener((msg) => {
                try {
                    if (!msg || msg.type !== 'A11Y_PICKER_RESULT') return;
                    pickerActive = false;
                    applyPickedValueToUi(
                        msg.target,
                        typeof msg.value === 'string' ? msg.value : msg.selector,
                        msg.selectorType
                    );
                    setStatus(t('Selector added.'));
                } catch {}
            });
        }
    }

    if (api.runtime && api.runtime.onMessage && typeof api.runtime.onMessage.addListener === 'function') {
        api.runtime.onMessage.addListener((msg) => {
            try {
                if (!msg || msg.type !== 'A11Y_TRIGGER_RUN_SHORTCUT') return;

                const targetTabId = (typeof msg.tabId === 'number' && Number.isFinite(msg.tabId))
                    ? msg.tabId
                    : null;

                const panelTabId = getPanelTargetTabId();

                // In DevTools panel mode, only react if this panel belongs to the same inspected tab.
                if (document.body.classList.contains('panel')) {
                    if (typeof panelTabId !== 'number' || targetTabId == null || panelTabId !== targetTabId) {
                        return;
                    }
                }

                if (runBtn.disabled) return;
                runScanFromUi().catch((e) => {
                    setBusy(false);
                    showError(e);
                });
            } catch (e) {
                console.warn('[A11Y] failed to handle shortcut run message', e);
            }
        });
    }

    async function sendPickerCommand(cmd) {
        const tab = await getTargetTab();
        if (!tab || !tab.id) return;
        await execInTab(tab.id, { ...pageAction('pickerCommand', [cmd]), allFrames: false });
    }

    // Capture keys in the panel, because focus stays here.
    document.addEventListener('keydown', async (e) => {
        if (!pickerActive) return;

        // Don’t hijack typing in inputs/textareas in the panel
        const t = e.target;
        const tag = (t && t.tagName) ? t.tagName.toLowerCase() : '';
        const isTypingField = tag === 'input' || tag === 'textarea' || (t && t.isContentEditable);
        if (isTypingField) return;

        let cmd = null;
        if (e.key === 'ArrowUp') cmd = 'move:up';
        else if (e.key === 'ArrowDown') cmd = 'move:down';
        else if (e.key === 'ArrowLeft') cmd = 'move:left';
        else if (e.key === 'ArrowRight') cmd = 'move:right';
        else if (e.key === 'Enter') cmd = 'confirm';
        else if (e.key === 'Escape') cmd = 'cancel';

        if (!cmd) return;

        e.preventDefault();
        e.stopPropagation();

        try { await sendPickerCommand(cmd); } catch {}
    }, true);

    // Open in the lab, Download and Clear session act on the session's scans:
    // with none, there is nothing to act on.
    function syncActionButtons(count) {
        const has = count > 0;
        if (openInLabBtn) openInLabBtn.disabled = !has;
        if (downloadBtn) downloadBtn.disabled = !has;
        if (newSessionBtn) newSessionBtn.disabled = !has;
    }

    // The status line, and what it says in colour and icon too: busy (a
    // scan running), ok, error, or plain.
    function setStatus(msg, state) {
        statusEl.textContent = msg || '';
        const statusBar = document.getElementById('statusBar');
        if (statusBar) statusBar.dataset.state = msg ? (state || 'info') : 'idle';
    }

    function setBusy(busy) {
        runBtn.disabled = !!busy;
        runBtn.classList.toggle('is-busy', !!busy);
        runBtn.setAttribute('aria-busy', busy ? 'true' : 'false');
        document.getElementById('panel-results')?.classList.toggle('is-scanning', !!busy);
        const text = runBtn.querySelector('.btn-scan-text');
        if (text) text.textContent = busy ? t('Scanning…') : t('Scan page');
    }

    // Results shows its empty state until there is something to show.
    const resultsEmpty = document.getElementById('resultsEmpty');
    function syncResultsEmpty() {
        const has = !!(out && (out.childElementCount || out.textContent.trim()));
        if (resultsEmpty) resultsEmpty.hidden = has;
        if (out) out.hidden = !has;
    }
    if (out && typeof MutationObserver === 'function') {
        new MutationObserver(syncResultsEmpty).observe(out, { childList: true, characterData: true, subtree: false });
    }
    syncResultsEmpty();

    // A failure, said plainly, with the technical detail folded under it.
    function showError(e) {
        const detail = String(e && e.stack ? e.stack : e);
        const firstLine = String(e && e.message ? e.message : detail).split('\n')[0];
        out.textContent = '';
        out.classList.add('out-as-html');
        const box = document.createElement('div');
        box.className = 'error-box';
        const title = document.createElement('p');
        title.className = 'error-box-title';
        title.textContent = t('The scan could not finish');
        const msg = document.createElement('p');
        msg.className = 'error-box-text';
        msg.textContent = /Cannot access|chrome:\/\/|cannot be scripted|extensions gallery|about:/i.test(detail)
            ? t('The browser does not let extensions read this page (a browser or store page). Open a website and scan again.')
            : firstLine;
        const more = document.createElement('details');
        const sum = document.createElement('summary');
        sum.textContent = t('Technical details');
        const pre = document.createElement('pre');
        pre.textContent = detail;
        more.append(sum, pre);
        box.append(title, msg, more);
        out.appendChild(box);
        setStatus(t('The scan failed.'), 'error');
        selectTab('results');
    }

    // The extension scans with surea11y, in English: the panel offers no
    // choice of engine or language.
    function getSelectedEngineId() {
        return DEFAULT_EXTENSION_ENGINE_ID;
    }

    function getSelectedEngineDefinition() {
        const engineId = getSelectedEngineId();
        return EXTENSION_UI_ENGINE.resolveEngine(engineId);
    }

    // The profiles a scan checks against, as the lab's scan step offers
    // them: one WCAG 2.2 level, or none, and any standards, core's own and
    // those of the packs the extension was built with
    // (engines/vendor/standards.json, from build:extension-shared). With the
    // best-practice option beside them, they resolve to the scan's selection
    // ({ version, level, profile, profiles?, bestPractices }) the way the lab
    // resolves them (shared/conformance-targets.js).
    const RESTATES_WCAG = new Set(['en301549-v4.1.1', 'en301549-v3.2.1']);
    // The packs the extension was built with, by name, which a scan of one of
    // their profiles names to core.
    let builtPackNames = [];

    const wcagRadios = () => Array.from(profileField ? profileField.querySelectorAll('input[name="profileWcag"]') : []);
    const standardBoxes = () => Array.from(profileField ? profileField.querySelectorAll('input[name="profileStandard"]') : []);
    const targetLabelOf = (id) => globalThis.A11Y_CONFORMANCE_TARGETS?.targetLabel(id) || id;

    /** The profiles chosen, the WCAG level first: ['wcag22-aa', 'wai-aria-1.2']. */
    function selectedProfiles() {
        const radio = wcagRadios().find((r) => r.checked);
        const wcag = radio && radio.value ? [radio.value] : [];
        return [...wcag, ...standardBoxes().filter((b) => b.checked).map((b) => b.value)];
    }

    /** Chooses profiles: one id, a list, or ids separated by commas. */
    function setSelectedProfiles(value) {
        const targets = globalThis.A11Y_CONFORMANCE_TARGETS;
        const offered = (id) => targets.isWcagTarget(id) || standardBoxes().some((b) => b.value === id);
        // What this panel offers of it: a saved profile it doesn't have (a
        // pack of another build) is left out, and nothing left is the
        // default, WCAG 2.2 AA, as a scan with no profile checks.
        let ids = targets ? targets.profileList(value).filter(offered) : [];
        if (!ids.length) ids = ['wcag22-aa'];
        const wcag = ids.find((id) => targets.isWcagTarget(id)) || '';
        for (const r of wcagRadios()) r.checked = r.value === wcag;
        for (const b of standardBoxes()) b.checked = ids.includes(b.value);
        syncProfileSummary();
    }

    function syncProfileSummary() {
        const ids = selectedProfiles();
        const summary = document.getElementById('profileSummary');
        if (summary) {
            summary.textContent = ids.length
                ? t('This scan checks: {targets}', { targets: ids.map(targetLabelOf).join(' + ') })
                : t('Choose a WCAG level or a standard.');
        }
        // On the Profile's toggle, seen folded too.
        const onToggle = document.getElementById('profileToggleValue');
        if (onToggle) onToggle.textContent = ids.length ? ids.map(targetLabelOf).join(' + ') : t('none chosen');
        const note = document.getElementById('profileOverlap');
        const wcag = ids.find((id) => globalThis.A11Y_CONFORMANCE_TARGETS?.isWcagTarget(id));
        const restated = wcag ? ids.filter((id) => RESTATES_WCAG.has(id)) : [];
        if (note) {
            note.hidden = !restated.length;
            note.textContent = restated.length
                ? t('{standards} restates WCAG Level A and AA: beside {wcag} the scan checks those criteria again, under the standard’s name.', { count: restated.length, standards: restated.map(targetLabelOf).join(t(' and ')), wcag: targetLabelOf(wcag) })
                : '';
        }
    }

    /**
     * The standards of the packs the extension was built with, offered beside
     * core's own. A build without packs has none.
     */
    async function loadBuiltStandards() {
        let built = null;
        try {
            const url = api.runtime && typeof api.runtime.getURL === 'function'
                ? api.runtime.getURL('engines/vendor/standards.json')
                : 'engines/vendor/standards.json';
            const res = await fetch(url);
            built = res.ok ? await res.json() : null;
        } catch {
            built = null;
        }
        if (!built || !Array.isArray(built.standards)) return;
        builtPackNames = Array.isArray(built.packs) ? built.packs.filter((n) => typeof n === 'string' && n) : [];
        const targets = globalThis.A11Y_CONFORMANCE_TARGETS;
        if (targets) targets.registerStandardProfiles(built.standards);
        const group = document.getElementById('profileStandards');
        if (!group) return;
        for (const std of built.standards) {
            for (const p of Array.isArray(std && std.profiles) ? std.profiles : []) {
                if (!p || typeof p.id !== 'string' || standardBoxes().some((b) => b.value === p.id)) continue;
                const input = document.createElement('input');
                input.type = 'checkbox';
                input.name = 'profileStandard';
                input.value = p.id;
                const label = document.createElement('label');
                label.className = 'profiles-option';
                label.append(input, ' ', String(p.label || p.id));
                group.append(label);
            }
        }
    }

    // The standard core applied (canonical.runOptions.conformanceProfile, a
    // WCAG level being none), or, for a scan of several, the first standard
    // among those that ran. null when none ran.
    function appliedStandard(canonical, target) {
        const ro = canonical && canonical.runOptions ? canonical.runOptions : {};
        const isWcag = (id) => globalThis.A11Y_CONFORMANCE_TARGETS?.isWcagTarget(id);
        const ran = Array.isArray(ro.conformanceProfiles) ? ro.conformanceProfiles : (ro.conformanceProfile ? [ro.conformanceProfile] : []);
        const std = ran.find((p) => p && p.id && !isWcag(p.id));
        if (std) return { id: std.id, label: std.label || targetLabelOf(std.id) };
        // An engine of another kind, which names no profile, applied what was asked.
        if (!('conformanceProfile' in ro) && target.profile) return { id: target.profile, label: target.label };
        return null;
    }

    function getSelectedTarget() {
        const ids = selectedProfiles();
        // What the session keeps and a scan step would save: one id as it
        // always was, several as a list.
        const raw = ids.length > 1 ? ids : (ids[0] || 'wcag22-aa');
        const targets = globalThis.A11Y_CONFORMANCE_TARGETS;
        const selection = targets.resolveScanSelection({
            profile: raw,
            includeBestPractice: !!includeBestPracticeInput?.checked
        });
        return {
            raw,
            selection,
            level: selection.level,
            profile: selection.profile,
            label: selection.profile ? targets.targetLabel(selection.profile) : null,
            // A scan of several: every one, named.
            profiles: Array.isArray(selection.profiles)
                ? selection.profiles.map((id) => ({ id, label: targets.targetLabel(id) || id }))
                : null,
            tags: targets.selectionTags(selection)
        };
    }

    // The languages (Settings), each kept between sessions in the
    // extension's local storage: the interface's (uiLanguage; ui-loader.js
    // reads it before the markup loads, so a change reloads the page), and
    // the findings' (resultsLanguage), which follows the interface's until
    // one is chosen. English, or one of core's message files.
    const RESULTS_LANGUAGES = ['en', 'de', 'es', 'fr', 'ja'];
    const uiLanguageSelect = document.getElementById('uiLanguage');
    const resultsLanguageSelect = document.getElementById('resultsLanguage');
    const localStore = api.storage && api.storage.local;
    let resultsLanguageChoice = '';
    function interfaceLocale() {
        const loc = globalThis.A11Y_I18N ? globalThis.A11Y_I18N.lang : 'en';
        return RESULTS_LANGUAGES.includes(loc) ? loc : 'en';
    }
    // The language a scan asks for: the one chosen, else the interface's.
    function resultsLanguage() {
        return RESULTS_LANGUAGES.includes(resultsLanguageChoice) ? resultsLanguageChoice : interfaceLocale();
    }
    async function loadLanguages() {
        const data = localStore ? await localStore.get(['uiLanguage', 'resultsLanguage']) : {};
        const ui = data && typeof data.uiLanguage === 'string' ? data.uiLanguage : '';
        if (uiLanguageSelect) uiLanguageSelect.value = [...uiLanguageSelect.options].some((o) => o.value === ui) ? ui : '';
        const results = data && typeof data.resultsLanguage === 'string' ? data.resultsLanguage : '';
        resultsLanguageChoice = RESULTS_LANGUAGES.includes(results) ? results : '';
        if (resultsLanguageSelect) resultsLanguageSelect.value = resultsLanguageChoice;
    }
    // A translator in the results language, for what is written for the
    // reader of the results (the exported report and spreadsheet): the
    // interface's own when they are the same, else one with that catalog.
    async function resultsTranslator() {
        const lang = resultsLanguage();
        const ui = globalThis.A11Y_I18N;
        const I18N = globalThis.A11Y_UI_I18N;
        if (ui && ui.lang === lang && ui.locale !== (I18N && I18N.PSEUDO)) return ui;
        if (!I18N) return null;
        let catalog = {};
        if (lang !== 'en') {
            try {
                const res = await fetch(api.runtime.getURL(`locales/${lang}.json`));
                if (res.ok) catalog = await res.json();
            } catch {}
        }
        return I18N.createI18n({ locale: lang, catalogs: { [lang]: catalog } });
    }
    uiLanguageSelect?.addEventListener('change', async () => {
        try { await localStore?.set({ uiLanguage: uiLanguageSelect.value }); } catch {}
        // The markup is translated as it loads: load it again.
        location.reload();
    });
    resultsLanguageSelect?.addEventListener('change', async () => {
        resultsLanguageChoice = RESULTS_LANGUAGES.includes(resultsLanguageSelect.value) ? resultsLanguageSelect.value : '';
        try { await localStore?.set({ resultsLanguage: resultsLanguageChoice }); } catch {}
    });
    loadLanguages().catch(() => {});

    async function loadProfile() {
        await loadBuiltStandards();
        const data = await sessionGet(['profile', 'includeBestPractice']);
        const saved = data && (typeof data.profile === 'string' || Array.isArray(data.profile)) ? data.profile : null;
        if (saved) setSelectedProfiles(saved);
        else syncProfileSummary();
        if (includeBestPracticeInput && data && typeof data.includeBestPractice === 'boolean') {
            includeBestPracticeInput.checked = data.includeBestPractice;
        }
        const shots = await sessionGet(['elementScreenshots', 'elementScreenshotsMax']);
        if (elementShotsSelect && shots && ['fail', 'failCantTell', 'off'].includes(shots.elementScreenshots)) {
            elementShotsSelect.value = shots.elementScreenshots;
        }
        if (elementShotsMaxInput && shots && Number.isInteger(shots.elementScreenshotsMax) && shots.elementScreenshotsMax >= 1) {
            elementShotsMaxInput.value = String(shots.elementScreenshotsMax);
        }
        syncElementShotsMax();
        syncAdvancedBadge();
    }

    function getContextSelector() {
        const v = String(contextInput?.value || '').trim();
        return v || null;
    }

    function getExcludeSelectorsRaw() {
        const v = String(excludeInput?.value || '').trim();
        return v || '';
    }

    function parseExcludeSelectors(raw) {
        const s = String(raw || '').trim();
        if (!s) return [];
        return s.split(',')
            .map((x) => x.trim())
            .filter(Boolean);
    }

    async function loadContextAndExclude() {
        const data = await api.storage.local.get(['contextSelector', 'excludeSelectorsRaw']);
        const ctx = data && typeof data.contextSelector === 'string' ? data.contextSelector : '';
        const exc = data && typeof data.excludeSelectorsRaw === 'string' ? data.excludeSelectorsRaw : '';

        if (contextInput) contextInput.value = ctx;
        if (excludeInput) excludeInput.value = exc;
        syncAdvancedBadge();
    }

    async function saveContextAndExclude() {
        try {
            await api.storage.local.set({
                contextSelector: String(contextInput?.value || ''),
                excludeSelectorsRaw: String(excludeInput?.value || '')
            });
        } catch {}
    }

    profileField?.addEventListener('change', async () => {
        syncProfileSummary();
        try {
            await sessionSet({ profile: getSelectedTarget().raw });
        } catch {}
    });

    const saveElementShots = async () => {
        syncElementShotsMax();
        const { choice, max } = elementShotChoices();
        try {
            await sessionSet({ elementScreenshots: choice, elementScreenshotsMax: max });
        } catch {}
    };
    elementShotsSelect?.addEventListener('change', saveElementShots);
    elementShotsMaxInput?.addEventListener('change', saveElementShots);

    includeBestPracticeInput?.addEventListener('change', async () => {
        try {
            await sessionSet({ includeBestPractice: !!includeBestPracticeInput.checked });
        } catch {}
    });

    // Wire picker buttons once the shared UI is present.
    wirePickerButtons();

    contextInput?.addEventListener('input', () => {
        saveContextAndExclude();
    });

    excludeInput?.addEventListener('input', () => {
        saveContextAndExclude();
    });

    async function runScanFromUi() {
        out.textContent = '';
        // The last scan's picture goes with its results, not when the new
        // one arrives.
        clearScreenshotUi();
        // "Don't check WCAG" and no standard: nothing to check against, and
        // the scan would check WCAG 2.2 AA after all.
        if (!selectedProfiles().length) {
            setStatus(t('Choose a WCAG level or a standard to check against.'), 'error');
            selectTab('settings');
            return;
        }
        setStatus(t('Scanning the page…'), 'busy');
        setBusy(true);
        selectTab('results');

        let didAutoInjectCustomCss = false;
        let tabForCleanup = null;

        try {
            const target = getSelectedTarget();
            const { selection } = target;
            const wcagLevel = target.level;
            try {
                await sessionSet({ profile: target.raw, includeBestPractice: selection.bestPractices });
            } catch {}

            const engineId = getSelectedEngineId();
            const selectedEngine = getSelectedEngineDefinition();

            const contextSelector = getContextSelector();
            const excludeSelectorsRaw = getExcludeSelectorsRaw();
            const excludeSelectors = parseExcludeSelectors(excludeSelectorsRaw);

            // Persist these preferences (even if user didn't type after opening popup)
            await saveContextAndExclude();

            const tab = await getTargetTab();
            if (!tab || !tab.id) throw new Error('No target tab');

            tabForCleanup = tab;

            // Auto-inject custom CSS just for this run (if textarea has content)
            const cssForThisRun = getCustomCssText();
            if (cssForThisRun) {
                setStatus(t('Applying custom CSS for this scan…'));
                await removeCustomCss(tab.id).catch(() => {});
                await injectOrReplaceCustomCss(tab.id, cssForThisRun);
                didAutoInjectCustomCss = true;

                // Keep UI state consistent: it is injected right now
                customCssInjected = true;
                syncCustomCssButtons();
            }

            const res = await runtimeSendMessage({
                type: 'RUN_A11Y_ENGINE',
                engineId,
                tabId: tab.id,
                engineOptions: {
                    selection,
                    contextSelector,
                    excludeSelectors,
                    // The packs this build has, which a pack's profile needs.
                    packs: builtPackNames,
                    // Pictures of the elements it flags (element-screenshots.js).
                    elementScreenshots: elementShotChoices(),
                    engineOptions: { locale: resultsLanguage() }
                }
            });

            if (!res || !res.ok) {
                throw new Error(res && res.error ? res.error : 'Unknown error');
            }

            renderScreenshotUi(res && res.screenshot ? res.screenshot : null, res && res.viewportRatio);

            const label = String(labelInput.value || '').trim() || null;

            setStatus(t('Preparing the results…'));

            const pageUrl = (res && res.page && typeof res.page.url === 'string' && res.page.url)
                ? res.page.url
                : (tab && tab.url ? String(tab.url) : null);
            const pageTitle = (res && res.page && typeof res.page.title === 'string' && res.page.title)
                ? res.page.title
                : null;

            let native = { ...(res.results || {}) };
            // Each question's steps (How to check), which the engine in the
            // page leaves out.
            if (typeof selectedEngine.addHowToCheck === 'function') {
                native = await selectedEngine.addHowToCheck(native);
            }
            if (!native.url && pageUrl) native.url = pageUrl;
            if (!native.pageTitle && pageTitle) native.pageTitle = pageTitle;

            // The selection's tags, recorded on the scan as the lab records them.
            const tagsArr = target.tags;

            const engineMeta = (res && res.engine && typeof res.engine === 'object')
                ? {
                    id: res.engine.id || selectedEngine.engineId || engineId,
                    version: res.engine.version || selectedEngine.engineVersion || null,
                    name: res.engine.name || selectedEngine.engineName || engineId
                }
                : {
                    id: selectedEngine.engineId || engineId,
                    version: selectedEngine.engineVersion || null,
                    name: selectedEngine.engineName || engineId
                };

            let canonical;
            try {
                canonical = selectedEngine.canonicalize(native, {
                    engine: engineMeta,
                    page: {
                        url: native.url || pageUrl || null,
                        title: native.pageTitle || pageTitle || null,
                        viewport: (res && res.page && res.page.viewport) ? res.page.viewport : null,
                        timestamp: isoNow()
                    },
                    scope: {
                        include: contextSelector
                            ? contextSelector.split(',').map((s) => s.trim()).filter(Boolean)
                            : ['html'],
                        exclude: Array.isArray(excludeSelectors) ? excludeSelectors : []
                    },
                    runOptions: {
                        standardTags: tagsArr,
                        includeBestPractice: selection.bestPractices,
                        engineOptions: {}
                    }
                });
            } catch (e) {
                console.error('[UI] canonicalize failed', e);
                throw e;
            }

            // The pictures are on the canonical occurrences now; the engine's
            // own result, kept for the report, stays as the engine gave it,
            // with no images, as the lab keeps it.
            for (const cr of Array.isArray(native.checksResults) ? native.checksResults : []) {
                for (const occ of Array.isArray(cr && cr.occurrences) ? cr.occurrences : []) {
                    if (occ && typeof occ === 'object') delete occ.screenshot;
                }
            }

            // As the lab does after every engine: the best practices go apart,
            // so the counts, scores and summaries read the requirements only.
            globalThis.A11Y_CONFORMANCE_TARGETS.separateBestPractices(canonical);

            if (canonical && Array.isArray(canonical.findings)) {
                for (const f of [...canonical.findings, ...canonical.bestPractices]) {
                    if (!f) continue;
                    if (!f.provenance) f.provenance = {};
                    if (!f.provenance.engine) f.provenance.engine = {};
                    if (!f.provenance.engine.name) f.provenance.engine.name = engineMeta.name;
                    if (!f.provenance.engine.id) f.provenance.engine.id = engineMeta.id;
                    if (!f.provenance.engine.version && engineMeta.version) f.provenance.engine.version = engineMeta.version;
                }
            }

            const domMetrics = (res && res.domMetrics && typeof res.domMetrics === 'object') ? res.domMetrics : null;

            let a11ySummary = null;
            try {
                if (canonical && domMetrics && typeof domMetrics.totalElements === 'number') {
                    a11ySummary = buildA11ySummary({ canonical, domMetrics });
                }
            } catch {
                a11ySummary = null;
            }

            const scanId = makeLocalId('manual-scan');
            const scanObj = {
                id: scanId,
                scanId: scanId,
                orderKey: null,

                iterationIndex: null,
                scanIndex: null,

                label,
                context: contextSelector || null,
                exclude: Array.isArray(excludeSelectors) && excludeSelectors.length ? excludeSelectors : null,
                tags: tagsArr.length ? tagsArr : null,
                // What it checked against, as the lab's reports record it.
                // What core applied, not what was asked: a profile whose pack
                // did not load did not run, and isn't what the scan checked.
                ...globalThis.A11Y_REPORT_SCAN.scanProfileFields({
                    standard: appliedStandard(canonical, target),
                    version: selection.version,
                    level: wcagLevel,
                    // A scan of several: those that ran, and those that did not.
                    profiles: (canonical && canonical.runOptions && canonical.runOptions.conformanceProfiles) || null,
                    profilesNotRun: (canonical && canonical.runOptions && canonical.runOptions.profilesNotRun) || null,
                }),
                runOnly: null,

                url: native.url || pageUrl || null,
                skipped: false,
                skipInfo: null,

                canonical,
                results: null,
                nativeForReport: native,

                domMetrics,
                a11ySummary,

                screenshot: (res && res.screenshot && typeof res.screenshot === 'object') ? res.screenshot : null,

                screenshots: [],
                viewportRatio: (typeof res?.viewportRatio === 'number' && Number.isFinite(res.viewportRatio)) ? res.viewportRatio : null,

                extraScreenshots: []
            };

            // Into the session, which the extension keeps: no server needed.
            const count = await scanSession.add(scanObj);

            out.textContent = '';
            shownScanIds = [scanObj.scanId];
            clearScreenshotDialogItems();
            resetPinned();
            ISSUES_TABLE.renderInto(out, scanObj, { enableDialogs: true });

            const fails = failingCountOf(scanObj);
            setStatus(t('Scan done: {result}. {session}', {
                result: fails ? t('{count, plural, one {# failure} other {# failures}}', { count: fails }) : t('no failures'),
                session: t('This session has {count, plural, one {# scan} other {# scans}}.', { count })
            }), fails ? 'info' : 'ok');
        } catch (e) {
            showError(e);
        } finally {
            setBusy(false);
            refreshTargetPage();
            if (didAutoInjectCustomCss && tabForCleanup && tabForCleanup.id) {
                try {
                    await removeCustomCss(tabForCleanup.id);
                } catch {}

                customCssInjected = false;
                syncCustomCssButtons();
                try { await saveCustomCssState(); } catch {}
            }
        }
    }

    // A finding's elements, highlighted in the page (page-highlight.js):
    // while its card is hovered or focused, and, after Locate or Show on
    // page, scrolled to and kept until another is shown. Only in the page
    // the finding was found on: a finding of another page is not looked for.
    const HIGHLIGHT = globalThis.A11Y_PAGE_HIGHLIGHT;
    // The words on the page's labels, in the interface's language: the
    // highlight runs in the page, which has no translations of its own.
    const highlightWords = () => ({
        more: t('+{count} more'),
        // On a marker of a kept highlight whose element is out of view.
        pinned: t('pinned')
    });
    let highlightKey = '';
    let highlightPinned = false;
    let highlightTimer = 0;
    let pinnedRow = null;
    // The card whose one element is shown on its own (its Highlight).
    let elementRow = null;
    const withoutHash = (u) => String(u || '').split('#')[0];
    function onScannedPage(url) {
        return !url || !targetPageUrl || withoutHash(url) === withoutHash(targetPageUrl);
    }
    async function runInPage(call, message) {
        const tab = await getTargetTab();
        if (!tab || !tab.id) return;
        // Where this page cannot inject (the DevTools panel), the background
        // does, from the data alone.
        const canInject = (api.scripting && typeof api.scripting.executeScript === 'function')
            || (api.tabs && typeof api.tabs.executeScript === 'function');
        if (!canInject) {
            const res = await runtimeSendMessage({ type: 'A11Y_PAGE_HIGHLIGHT', tabId: tab.id, ...message });
            return res && res.result;
        }
        return execInTab(tab.id, { ...call, allFrames: false, wantResult: true });
    }
    function showHighlight({ targets, label, tone, pageUrl, scroll, focus, solo, focusLabel }) {
        if (!HIGHLIGHT || !targets || !targets.length) return false;
        if (!onScannedPage(pageUrl)) {
            if (scroll) setStatus(t('This finding is on another page. Open that page to show it.'), 'info');
            return false;
        }
        const key = JSON.stringify(targets) + (scroll ? '#scroll' + Date.now() : '');
        // Anything else shown takes an element's highlight's place.
        if (elementRow) { elementRow = null; syncElementButtons(); }
        if (key === highlightKey) return true;
        highlightKey = key;
        highlightPinned = !!scroll;
        const options = { label, tone, scroll, focus, solo, focusLabel, words: highlightWords() };
        const done = runInPage(HIGHLIGHT.show(targets, options), { targets, options });
        if (scroll) done.then(reportUnseen).catch(() => {});
        else done.catch(() => {});
        return true;
    }
    // After a scroll to an element: say so when the page has it but cannot
    // show it (hidden by its styles, or of no size).
    function reportUnseen(result) {
        if (result && result.focusFound && !result.focusShown) {
            setStatus(t('This element is on the page but not visible: it is hidden or has no size.'), 'info');
        }
    }
    function clearHighlight({ force = false } = {}) {
        clearTimeout(highlightTimer);
        if (!highlightKey || (highlightPinned && !force)) return;
        highlightKey = '';
        highlightPinned = false;
        if (elementRow) { elementRow = null; syncElementButtons(); }
        if (HIGHLIGHT) runInPage(HIGHLIGHT.clear(), { clear: true }).catch(() => {});
    }
    function rowHighlight(tr, scroll) {
        let targets = [];
        try { targets = JSON.parse(tr.getAttribute('data-targets') || '[]'); } catch { targets = []; }
        return showHighlight({
            targets,
            label: tr.getAttribute('data-label') || '',
            tone: tr.getAttribute('data-tone') || 'fail',
            pageUrl: tr.getAttribute('data-page-url') || '',
            scroll
        });
    }
    function hoverRow(tr) {
        clearTimeout(highlightTimer);
        highlightTimer = setTimeout(() => {
            // An element's highlight, turned on, stays until turned off or
            // until the card it belongs to moves on: hovering goes past it.
            if (elementRow) return;
            // A kept highlight gives way to another finding, not to its own.
            if (tr) {
                if (highlightPinned && tr === pinnedRow) return;
                // An open card is worked through element by element: hovering
                // it lights none of them, or they would stay lit while it is
                // read. Its own element's highlight stays.
                if (tr.classList.contains('is-open')) {
                    clearHighlight();
                    return;
                }
                // A finding all of whose elements are kept highlighted is not
                // drawn again: its kept highlight is found again where its
                // elements now are, and the hover's goes.
                if (rowPinnedAll(tr)) {
                    highlightPinned = false;
                    clearHighlight();
                    syncPinned();
                    return;
                }
                highlightPinned = false;
                rowHighlight(tr, false);
            } else clearHighlight();
        }, 70);
    }
    out?.addEventListener('pointerover', (e) => {
        if (e.target.closest('dialog')) return;
        const tr = e.target.closest('tr[data-targets]');
        if (tr) hoverRow(tr);
    });
    out?.addEventListener('pointerout', (e) => {
        const from = e.target.closest('tr[data-targets]');
        const to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('tr[data-targets]') : null;
        if (from && from !== to && !e.target.closest('dialog')) hoverRow(to);
    });
    out?.addEventListener('focusin', (e) => {
        if (e.target.closest('dialog')) return;
        const tr = e.target.closest('tr[data-targets]');
        // Moving on to another finding ends an element's highlight.
        if (tr && elementRow && tr !== elementRow) elementOff();
        if (tr) hoverRow(tr);
    });
    out?.addEventListener('click', (e) => {
        const toggle = e.target.closest('.occ-toggle');
        if (toggle) {
            clearTimeout(highlightTimer);
            // Opening or closing a card ends an element's highlight.
            elementOff();
            // After the card's own handler has opened or closed it.
            const tr = toggle.closest('tr[data-targets]');
            setTimeout(() => { if (tr && tr.classList.contains('is-open')) clearHighlight(); }, 0);
            return;
        }
        if (e.target.closest('.occ-hl-btn, .card-hl-btn')) clearTimeout(highlightTimer);
        const one = e.target.closest('.occ-hl-btn');
        if (one) {
            const tr = one.closest('tr[data-targets]');
            if (!tr) return;
            // Not while all of its finding's elements are highlighted.
            if (one.getAttribute('aria-disabled') === 'true') return;
            if (one.getAttribute('aria-pressed') === 'true') elementOff();
            else highlightElement(tr, Number(one.getAttribute('data-occ')) || 0);
        }
    });
    // One element of a finding on its own, turned on and off by its
    // Highlight: that element alone scrolled to and outlined, named in a
    // label with its number. It stays until turned off, or until
    // what it belongs to moves on: another element or finding, the card
    // closed, another view, filter or result, Escape, the panel closed.
    let elementIndex = -1;
    function syncElementButtons() {
        out?.querySelectorAll('.occ-hl-btn').forEach((btn) => {
            const on = !!elementRow && btn.closest('tr') === elementRow && Number(btn.getAttribute('data-occ')) === elementIndex;
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        syncBarHighlights();
    }
    // The Highlight in an open card's top bar is the shown element's: the
    // same state, and the same action (its click passed on).
    function syncBarHighlights() {
        out?.querySelectorAll('tr.is-open').forEach((tr) => {
            const bar = tr.querySelector('.occ-bar-hl');
            if (!bar) return;
            const own = tr.querySelector('.occ-list > .example-node:not([hidden]) .occ-hl-btn');
            bar.hidden = !own;
            if (!own) return;
            bar.setAttribute('aria-pressed', own.getAttribute('aria-pressed') || 'false');
            if (own.getAttribute('aria-disabled') === 'true') { bar.setAttribute('aria-disabled', 'true'); bar.title = own.title; }
            else { bar.removeAttribute('aria-disabled'); bar.title = t('Highlight'); }
        });
    }
    out?.addEventListener('click', (e) => {
        const barHl = e.target.closest('.occ-bar-hl');
        if (barHl) {
            if (barHl.getAttribute('aria-disabled') === 'true') return;
            barHl.closest('tr')?.querySelector('.occ-list > .example-node:not([hidden]) .occ-hl-btn')?.click();
            return;
        }
        // A card opened, or its pager moved: its bar says so once drawn.
        if (e.target.closest('.occ-toggle, .occ-prev, .occ-next, .occ-bar-close')) setTimeout(syncBarHighlights, 0);
    });
    out?.addEventListener('a11y-element-shown', () => setTimeout(syncBarHighlights, 0));
    // An open card's top bar sticks just under the tabs, which stick under
    // the header: where that is, kept as the panel resizes.
    function syncStickyTop() {
        const tabs = document.querySelector('.tabs');
        if (!tabs) return;
        const top = parseFloat(getComputedStyle(tabs).top) || 0;
        document.documentElement.style.setProperty('--card-bar-top', Math.round(top + tabs.offsetHeight) + 'px');
    }
    syncStickyTop();
    window.addEventListener('resize', syncStickyTop);
    // A bar is "stuck" once its card's title has scrolled up behind the
    // tabs: then it shows what the finding is (ui.css).
    let stuckFrame = 0;
    function syncStuckBars() {
        cancelAnimationFrame(stuckFrame);
        stuckFrame = requestAnimationFrame(() => {
            const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-bar-top')) || 0;
            out?.querySelectorAll('tr.is-open').forEach((tr) => {
                const bar = tr.querySelector('.occ-bar');
                const head = tr.querySelector('.issue-head');
                if (!bar || !head) return;
                const stuck = head.getBoundingClientRect().bottom < top;
                if (bar.classList.contains('is-stuck') !== stuck) {
                    bar.classList.toggle('is-stuck', stuck);
                    if (stuck) syncBarHighlights();
                }
            });
        });
    }
    window.addEventListener('scroll', syncStuckBars, { passive: true });
    window.addEventListener('resize', syncStuckBars);
    out?.addEventListener('click', (e) => { if (e.target.closest('.occ-toggle, .occ-bar-close')) setTimeout(syncStuckBars, 0); });
    function elementOff() {
        if (!elementRow) return;
        elementRow = null;
        elementIndex = -1;
        clearHighlight({ force: true });
        syncElementButtons();
    }
    function rowTargets(tr) {
        try { return JSON.parse(tr.getAttribute('data-targets') || '[]'); } catch { return []; }
    }
    function highlightElement(tr, index) {
        const targets = rowTargets(tr);
        const focus = targetAt(targets, index);
        if (!focus) {
            setStatus(t('This element has no selector to find it on the page by.'), 'info');
            return false;
        }
        const label = tr.getAttribute('data-label') || '';
        const total = Number(tr.querySelector('.occ-pos')?.getAttribute('data-total')) || targets.length;
        const which = total > 1 ? t('{n} of {total}', { n: index + 1, total }) : '';
        const shown = showHighlight({
            targets: [focus],
            label,
            tone: tr.getAttribute('data-tone') || 'fail',
            pageUrl: tr.getAttribute('data-page-url') || '',
            scroll: true,
            focus,
            solo: true,
            focusLabel: [label, which].filter(Boolean).join('  ·  ')
        });
        if (shown) { pinnedRow = tr; elementRow = tr; elementIndex = index; syncElementButtons(); }
        return shown;
    }
    // The pager moving on ends it, as does another view.
    out?.addEventListener('a11y-element-shown', () => elementOff());
    document.addEventListener('a11y-tab-selected', (e) => { if (e.detail && e.detail.name !== 'results') elementOff(); });
    // Cards drawn again (a result, the session's view): their buttons say
    // what the page shows, and an element whose card is gone is let go.
    out?.addEventListener('a11y-cards-rendered', () => {
        syncOverviewShot();
        if (elementRow && !elementRow.isConnected) elementOff();
        syncSwitches();
        syncElementButtons();
    });
    // Kept highlights: the elements Highlight all keeps, each with its
    // finding's tone and label, on a layer of their own under the hover.
    const pinned = new Map();
    const rowKey = (tr) => (tr.getAttribute('data-label') || '') + '|' + (tr.getAttribute('data-targets') || '');
    const elKey = (tr, target) => rowKey(tr) + '#' + (target.n || target.s);
    const rowPinnedAll = (tr) => { const ts = rowTargets(tr); return ts.length > 0 && ts.every((x) => pinned.has(elKey(tr, x))); };
    const rowPinnedAny = (tr) => rowTargets(tr).some((x) => pinned.has(elKey(tr, x)));
    function syncPinned({ focus } = {}) {
        const targets = [];
        for (const p of pinned.values()) targets.push({ ...p.target, tone: p.tone, label: p.label });
        // More than the page can follow: the first ones, and it is said.
        const limit = HIGHLIGHT && HIGHLIGHT.LIMIT;
        if (limit && targets.length > limit) {
            setStatus(t('Highlighting the first {shown} of {count} elements on the page.', { shown: limit, count: targets.length }), 'info');
        }
        if (HIGHLIGHT) {
            const done = runInPage(targets.length ? HIGHLIGHT.showPinned(targets, { words: highlightWords(), focus }) : HIGHLIGHT.clearPinned(),
                { layer: 'pinned', targets, clear: !targets.length, options: { words: highlightWords(), focus } });
            if (focus) done.then(reportUnseen).catch(() => {});
            else done.catch(() => {});
        }
        syncSwitches();
    }
    // A card shows whether its finding is kept highlighted, and the switch
    // whether all of the findings shown are.
    function syncSwitches() {
        out?.querySelectorAll('tr[data-targets]').forEach((tr) => {
            tr.classList.toggle('is-pinned', rowPinnedAny(tr));
            const all = rowPinnedAll(tr);
            tr.querySelector('.card-hl-btn')?.setAttribute('aria-pressed', all ? 'true' : 'false');
            // While all of them are highlighted, one alone is not offered.
            tr.querySelectorAll('.occ-hl-btn').forEach((btn) => {
                if (all) {
                    btn.setAttribute('aria-disabled', 'true');
                    btn.title = t('All of this finding’s elements are highlighted. Turn off its Highlight to show one alone.');
                } else {
                    btn.removeAttribute('aria-disabled');
                    btn.removeAttribute('title');
                }
            });
        });
        syncBarHighlights();
        out?.querySelectorAll('.hl-all').forEach((sw) => {
            const rows = rowsForSwitch(sw);
            sw.setAttribute('aria-checked', rows.length && rows.every(rowPinnedAll) ? 'true' : 'false');
        });
    }
    // The target of a card's element at index (its place in the card).
    function targetAt(targets, index) {
        return targets.find((x) => x.n === index + 1) || (targets.every((x) => !x.n) ? targets[index] : null) || null;
    }
    function pinTarget(tr, target, on) {
        const key = elKey(tr, target);
        if (!on) { pinned.delete(key); return true; }
        if (!onScannedPage(tr.getAttribute('data-page-url'))) return false;
        pinned.set(key, { target, tone: tr.getAttribute('data-tone') || 'fail', label: tr.getAttribute('data-label') || '' });
        return true;
    }
    function pinRow(tr, on) {
        let ok = true;
        for (const target of rowTargets(tr)) ok = pinTarget(tr, target, on) && ok;
        return ok;
    }
    // The cards a switch acts on: its scan's findings of its kind
    // (failures, or those needing review), whatever the filter shows.
    function rowsForSwitch(sw) {
        let el = sw.closest('.results-toolbar')?.nextElementSibling;
        while (el && !el.classList.contains('table-container')) el = el.nextElementSibling;
        if (!el) return [];
        const tone = sw.getAttribute('data-tone') === 'cantTell' ? 'cantTell' : 'fail';
        return Array.from(el.querySelectorAll('tr.' + tone + '[data-targets]'));
    }
    out?.addEventListener('click', (e) => {
        // The filter changes which cards the switch acts on.
        if (e.target.closest('.results-filter button[data-filter]')) { elementOff(); setTimeout(syncSwitches, 0); return; }
        // A card's Highlight: all of its finding's elements, kept on the page
        // until turned off, the first scrolled to.
        const cardHl = e.target.closest('.card-hl-btn');
        if (cardHl) {
            const tr = cardHl.closest('tr[data-targets]');
            if (!tr) return;
            elementOff();
            const on = cardHl.getAttribute('aria-pressed') !== 'true';
            if (!pinRow(tr, on)) {
                pinRow(tr, false);
                setStatus(t('This finding is on another page. Open that page to show it.'), 'info');
                return;
            }
            if (on) clearHighlight({ force: true });
            syncPinned(on ? { focus: rowTargets(tr)[0] } : {});
            return;
        }
        const sw = e.target.closest('.hl-all');
        if (sw) {
            if (sw.disabled) return;
            elementOff();
            const on = sw.getAttribute('aria-checked') !== 'true';
            const rows = rowsForSwitch(sw);
            let skipped = 0;
            rows.forEach((tr) => { if (!pinRow(tr, on)) skipped += 1; });
            syncPinned();
            setStatus(on
                ? (skipped
                    ? t('Highlighting {count, plural, one {# finding} other {# findings}} on the page ({skipped} on another page). They stay until you turn this off.', { count: rows.length - skipped, skipped })
                    : t('Highlighting {count, plural, one {# finding} other {# findings}} on the page. They stay until you turn this off.', { count: rows.length - skipped }))
                : t('Highlights removed from the page.'), 'info');
        }
    });
    out?.addEventListener('a11y-inspected', () => {
        setStatus(t('Selected in the Elements panel. Its Accessibility tab, beside Styles, shows the name and role the browser exposes.'), 'info');
    });
    // A new result: its cards start unpinned, and so does the page.
    function resetPinned() {
        elementOff();
        if (!pinned.size) return;
        pinned.clear();
        syncPinned();
    }
    // The page loaded again, or another one in its tab: what was drawn on
    // it is gone, so every highlight turns off, and its buttons say so.
    function pageChanged() {
        const had = pinned.size > 0 || !!elementRow || !!highlightKey;
        pinned.clear();
        elementRow = null;
        elementIndex = -1;
        highlightKey = '';
        highlightPinned = false;
        clearTimeout(highlightTimer);
        syncSwitches();
        syncElementButtons();
        if (had) setStatus(t('The page loaded again, so its highlights were turned off.'), 'info');
    }
    try {
        api.tabs?.onUpdated?.addListener((id, change) => {
            if (id === targetTabId && change.status === 'loading') pageChanged();
        });
    } catch {}
    try { globalThis.chrome?.devtools?.network?.onNavigated?.addListener(() => pageChanged()); } catch {}
    // Opened again: the page shows no highlight this popup did not make.
    if (HIGHLIGHT) runInPage(HIGHLIGHT.clearPinned(), { layer: 'pinned', clear: true }).catch(() => {});

    // Escape takes a kept highlight away; leaving the popup or panel too.
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && highlightKey && !document.querySelector('dialog[open]')) clearHighlight({ force: true });
    });
    // Keys for working through the findings, as a mail reader's: J and K
    // move to the next and previous finding (its card focused, so its
    // elements light up on the page), L shows it there, P keeps it lit.
    // Not while typing, in a dialog or a menu, or with a modifier held.
    const ROW_FOCUSABLE = 'button:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])';
    function findingRows() {
        if (!out || document.getElementById('panel-results')?.hidden) return [];
        return Array.from(out.querySelectorAll('.issues-table tbody tr')).filter((tr) => tr.offsetParent !== null);
    }
    function moveToFinding(step) {
        const rows = findingRows();
        if (!rows.length) return false;
        const current = document.activeElement && document.activeElement.closest
            ? document.activeElement.closest('.issues-table tbody tr') : null;
        const at = rows.indexOf(current);
        const next = rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, at + step))];
        const target = next.querySelector(ROW_FOCUSABLE);
        if (!target) return false;
        target.focus({ preventScroll: true });
        next.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return true;
    }
    document.addEventListener('keydown', (e) => {
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
        const t = e.target;
        const tag = t && t.tagName ? t.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable)) return;
        if (document.querySelector('dialog[open]') || (t && t.closest && t.closest('[role="menu"]'))) return;
        const key = e.key.toLowerCase();
        if (key === 'j' || key === 'k') {
            if (moveToFinding(key === 'j' ? 1 : -1)) e.preventDefault();
            return;
        }
        // In an open card: its previous and next element.
        const back = e.key === 'ArrowLeft' || e.key === '[';
        if (back || e.key === 'ArrowRight' || e.key === ']') {
            const card = t && t.closest ? t.closest('.issues-table tbody tr.is-open') : null;
            if (card && globalThis.A11Y_ISSUES_TABLE && globalThis.A11Y_ISSUES_TABLE.stepElement(card, back ? -1 : 1) >= 0) e.preventDefault();
            return;
        }
        if (key !== 'l' && key !== 'p') return;
        const row = t && t.closest ? t.closest('.issues-table tbody tr') : null;
        // P turns the highlight of the element an open card shows on or off.
        const btn = !row ? null
            : key === 'l' ? row.querySelector('.card-hl-btn')
            : row.classList.contains('is-open') ? row.querySelector('.example-node:not([hidden]) .occ-hl-btn') : null;
        if (btn) { e.preventDefault(); btn.click(); }
    });
    window.addEventListener('pagehide', () => clearHighlight({ force: true }));
    document.addEventListener('visibilitychange', () => { if (document.hidden) clearHighlight({ force: true }); });

    // Enter in the label field scans, as a form's submit would.
    labelInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing && !runBtn.disabled) {
            e.preventDefault();
            runBtn.click();
        }
    });

    // The empty state's own Scan button does what the scan bar's does.
    document.getElementById('emptyScan')?.addEventListener('click', () => { if (!runBtn.disabled) runBtn.click(); });

    runBtn.addEventListener('click', () => {
        runScanFromUi().catch((e) => {
            setBusy(false);
            showError(e);
        });
    });

    // The session as one payload, as the lab's reports are built
    // (workflow-payload-builder.js): every scan, in the order made.
    function buildSessionPayload(scans) {
        let payload = null;
        if (
            WORKFLOW_BUILDER_API &&
            typeof WORKFLOW_BUILDER_API.createWorkflowPayloadBuilder === 'function' &&
            WORKFLOW_DEPS_API &&
            WORKFLOW_DEPS_API.METRIC_DEFS &&
            typeof WORKFLOW_DEPS_API.buildGlobalSummary === 'function'
        ) {
            try {
                const builder = WORKFLOW_BUILDER_API.createWorkflowPayloadBuilder({
                    METRIC_DEFS: WORKFLOW_DEPS_API.METRIC_DEFS,
                    sortByOrderKey: WORKFLOW_DEPS_API.sortByOrderKey,
                    buildGlobalSummary: WORKFLOW_DEPS_API.buildGlobalSummary,
                    cryptoSha1Hex16: WORKFLOW_DEPS_API.cryptoSha1Hex16
                });
                payload = builder.finalizeWorkflowPayload(
                    builder.buildWorkflowPayloadBase({
                        url: (scans[0] && scans[0].url) || null,
                        scenarioName: null,
                        scans,
                        workflowScreenshots: [],
                        cancelled: false,
                        failed: false,
                        errorDetails: null,
                        debugNative: false,
                        includeScanScreenshots: true,
                        timestamp: isoNow()
                    })
                );
            } catch (e) {
                console.warn('[A11Y] could not build the session payload', e);
                payload = null;
            }
        }
        return payload || { ok: true, createdAt: isoNow(), scans };
    }

    // "surea11y-session-2026-11-12-10-42.json".
    function sessionFileName() {
        return `surea11y-session-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    }

    // Scans' results, as the lab reports them: what they share, then each
    // scan with its page's picture and its findings.
    function renderScansView(given, shownIds) {
        shownScanIds = Array.isArray(shownIds) ? shownIds : [];
        resetPinned();
        const payload = buildSessionPayload(given);
        const scans = Array.isArray(payload.scans) ? payload.scans : given;
        out.textContent = '';
        clearScreenshotUi();
        clearScreenshotDialogItems();
        // Findings across scans only says something for several: for one,
        // it would repeat the scan's own results.
        if (scans.length > 1) renderGlobalFindingsBlock(out, payload);
        renderDispersionBlock(out, scans);

        for (let i = 0; i < scans.length; i++) {
            const scan = scans[i];
            if (!scan) continue;

            // Optional header line per scan
            const header = document.createElement('div');
            header.className = 'scan-heading';

            const label = scan.label ? String(scan.label) : '';
            const url = scan.url ? String(scan.url) : '';
            const scanId = scan.scanId ? String(scan.scanId) : (scan.id ? String(scan.id) : '');
            // Every profile it checked against: "WCAG 2.2 AA + WAI-ARIA 1.2".
            const targetLabel = String(globalThis.A11Y_REPORT_SCAN?.scanProfilesLabel(scan) || '');

            const num = document.createElement('span');
            num.className = 'scan-heading-num';
            num.textContent = `${i + 1}/${scans.length}`;
            const name = document.createElement('span');
            name.className = 'scan-heading-name';
            name.textContent = label || url || t('Scan {n}', { n: i + 1 });
            const meta = document.createElement('span');
            meta.className = 'scan-heading-meta';
            meta.textContent = [label ? url : '', targetLabel].filter(Boolean).join(' · ');
            if (scanId) header.dataset.scanId = scanId;
            header.append(num, name, meta);

            out.appendChild(header);

            // This is the "left screenshot, right table" row, same as your live-run UI
            const row = document.createElement('div');
            row.className = 'resultsRow';

            const screenshot = (scan.screenshot && typeof scan.screenshot === 'object') ? scan.screenshot : null;
            const shot = (scan.screenshots && scan.screenshots.length >= 1) ? scan.screenshots[0] : screenshot;
            const dataUrl = (shot && typeof shot.dataUrl === 'string') ? shot.dataUrl : null;

            if (dataUrl) {
                const fig = document.createElement('figure');
                fig.className = 'shotWrap';

                const box = document.createElement('div');
                box.className = 'shotBox';

                const img = document.createElement('img');
                img.className = 'shotImg';
                img.alt = t('Screenshot captured after the scan');
                img.src = dataUrl;

                box.appendChild(img);

                const ratio = (typeof scan.viewportRatio === 'number' && Number.isFinite(scan.viewportRatio) && scan.viewportRatio > 0)
                    ? scan.viewportRatio
                    : null;

                if (ratio) {
                    box.style.setProperty('--shot-ratio', `${ratio} / 1`);
                }

                const metaText = /fullpage/i.test(String(shot && shot.mode || '')) ? t('Full page') : t('Visible area');

                const clickableBox = makeScreenshotButton({
                    boxEl: box,
                    imgEl: img,
                    metaText,
                    titleText: t('Screenshot preview, scan {n}', { n: i + 1 })
                });

                fig.appendChild(clickableBox);

                const cap = document.createElement('figcaption');
                cap.className = 'shotMeta';
                cap.textContent = metaText;

                fig.appendChild(cap);

                row.appendChild(fig);
            }

            const scanOut = document.createElement('div');
            scanOut.className = 'scanOut';
            row.appendChild(scanOut);

            out.appendChild(row);

            if (scan.canonical && Array.isArray(scan.canonical.findings)) {
                ISSUES_TABLE.renderInto(scanOut, scan, { enableDialogs: true });
            } else {
                scanOut.textContent = JSON.stringify(scan, null, 2);
            }
        }
    }

    // A scan as the session lists it: its label, else its page's title or
    // address.
    function scanTitleOf(scan) {
        return String((scan && (scan.label || scan.pageTitle || scan.title || scan.url)) || t('Untitled scan'));
    }

    function failingCountOf(scan) {
        const findings = scan && scan.canonical && Array.isArray(scan.canonical.findings) ? scan.canonical.findings : [];
        return findings.filter((f) => f && f.outcome === 'fail').length;
    }

    function sessionItem(record) {
        const scan = record.scan;
        const title = scanTitleOf(scan);
        const li = document.createElement('li');
        li.className = 'session-item';
        li.dataset.scanId = record.scanId;

        const text = document.createElement('span');
        text.className = 'session-item-text';
        const name = document.createElement('span');
        name.className = 'session-item-name';
        name.textContent = title;
        const meta = document.createElement('span');
        meta.className = 'session-item-meta';
        const fails = failingCountOf(scan);
        const time = new Date(record.addedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        meta.textContent = [scan && scan.label && scan.url ? scan.url : '', time].filter(Boolean).join(' · ');
        text.append(name, meta);

        const badge = document.createElement('span');
        badge.className = 'session-item-badge' + (fails ? ' is-fail' : ' is-ok');
        badge.textContent = fails ? t('{count, plural, one {# failure} other {# failures}}', { count: fails }) : t('No failures');

        const actions = document.createElement('span');
        actions.className = 'session-item-actions';
        const show = document.createElement('button');
        show.type = 'button';
        show.className = 'btn btn-small';
        show.dataset.action = 'show';
        show.textContent = t('View');
        show.setAttribute('aria-label', t('View {name}', { name: title }));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn btn-small btn-ghost';
        remove.dataset.action = 'remove';
        remove.textContent = t('Remove');
        remove.setAttribute('aria-label', t('Remove {name}', { name: title }));
        actions.append(show, remove);

        li.append(badge, text, actions);
        return li;
    }

    // The session's list, its count, and what the buttons can do with it.
    async function renderSessionList() {
        const records = await scanSession.list();
        const n = records.length;
        // How many scans the session holds, once it holds more than the one
        // Results shows: said in words ("3 scans"), so it does not read as
        // the session's number; a narrow panel shows the number by an icon.
        if (sessionCountEl) {
            const words = t('{count, plural, one {# scan} other {# scans}}', { count: n });
            sessionCountEl.hidden = n < 2;
            sessionCountEl.title = words;
            sessionCountEl.innerHTML = n < 2 ? ''
                : '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="7" y="3" width="13" height="15" rx="2"/><path d="M4 7v12a2 2 0 0 0 2 2h10"/></svg>' +
                  '<span class="tab-count-long" aria-hidden="true"></span><span class="tab-count-short" aria-hidden="true"></span><span class="visually-hidden"></span>';
            if (n >= 2) {
                sessionCountEl.querySelector('.tab-count-long').textContent = words;
                sessionCountEl.querySelector('.tab-count-short').textContent = globalThis.A11Y_I18N ? globalThis.A11Y_I18N.formatNumber(n) : String(n);
                sessionCountEl.querySelector('.visually-hidden').textContent = ', ' + words;
            }
        }
        if (sessionEmptyEl) sessionEmptyEl.hidden = n > 0;
        if (sessionListEl) {
            sessionListEl.hidden = !n;
            sessionListEl.replaceChildren(...records.map(sessionItem));
        }
        if (sessionShowAllBtn) sessionShowAllBtn.hidden = n < 2;
        syncActionButtons(n);
        if (!n) hideNewSessionConfirm();
        return records;
    }

    sessionListEl?.addEventListener('click', async (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('button[data-action]') : null;
        const li = btn ? btn.closest('.session-item') : null;
        if (!btn || !li) return;
        const records = await scanSession.list();
        const record = records.find((r) => r.scanId === li.dataset.scanId);
        if (!record) return;
        if (btn.dataset.action === 'show') {
            renderScansView([record.scan], [record.scanId]);
            setStatus(t('Showing {name}.', { name: scanTitleOf(record.scan) }));
            selectTab('results');
            return;
        }
        // Removed: focus goes to the scan after it, else before it, else the
        // list's heading, so it is not lost with the button.
        const index = records.indexOf(record);
        await scanSession.remove(record.scanId);
        // The scan on display went with it: clear the results and picture, or
        // keep what is shown when it was another one (Show all: the rest stay).
        if (shownScanIds.includes(record.scanId)) {
            const rest = globalThis.A11Y_SCAN_SESSION.shownAfterRemoval(shownScanIds, record.scanId);
            const remaining = records.filter((r) => rest.includes(r.scanId));
            if (remaining.length) renderScansView(remaining.map((r) => r.scan), rest);
            else {
                shownScanIds = [];
                resetPinned();
                out.textContent = '';
                clearScreenshotUi();
                clearScreenshotDialogItems();
            }
        }
        const left = await renderSessionList();
        const next = left[index] || left[index - 1];
        const focusTo = next
            ? sessionListEl.querySelector(`.session-item[data-scan-id="${CSS.escape(next.scanId)}"] button[data-action="remove"]`)
            : document.getElementById('sessionTitle');
        try { focusTo?.focus(); } catch {}
        setStatus(t('Removed {name} from this session.', { name: scanTitleOf(record.scan) }));
    });

    sessionShowAllBtn?.addEventListener('click', async () => {
        const records = await scanSession.list();
        if (!records.length) return;
        renderScansView(records.map((r) => r.scan), records.map((r) => r.scanId));
        setStatus(t('Showing all {count} scans.', { count: records.length }));
        selectTab('results');
    });

    // Export, as a menu button (the APG menu button pattern): Enter, Space
    // or the arrows open it, the arrows, Home and End move in it, Escape or
    // Tab closes it.
    const exportMenu = document.getElementById('exportMenu');
    const exportItems = () => Array.from(exportMenu ? exportMenu.querySelectorAll('[role="menuitem"]') : []);
    function openExportMenu(focusIndex = 0) {
        if (!exportMenu) return;
        exportMenu.hidden = false;
        downloadBtn.setAttribute('aria-expanded', 'true');
        const items = exportItems();
        try { items[(focusIndex + items.length) % items.length]?.focus(); } catch {}
    }
    function closeExportMenu({ focusButton = false } = {}) {
        if (!exportMenu || exportMenu.hidden) return;
        exportMenu.hidden = true;
        downloadBtn.setAttribute('aria-expanded', 'false');
        if (focusButton) try { downloadBtn.focus(); } catch {}
    }
    downloadBtn.addEventListener('click', () => {
        if (exportMenu && !exportMenu.hidden) closeExportMenu();
        else openExportMenu(0);
    });
    downloadBtn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); openExportMenu(0); }
        if (e.key === 'ArrowUp') { e.preventDefault(); openExportMenu(-1); }
    });
    exportMenu?.addEventListener('keydown', (e) => {
        const items = exportItems();
        const i = items.indexOf(document.activeElement);
        const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key];
        if (to !== undefined) {
            e.preventDefault();
            items[(to + items.length) % items.length]?.focus();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeExportMenu({ focusButton: true });
        } else if (e.key === 'Tab') {
            closeExportMenu();
        }
    });
    document.addEventListener('click', (e) => {
        if (exportMenu && !exportMenu.hidden && !e.target.closest('.menu-wrap')) closeExportMenu();
    });

    function downloadText(filename, text, type) {
        const blob = new Blob([text], { type });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    exportMenu?.addEventListener('click', async (e) => {
        const item = e.target.closest('[data-export]');
        if (!item) return;
        closeExportMenu({ focusButton: true });
        const records = await scanSession.list();
        if (!records.length) return;
        const payload = buildSessionPayload(records.map((r) => r.scan));
        const n = t('{count, plural, one {# scan} other {# scans}}', { count: records.length });
        const base = sessionFileName().replace(/\.json$/, '');
        const EXPORT = globalThis.A11Y_SESSION_EXPORT;
        try {
            if (item.dataset.export === 'json') {
                downloadJson(sessionFileName(), payload);
                // Only the lab's own file can be opened again: it keeps the session.
                await scanSession.markShared();
                setStatus(t('Exported the session: {n}. Open the file in the lab’s Open report.', { n }), 'ok');
            } else if (item.dataset.export === 'csv' && EXPORT) {
                downloadText(`${base}.csv`, EXPORT.toCsv(payload, { i18n: await resultsTranslator() }), 'text/csv;charset=utf-8');
                setStatus(t('Exported a spreadsheet of {n}: one row per element.', { n }), 'ok');
            } else if (item.dataset.export === 'html' && EXPORT) {
                downloadText(`${base}.html`, EXPORT.toHtml(payload, { i18n: await resultsTranslator() }), 'text/html;charset=utf-8');
                setStatus(t('Exported a report of {n}, one file that opens in any browser.', { n }), 'ok');
            }
        } catch (err) {
            setStatus(t('Could not export it ({error}).', { error: String(err && err.message ? err.message : err) }), 'error');
        }
    });

    // Whether the lab answers: it serves the page the session opens in.
    async function labIsRunning() {
        try {
            const res = await fetch(SERVER_BASE + '/', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(2500) });
            return res.ok;
        } catch {
            return false;
        }
    }

    openInLabBtn?.addEventListener('click', async () => {
        const records = await scanSession.list();
        if (!records.length) return;
        setStatus(t('Opening in the lab…'), 'busy');
        try {
            if (!(await labIsRunning())) {
                setStatus(t('The lab is not running at {address}. Start it and try again, or export the session and open the file in the lab later.', { address: SERVER_BASE }), 'error');
                return;
            }
            const res = await runtimeSendMessage({
                type: 'POST_TO_UI_TAB',
                payload: buildSessionPayload(records.map((r) => r.scan)),
                fileName: sessionFileName()
            });
            if (!res || !res.ok) throw new Error(res && res.error ? res.error : 'the lab did not take it');
            await scanSession.markShared();
            setStatus(t('Opened in the lab: {count, plural, one {# scan} other {# scans}}, ready in its Open report tab.', { count: records.length }), 'ok');
        } catch (e) {
            setStatus(t('Could not open it in the lab ({error}). Export the session instead.', { error: String(e && e.message ? e.message : e) }), 'error');
        }
    });

    // Clearing the session, asked first when it would discard scans not yet opened
    // in the lab or downloaded.
    function hideNewSessionConfirm() {
        if (newSessionConfirm) newSessionConfirm.hidden = true;
    }

    async function startNewSession(note) {
        resetPinned();
        await scanSession.clear();
        hideNewSessionConfirm();
        out.textContent = '';
        shownScanIds = [];
        clearScreenshotUi();
        labelInput.value = '';
        setStatus(note);
    }

    newSessionBtn?.addEventListener('click', async () => {
        const unshared = await scanSession.unsharedCount();
        if (!unshared) {
            await startNewSession(t('Session cleared.'));
            try { runBtn.focus(); } catch {}
            return;
        }
        newSessionConfirmText.textContent = t('{count, plural, one {# scan has not been opened in the lab or exported as a lab session. Clearing the session discards it.} other {# scans have not been opened in the lab or exported as a lab session. Clearing the session discards them.}}', { count: unshared });
        newSessionConfirm.hidden = false;
        try { newSessionConfirmText.focus(); } catch {}
    });

    newSessionDiscardBtn?.addEventListener('click', async () => {
        await startNewSession(t('Session cleared. Its scans were discarded.'));
        try { runBtn.focus(); } catch {}
    });

    newSessionKeepBtn?.addEventListener('click', () => {
        hideNewSessionConfirm();
        try { newSessionBtn.focus(); } catch {}
    });

    // The session, as kept: here and in the other panel when either changes it.
    scanSession.onChange(() => { renderSessionList().catch(() => {}); });
    renderSessionList().catch(() => {});

    loadProfile().catch(() => {});

    loadContextAndExclude().catch(() => {});

    loadCustomCssState().catch(() => {});
}

function initWhenReady() {
    // root exists immediately, but UI elements appear after fetch(ui.html)
    if (document.getElementById('run')) {
        initUi();
        return;
    }
    setTimeout(initWhenReady, 25);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWhenReady);
} else {
    initWhenReady();
}