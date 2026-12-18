'use strict';

// The pages a loop or a crawl runs its items on at once: a new page of the
// same browser, set up as the run's page is (viewport, media, language).

const {applyLanguage, applyMediaConditions} = require('./emulation');

// What the runner sets up on every page before it loads (ctx.preparePage: core's
// hooks, identity, headers, timezone, diagnostics). Never fails the step.
async function prepareWorkerPage(ctx, workerPage) {
    if (typeof ctx?.preparePage !== 'function') return;
    try {
        await ctx.preparePage(workerPage);
    } catch {
    }
}

/** A new page in the context, in a window of its own where the browser can open one. */
async function newVisiblePage(context) {
    try {
        return await context.newPage({ type: 'window' });
    } catch {
        return context.newPage();
    }
}

async function createCrawlWorkerTarget(page, ctx, {isolation, inheritViewport} = {}) {
    const iso = (isolation === 'context') ? 'context' : 'page';
    const baseViewport = inheritViewport ? page.viewport?.() : null;

    if (iso === 'context') {
        const browser = page.browser();
        const workerContext = await browser.createBrowserContext();
        const workerPage = await workerContext.newPage();
        // A11Y_STEALTH: the worker presents itself as the run's page does (ctx.preparePage does it too).
        const stealth = require('../../server-side/stealth');
        if (stealth.stealthOn() && typeof ctx?.preparePage !== 'function') await stealth.stealthPageNow(workerPage);
        await prepareWorkerPage(ctx, workerPage);

        if (ctx?._visionDeficiency) {
            await workerPage.emulateVisionDeficiency(ctx._visionDeficiency).catch(() => {
            });
        }
        await applyMediaConditions(workerPage, ctx);
        await applyLanguage(workerPage, ctx);
        if (baseViewport?.width && baseViewport?.height) {
            await workerPage.setViewport(baseViewport).catch(() => {
            });
        }
        return {workerPage, workerContext, isolation: 'context'};
    }

    // In a window of its own, not a tab beside the run's: a background tab is
    // hidden, and Chrome runs no animation frame, mouse event or screenshot in
    // it, so every scan on it waited out its stage limit.
    const workerPage = await newVisiblePage(page.browserContext());
    await prepareWorkerPage(ctx, workerPage);
    if (ctx?._visionDeficiency) {
        await workerPage.emulateVisionDeficiency(ctx._visionDeficiency).catch(() => {
        });
    }
    await applyMediaConditions(workerPage, ctx);
    await applyLanguage(workerPage, ctx);
    if (baseViewport?.width && baseViewport?.height) {
        await workerPage.setViewport(baseViewport).catch(() => {
        });
    }
    return {workerPage, workerContext: null, isolation: 'page'};
}

/**
 * What the page a parallel loop or crawl starts from has that a new page does
 * not: the CSS injectCss added to it, and its sessionStorage, which a new tab
 * never shares.
 */
async function readStartState(page) {
    try {
        return await page.evaluate(() => {
            let session = [];
            try {
                session = Object.keys(sessionStorage).map((key) => [key, sessionStorage.getItem(key)]);
            } catch {
            }
            return {
                css: Array.from(document.querySelectorAll('style[data-wf-injected]'), (el) => el.textContent),
                origin: location.origin,
                session
            };
        });
    } catch {
        return {css: [], origin: '', session: []};
    }
}

/** A worker page in the same browser context starts with the start page's sessionStorage, while it has none of its own. */
async function seedSessionStorage(workerPage, state, isolation) {
    if (isolation === 'context' || !state?.session?.length || typeof workerPage.evaluateOnNewDocument !== 'function') return;
    await workerPage.evaluateOnNewDocument((origin, entries) => {
        try {
            if (location.origin !== origin || sessionStorage.length) return;
            for (const [key, value] of entries) sessionStorage.setItem(key, value);
        } catch {
        }
    }, state.origin, state.session).catch(() => {});
}

/** Adds the start page's injected CSS that the worker page's document does not have yet. */
async function addStartCss(workerPage, state) {
    if (!state?.css?.length) return;
    await workerPage.evaluate((list) => {
        const present = new Set(Array.from(document.querySelectorAll('style[data-wf-injected]'), (el) => el.textContent));
        for (const css of list) {
            if (present.has(css)) continue;
            const style = document.createElement('style');
            style.setAttribute('data-wf-injected', '');
            style.textContent = css;
            (document.head || document.documentElement).appendChild(style);
        }
    }, state.css).catch(() => {});
}

module.exports = {
    addStartCss,
    createCrawlWorkerTarget,
    readStartState,
    seedSessionStorage
};
