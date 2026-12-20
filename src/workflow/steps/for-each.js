'use strict';

// The For each element step: the elements it finds, and its steps run on each
// of them, one after another or on several pages at once.

const {
    _isVisible,
    clearScopeAttr,
    setScopeAttr,
    waitForOneDeep
} = require('../engine/deep-query');
const {clampConcurrency, formatActionPrefix} = require('../engine/step-helpers');
const {createChildContext} = require('../engine/context');
const {addStartCss, createCrawlWorkerTarget, readStartState, seedSessionStorage} = require('../engine/worker-pages');
const {
    isContextDestroyedError,
    normalizeWaitUntil,
    safePageUrl,
    startPossibleNavigationWatch,
    waitForPossibleNavigation,
    waitForRenderSettle,
    waitForSel,
    withNavResilience
} = require('../engine/nav');
const {isDisabled, isNonEmptyString, sleep, toNumber} = require('../engine/utils');
const {postStepDelay} = require('../engine/post-step-delay');
const {pushLog} = require('../engine/log');
const {recordIterationFailure} = require('../engine/iteration-failures');
const {rewriteCtxInLoopBody} = require('../engine/vars');
const {loopOrder} = require('../engine/plan-order');
const {budgetOver, loopAsksForItself, takePlace, takePlaceAlways, wantPlaces} = require('../engine/page-budget');

// The engine's own functions these steps call, to run the steps inside them;
// set by the engine when it loads (it requires this module first).
let applyActions, runActionAction;

function bindEngine(engine) {
    ({applyActions, runActionAction} = engine);
}

async function stepForEachElement(page, action, ctx, _localVars, depth, actionPathPrefix, _selector, timeout) {
    // Prefer action.targetSelector, fallback to old action.context for backward compatibility.
    const sel = isNonEmptyString(action.targetSelector)
        ? action.targetSelector.trim()
        : (isNonEmptyString(action.context) ? action.context.trim() : '');
    if (!sel) return;

    const reverse = action.reverse === true;
    const limit = (typeof action.limit === 'number' && action.limit > 0) ? action.limit : 0;
    const nested = Array.isArray(action.actions) ? action.actions : [];
    const iterSetupActions = Array.isArray(action.iterSetupActions)
        ? action.iterSetupActions.filter(s => !isDisabled(s))
        : null;
    const continueOnIterationError = action.continueOnIterationError === true;
    const maxIterationErrors = Number.isFinite(action.maxIterationErrors) ? action.maxIterationErrors : Infinity;
    let iterationErrors = 0;

    const preparedIterSetup = iterSetupActions && iterSetupActions.length
        ? iterSetupActions
        : null;
    const dynamic = action.dynamic === true;
    const itemOrder = loopOrder(ctx);
    const dedupeBy = (action.dedupeBy === 'text') ? 'text' : 'href';
    const onlyVisible = action.onlyVisible === true;

    let staticTotal = null;
    if (!dynamic) {
        try {
            const initial = await page.$$(sel);
            staticTotal = initial.length;
            for (const h of initial) await h.dispose().catch(() => {});
        } catch {}
    }

    // Optional concurrency (crawlQueue-style)
    // Within the field's 1 to 8, for a value only known now (a {var:…}).
    const concurrency = clampConcurrency(action.concurrency);
    const isolation = (action.isolation === 'context') ? 'context' : 'page';
    const closeWorkerPages = action.closeWorkerPages !== false; // default true
    const maxSeconds = Number.isFinite(action.maxSeconds) ? action.maxSeconds : null;
    const perPageDelayMs = Math.max(0, Math.floor(toNumber(action.perPageDelayMs, 0)));

    // Items found inside an outer loop's item carry a mark only this page has,
    // so fresh worker pages could not find them: they run here, one at a time.
    const insideOuterItem = sel.includes('[data-wf-scope=');
    if (concurrency > 1 && insideOuterItem) {
        pushLog(ctx, 'warning', `${formatActionPrefix(actionPathPrefix)}forEachElement: its items are inside an outer loop's item, so they run one at a time`, {depth});
        loopAsksForItself(ctx);
    }

    if (concurrency > 1 && !insideOuterItem) {
        try {
            // v1 safety: concurrent mode requires a stable target list
            if (dynamic) {
                throw new Error("forEachElement: concurrency > 1 does not support dynamic=true yet.");
            }

            const plan = await buildForEachElementPlan(page, sel, {
                reverse,
                limit,
                dedupeBy,
                timeout,
                onlyVisible
            });

            await runForEachElementConcurrent({
                action,
                parentCtx: ctx,
                mainPage: page,
                sel,
                plan,
                concurrency,
                isolation,
                closeWorkerPages,
                maxSeconds,
                perPageDelayMs,
                timeout,
                depth,
                actionPathPrefix,
                itemOrder
            });
        } finally {
            // Also when the loop failed before opening its workers.
            loopAsksForItself(ctx);
        }

        return;
    }

    // staticTotal counts every match; `limit` is what actually caps the
    // iterations, so the total we report - and that a step counter sizes
    // the loop from - is the smaller of the two.
    const effectiveTotal = (staticTotal == null)
        ? null
        : (limit ? Math.min(staticTotal, limit) : staticTotal);

    const visited = new Set();
    let processed = 0;
    let loopStarted = false;

    const getKey = async (handle) => {
        return _forEachGetKey(handle, dedupeBy);
    };

    while (true) {
        // 1) Iteration setup actions (not element-scoped)
        if (preparedIterSetup && preparedIterSetup.length) {
            try {
                await applyActions(page, preparedIterSetup, null, 0, ctx, Object.create(null), depth + 1, actionPathPrefix);
            } catch (err) {
                if (err && err._wfSkipIteration) {
                    // Important: do not advance processed here, iterSetupActions happens before selecting an element
                    pushLog(ctx, 'info', `Iteration skipped (iterSetupActions) (${processed}/${staticTotal ?? '?'})`);
                    await postStepDelay(ctx, page);
                    continue;
                }
                throw err;
            }
        }

        // Stop if nothing matches anymore. Before the first item the
        // targets may still be rendering, so that check gets the whole
        // timeout; once the loop has run, a selector that matches
        // nothing (say, "panels not yet open" after opening them all)
        // means the work is done, and waiting the timeout out again
        // would only add it to every loop's end.
        const hasHandle = await waitForOneDeep(page, sel, {
            timeout: loopStarted ? Math.min(timeout, LOOP_END_CHECK_MS) : timeout,
            visible: false
        }).catch(() => null);
        loopStarted = true;
        const has = !!hasHandle;
        try { if (hasHandle) await hasHandle.dispose(); } catch {}
        if (!has) break;

        let handles = await page.$$(sel);
        if (!handles.length) break;
        if (reverse) handles = handles.slice().reverse();

        let candidate = null;

        if (dynamic) {
            for (const h of handles) {
                if (onlyVisible) {
                    const visible = await _isVisible(h);
                    if (!visible) {
                        await h.dispose().catch(() => {});
                        continue;
                    }
                }

                const key = await getKey(h);
                if (key && !visited.has(key)) {
                    candidate = {h, key};
                    break;
                }

                await h.dispose().catch(() => {});
            }
            if (!candidate) break;
        } else {
            const h = handles[processed] || null;
            if (!h) break;

            if (onlyVisible) {
                const visible = await _isVisible(h);
                if (!visible) {
                    await h.dispose().catch(() => {});
                    processed += 1;
                    if (limit && processed >= limit) break;
                    continue;
                }
            }

            const key = await getKey(h);
            candidate = {h, key};

            // Static lists in SPAs can reorder after each interaction.
            // If the index now points to an already-visited item, pick
            // the next unvisited candidate from the current snapshot.
            if (candidate.key && visited.has(candidate.key)) {
                let replacement = null;
                for (let i = 0; i < handles.length; i++) {
                    const hh = handles[i];
                    if (hh === h) continue;
                    if (onlyVisible) {
                        const visible = await _isVisible(hh);
                        if (!visible) continue;
                    }
                    const kk = await getKey(hh);
                    if (!kk || visited.has(kk)) continue;
                    replacement = {h: hh, key: kk};
                    break;
                }
                if (replacement) {
                    await h.dispose().catch(() => {});
                    candidate = replacement;
                }
            }
        }

        const keepHandle = candidate?.h || null;

        // Dispose any remaining handles we didn't pick to avoid leaks
        try {
            for (const h of handles) {
                if (keepHandle && h === keepHandle) continue;
                await h.dispose().catch(() => {});
            }
        } catch {}

        if (candidate.key) visited.add(candidate.key);

        // 2) Scope the chosen element
        let {scopeId, scopeSel} = await setScopeAttr(page, candidate.h);

        // Ensure the scoped element still exists in DOM (SPA rerenders can detach it
        // right after scoping) - if it's gone, the reacquire-or-skip logic below handles
        // it gracefully, so there's no separate hard-fail check here.
        let scopePresent = await page.$(scopeSel).catch(() => null);
        if (scopePresent) {
            await scopePresent.dispose().catch(() => {});
        } else {
            // Try to reacquire the candidate and re-scope once
            // We use the already-computed candidate.key (href/text) to match the right element.
            pushLog(ctx, 'warning', `Scoped element disappeared, reacquiring once: ${scopeSel}`, { depth });

            // Refresh handles and pick the one matching candidate.key (or fallback to same index)
            let fresh = await page.$$(sel);
            if (reverse) fresh = fresh.slice().reverse();

            let replacement = null;

            if (candidate.key) {
                for (const h of fresh) {
                    if (onlyVisible) {
                        const visible = await _isVisible(h);
                        if (!visible) { await h.dispose().catch(() => {}); continue; }
                    }
                    const k = await getKey(h);
                    if (k && k === candidate.key) { replacement = h; break; }
                    await h.dispose().catch(() => {});
                }
            } else {
                // No key available, fallback to index
                replacement = fresh[processed] || null;
                // Dispose others to avoid leaks
                for (let i = 0; i < fresh.length; i++) {
                    if (fresh[i] !== replacement) await fresh[i].dispose().catch(() => {});
                }
            }

            if (!replacement) {
                // Nothing to scope anymore, treat as "skip iteration"
                await clearScopeAttr(page, scopeId).catch(() => {});
                processed += 1;
                if (limit && processed >= limit) break;
                await postStepDelay(ctx, page);
                continue;
            }

            // Replace candidate handle, re-scope
            try { if (candidate.h) await candidate.h.dispose().catch(() => {}); } catch {}
            candidate.h = replacement;

            const rescoped = await setScopeAttr(page, candidate.h);
            // IMPORTANT: use the new scopeId/scopeSel from now on
            await clearScopeAttr(page, scopeId).catch(() => {}); // clear the old (best effort)
            scopeId = rescoped.scopeId;
            scopeSel = rescoped.scopeSel;
        }

        const loopVars = Object.create(null);

        // 3) PreActions are element-scoped (run before main nested actions)
        const preActions = Array.isArray(action.preActions) ? action.preActions.filter(s => !isDisabled(s)) : null;
        const preparedPre = (preActions && preActions.length)
            ? preActions.map(s => rewriteCtxInLoopBody(s, scopeSel))
            : null;

        // 4) Main nested actions are element-scoped
        const nestedFiltered = nested.filter(s => !isDisabled(s));
        const prepared = nestedFiltered.map(s => rewriteCtxInLoopBody(s, scopeSel));

        const previousIter = ctx._iterVars;
        ctx._iterVars = {index: processed, total: staticTotal};

        // per-iteration lexical scope
        ctx.pushVarScope({
            index: processed,
            oneBased: processed + 1,
            total: staticTotal
        });
        // What :ctx means for custom steps and branches run from this iteration.
        const previousCtxScope = ctx._ctxScope;
        ctx._ctxScope = scopeSel;
        const previousOrderFrame = ctx._orderFrame;
        ctx._orderFrame = itemOrder(processed);

        const actionPrefix = formatActionPrefix(actionPathPrefix);
        pushLog(ctx, 'info', `${actionPrefix}forEachElement item ${processed + 1}/${effectiveTotal ?? '?'}`, {
            depth,
            actionPath: actionPrefix.trim().replace(/^Action\s+/, ''),
            stepEvent: 'loop-iteration',
            loopType: 'forEachElement',
            index: processed,
            total: effectiveTotal
        });

        try {
            if (preparedPre && preparedPre.length) {
                try {
                    await applyActions(page, preparedPre, null, 0, ctx, loopVars, depth + 1, actionPathPrefix);
                } catch (err) {
                    if (err && err._wfSkipIteration) {
                        await clearScopeAttr(page, scopeId);

                        processed += 1;
                        if (limit && processed >= limit) break;

                        pushLog(ctx, 'info', `Iteration skipped (preActions) (${processed}/${staticTotal ?? '?'})`);
                        await postStepDelay(ctx, page);
                        continue;
                    }
                    throw err;
                }
            }

            try {
                await applyActions(page, prepared, null, 0, ctx, loopVars, depth + 1, actionPathPrefix);
            } catch (err) {
                if (err && err._wfSkipIteration) {
                    await clearScopeAttr(page, scopeId);

                    processed += 1;
                    if (limit && processed >= limit) break;

                    pushLog(ctx, 'info', `Iteration skipped (${processed}/${staticTotal ?? '?'})`);
                    await postStepDelay(ctx, page);
                    continue;
                }

                // retry once if the SPA swapped context during nested actions
                if (isContextDestroyedError(err)) {
                    pushLog(ctx, 'warning', 'Context swapped during iteration, retrying nested actions once');
                    await withNavResilience(
                        page,
                        () => applyActions(page, prepared, null, 0, ctx, loopVars, depth + 1, actionPathPrefix),
                        {retries: 1, afterNavWait: 'domcontentloaded', timeout}
                    );
                } else {
                    throw err;
                }
            } finally {
                ctx._iterVars = previousIter;
            }

            await clearScopeAttr(page, scopeId);

            processed += 1;
            if (limit && processed >= limit) break;
            await postStepDelay(ctx, page);

        } catch (err) {
            if (err && err._wfCancelled) throw err;

            if (err && err._wfSkipIteration) {
                processed += 1;
                if (limit && processed >= limit) break;
                await postStepDelay(ctx, page);
                continue;
            }

            iterationErrors += 1;

            const msg = String(err && err.message ? err.message : err);

            recordIterationFailure(ctx, {
                iteratorType: 'forEachElement',
                iteratorLabel: action.label || null,
                iterationIndex: processed,
                iterationOneBased: processed + 1,
                iterationTotal: staticTotal ?? null,
                error: msg,
                url: safePageUrl(page) || null
            });

            pushLog(ctx, 'error', `forEachElement iteration ${processed + 1}/${staticTotal ?? '?'} failed, continuing: ${msg}`, {depth});

            // Best effort cleanup and recovery for next iteration
            try {
                await clearScopeAttr(page, scopeId);
            } catch {}

            if (!continueOnIterationError) {
                err.action = action;
                throw err;
            }

            if (iterationErrors >= maxIterationErrors) {
                throw new Error(`forEachElement stopped after ${iterationErrors} iteration errors`);
            }

            processed += 1;
            if (limit && processed >= limit) break;
            await postStepDelay(ctx, page);
            continue;

        } finally {
            // Ensure we don't leak the element handle for this iteration
            try {
                if (candidate && candidate.h) await candidate.h.dispose();
            } catch {}
            if (candidate) candidate.h = null;

            // Always restore per-iteration scope
            ctx._ctxScope = previousCtxScope;
            ctx._orderFrame = previousOrderFrame;
            ctx.popVarScope();
        }
    }
}

/**
 * forEachElement concurrency helpers
 * - Build a stable ordered plan (main page only)
 * - Resolve the corresponding element on each worker page
 * - Run one iteration using the same semantics as sequential mode
 */

async function _forEachGetKey(handle, dedupeBy) {
    try {
        if (dedupeBy === 'text') {
            return await handle.evaluate(el => (el.textContent || '').replace(/\s+/g, ' ').trim());
        }
        return await handle.evaluate(el => {
            const href = (el.getAttribute && el.getAttribute('href')) || el.href || '';
            const hrefText = String(href || '').trim();
            if (hrefText) return hrefText;
            // Fallback for non-link targets (e.g. menu options in SPAs) so
            // dedupe remains stable even when href is absent.
            return (el.textContent || '').replace(/\s+/g, ' ').trim();
        });
    } catch {
        return '';
    }
}

// A target's own label: its text without that of nested items of the same
// kind or of role="group" subtrees, so a section reads the same expanded or not.
async function _forEachGetOwnLabel(handle) {
    try {
        return await handle.evaluate(el => {
            if (el.getAttribute && el.getAttribute('href')) return '';
            const parts = [];
            const walk = (node) => {
                for (const child of Array.from(node.childNodes || [])) {
                    if (child.nodeType === 3) {
                        parts.push(child.nodeValue || '');
                    } else if (child.nodeType === 1) {
                        const role = child.getAttribute ? child.getAttribute('role') : null;
                        if (child.tagName === el.tagName || role === 'group') continue;
                        walk(child);
                    }
                }
            };
            walk(el);
            return parts.join(' ').replace(/\s+/g, ' ').trim();
        });
    } catch {
        return '';
    }
}

// Each handle's own label and how many earlier handles, in DOM order, have the same one.
async function _forEachLabelOccurrences(handles, onlyVisible) {
    const out = new Map();
    const seen = new Map();
    for (const h of handles) {
        if (onlyVisible && !(await _isVisible(h))) continue;
        const label = await _forEachGetOwnLabel(h);
        if (!label) continue;
        const occurrence = seen.get(label) || 0;
        seen.set(label, occurrence + 1);
        out.set(h, {label, occurrence});
    }
    return out;
}

async function buildForEachElementPlan(page, sel, {reverse, limit, dedupeBy, timeout, onlyVisible}) {
    const handles = await page.$$(sel);
    if (!handles.length) return [];

    const ordered = reverse ? handles.slice().reverse() : handles;
    const plan = [];
    const visited = new Set();

    try {
        const labels = await _forEachLabelOccurrences(handles, onlyVisible);
        // Positions are counted the way a worker counts them: in page order, among
        // visible targets when onlyVisible.
        const positions = new Map();
        for (const h of handles) {
            if (onlyVisible && !(await _isVisible(h))) continue;
            positions.set(h, positions.size);
        }

        for (let i = 0; i < ordered.length; i++) {
            if (limit && plan.length >= limit) break;

            const h = ordered[i];

            if (!positions.has(h)) continue;

            const key = await _forEachGetKey(h, dedupeBy);

            if (key) {
                if (visited.has(key)) continue;
                visited.add(key);
            }

            const own = labels.get(h);
            // Store a fallback index for when key is empty or unstable.
            plan.push({index: positions.get(h), key: key || '', label: own ? own.label : '', occurrence: own ? own.occurrence : 0});
        }
    } finally {
        for (const h of handles) {
            try {
                await h.dispose();
            } catch {
            }
        }
    }

    return plan;
}

async function _forEachFindHandleForPlanItem(page, sel, planItem, { reverse, dedupeBy, onlyVisible }) {
    let handles = await page.$$(sel);
    if (!handles.length) return null;

    // Plan indices are page-order positions, so "reverse" does not apply here.

    let chosen = null;

    try {
        // 1) Prefer stable key match when available
        if (planItem && planItem.key) {
            for (const h of handles) {
                if (onlyVisible) {
                    const visible = await _isVisible(h);
                    if (!visible) continue;
                }

                const key = await _forEachGetKey(h, dedupeBy);
                if (key && key === planItem.key) {
                    chosen = h;
                    break;
                }
            }
        }

        // 2) A text key also covers nested items, which differ when the page shows
        // them differently: match the target's own label and its occurrence instead.
        if (!chosen && planItem && planItem.label) {
            const labels = await _forEachLabelOccurrences(handles, onlyVisible);
            for (const [h, own] of labels) {
                if (own.label === planItem.label && own.occurrence === (planItem.occurrence || 0)) {
                    chosen = h;
                    break;
                }
            }
        }

        // 3) Fallback: resolve by index, but if onlyVisible, index must be among visible elements
        if (!chosen) {
            if (onlyVisible) {
                let visibleIndex = -1;
                for (const h of handles) {
                    const visible = await _isVisible(h);
                    if (!visible) continue;
                    visibleIndex += 1;
                    if (visibleIndex === planItem.index) {
                        chosen = h;
                        break;
                    }
                }
            } else {
                chosen = handles[planItem.index] || null;
            }
        }

        // Dispose all non-chosen handles to avoid leaks
        for (const h of handles) {
            if (chosen && h === chosen) continue;
            try { await h.dispose(); } catch {}
        }

        return chosen;
    } catch {
        for (const h of handles) {
            try { await h.dispose(); } catch {}
        }
        return null;
    }
}

// Why a worker page did not have a plan item: what it is on and what the loop's selector finds there.
async function _forEachDescribeMiss(page, sel, planItem) {
    const item = planItem && planItem.key ? `"${planItem.key}"`
        : planItem && planItem.label ? `"${planItem.label}"`
            : `at position ${((planItem && planItem.index) || 0) + 1}`;
    const url = safePageUrl(page) || 'no page';
    let count = null;
    try {
        count = (await page.$$eval(sel, (els) => els.length));
    } catch {
    }
    const found = count === null ? `the page could not be read (${url})`
        : count === 0 ? `nothing matches "${sel}" on ${url}`
            : `${count} elements match "${sel}" on ${url}, none of them this item`;
    return `forEachElement: item ${item} not found on its worker page after reloading it: ${found}.`;
}

async function runForEachElementIterationOnPage({
                                                    page,
                                                    ctx,
                                                    action,
                                                    candidateHandle,
                                                    iterationIndex,
                                                    iterationTotal,
                                                    timeout,
                                                    depth,
                                                    actionPathPrefix,
                                                    itemOrder = null
                                                }) {
    const nested = Array.isArray(action.actions) ? action.actions : [];

    const waitForSelectorSel = isNonEmptyString(action.waitForSelector) ? action.waitForSelector.trim() : null;
    const waitVisible = action.waitVisible !== false; // default true
    const waitTimeout = toNumber(action.waitTimeout, timeout);

    const {scopeId, scopeSel} = await setScopeAttr(page, candidateHandle);

    // Deterministic ordering metadata for scans/screenshots within this iteration
    const _prevIterationIndex = ctx._iterationIndex;
    const _prevScanCounter = ctx._scanCounter;
    const _prevArtifactCounter = ctx._artifactCounter;
    const _prevScanStride = ctx._scanStride;

    ctx._iterationIndex = iterationIndex;
    ctx._scanCounter = 0;
    ctx._artifactCounter = 0;
    // scanStride is only meaningful in crawlQueue, reset it for forEachElement iterations
    ctx._scanStride = null;

    const loopVars = Object.create(null);
    const nestedFiltered = nested.filter(s => !isDisabled(s));
    const prepared = nestedFiltered.map(s => rewriteCtxInLoopBody(s, scopeSel));

    const previousIter = ctx._iterVars;
    ctx._iterVars = {index: iterationIndex, total: iterationTotal};

    ctx.pushVarScope({
        index: iterationIndex,
        oneBased: iterationIndex + 1,
        total: iterationTotal
    });
    const previousCtxScope = ctx._ctxScope;
    ctx._ctxScope = scopeSel;
    const previousOrderFrame = ctx._orderFrame;
    if (itemOrder) ctx._orderFrame = itemOrder(iterationIndex);

    const actionPrefix = formatActionPrefix(actionPathPrefix);
    pushLog(ctx, 'info', `${actionPrefix}forEachElement item ${iterationIndex + 1}/${iterationTotal ?? '?'}`, {
        depth,
        actionPath: actionPrefix.trim().replace(/^Action\s+/, ''),
        stepEvent: 'loop-iteration',
        loopType: 'forEachElement',
        index: iterationIndex,
        total: (iterationTotal == null ? null : iterationTotal)
    });

    const preActions = Array.isArray(action.preActions) ? action.preActions.filter(s => !isDisabled(s)) : null;
    const preparedPre = preActions ? preActions.map(s => rewriteCtxInLoopBody(s, scopeSel)) : null;

    let loopHomeUrl = null;

    // Candidate wrapper to preserve existing semantics (candidate.h usage)
    const candidate = {h: candidateHandle};

    try {
        if (preparedPre && preparedPre.length) {
            try {
                await applyActions(page, preparedPre, null, 0, ctx, loopVars, depth + 1, actionPathPrefix);
            } catch (err) {
                if (err && err._wfSkipIteration) {
                    await clearScopeAttr(page, scopeId);
                    pushLog(ctx, 'info', `Iteration skipped (preActions) (${iterationIndex + 1}/${iterationTotal ?? '?'})`);
                    await postStepDelay(ctx, page);
                    return {skipped: true};
                }
                throw err;
            }
        }

        const navMode = action.navigateBy === 'click' ? 'click' : 'none';
        const clickWithin = isNonEmptyString(action.clickWithin) ? action.clickWithin.trim() : null;
        const waitUntil = normalizeWaitUntil(action.waitUntil || 'domcontentloaded');

        // IMPORTANT: keep navigation timeouts separate from action timeout.
        const navTimeout = toNumber(action.timeout, 60000);
        const restoreTimeout = toNumber(action.restoreTimeout, navTimeout); // optional config field
        const shouldGoBack = action.goBack !== false;

        try {
            loopHomeUrl = await page.url();
        } catch {
        }

        if (waitForSelectorSel) {
            try {
                await waitForSel(page, waitForSelectorSel, {visible: waitVisible, timeout: waitTimeout});
            } catch {
            }
        }

        let navigated = false;

        try {
            if (navMode === 'click') {
                const startUrl = safePageUrl(page);

                let fallbackHref = '';

                // An item that navigates is waited for to its load; one whose
                // click starts no navigation is known after a second, rather
                // than after the whole navigation timeout, and falls back below.
                const didNavigate = await waitForPossibleNavigation(page, startUrl, {
                    waitUntil,
                    timeout: navTimeout,
                    trigger: async () => {
                        try {
                            await candidate.h.evaluate(el => el.scrollIntoView({block: 'center', inline: 'center'}));
                        } catch {
                        }

                        try {
                            fallbackHref = await candidate.h.evaluate(el => (el.getAttribute && el.getAttribute('href')) || el.href || '');
                        } catch {
                        }

                        if (clickWithin) {
                            const targetSel = clickWithin.split(':ctx').join(scopeSel);
                            await waitForSel(page, targetSel, {visible: true, timeout});
                            await page.$eval(targetSel, el => el.click()).catch(() => {
                            });
                        } else {
                            await candidate.h.evaluate(el => el.click()).catch(() => {
                            });
                        }
                    }
                });

                await waitForRenderSettle(page, 2000);

                try {
                    await candidate.h.dispose();
                } catch {
                }
                candidate.h = null;

                navigated = !!didNavigate;

                if (navigated) {
                    pushLog(ctx, 'info', 'Navigated into item');
                    try {
                        pushLog(ctx, 'info', `URL loaded: ${await page.url()}`);
                    } catch {
                    }
                } else {
                    const href = String(fallbackHref || '').trim();
                    const isNavHref = href
                        && !href.startsWith('#')
                        && !href.toLowerCase().startsWith('javascript:');

                    if (isNavHref) {
                        pushLog(ctx, 'info', `No navigation detected, falling back to goto(${href})`);
                        try {
                            await page.goto(href, {waitUntil, timeout: navTimeout});
                            navigated = true;
                        } catch (e) {
                            pushLog(ctx, 'warning', `Fallback goto failed: ${String(e && e.message || e)}`);
                        }
                    }
                    pushLog(ctx, 'warning', 'Click did not trigger navigation, continuing in-place');
                }
            }

            if (waitForSelectorSel) {
                try {
                    await waitForSel(page, waitForSelectorSel, {visible: waitVisible, timeout: waitTimeout});
                } catch {
                }
            }

            try {
                await applyActions(page, prepared, null, 0, ctx, loopVars, depth + 1, actionPathPrefix);
            } catch (err) {
                if (err && err._wfSkipIteration) {
                    if (navigated && navMode === 'click' && shouldGoBack) {
                        try {
                            const backQuickTimeout = Math.min(navTimeout, toNumber(action.backTimeout, 8000));
                            const beforeBackUrl = safePageUrl(page);

                            const backWatch = startPossibleNavigationWatch(page, beforeBackUrl, {
                                waitUntil,
                                timeout: backQuickTimeout
                            });

                            await page.goBack({waitUntil, timeout: backQuickTimeout}).catch(() => {});
                            await backWatch.catch(() => {});
                            await waitForRenderSettle(page, 1500);
                        } catch {
                        }

                        // restore if about:blank
                        try {
                            const urlNow = safePageUrl(page);
                            if (urlNow === 'about:blank' && loopHomeUrl) {
                                await page.goto(loopHomeUrl, {waitUntil, timeout: restoreTimeout}).catch(() => {});
                                await waitForRenderSettle(page, 1500);
                            }
                        } catch {
                        }
                    }
                    await clearScopeAttr(page, scopeId);
                    pushLog(ctx, 'info', `Iteration skipped (actions) (${iterationIndex + 1}/${iterationTotal ?? '?'})`);
                    await postStepDelay(ctx, page);
                    return {skipped: true};
                }
                throw err;
            }
        } finally {
        }

        if (navigated && navMode === 'click' && shouldGoBack) {
            try {
                const backQuickTimeout = Math.min(navTimeout, toNumber(action.backTimeout, 8000));
                const beforeBackUrl = safePageUrl(page);

                const backWatch = startPossibleNavigationWatch(page, beforeBackUrl, {
                    waitUntil,
                    timeout: backQuickTimeout
                });

                await page.goBack({waitUntil, timeout: backQuickTimeout}).catch(() => {});
                await backWatch.catch(() => {});
                await waitForRenderSettle(page, 1500);
            } catch {
            }

            // If goBack lands on about:blank, restore the home URL
            try {
                const urlNow = safePageUrl(page);
                if (urlNow === 'about:blank' && loopHomeUrl) {
                    await page.goto(loopHomeUrl, {waitUntil, timeout: restoreTimeout}).catch(() => {});
                    await waitForRenderSettle(page, 1500);
                }
            } catch {
            }
        }

        await clearScopeAttr(page, scopeId);
        await postStepDelay(ctx, page);

        return {skipped: false};
    } catch (err) {
        // Ensure scope is cleared even on failure
        try {
            await clearScopeAttr(page, scopeId);
        } catch {
        }
        throw err;
    } finally {
        try {
            if (candidate && candidate.h) await candidate.h.dispose();
        } catch {
        }
        if (candidate) candidate.h = null;

        // always restore per-iteration scope
        try {
            ctx._iterVars = previousIter;
        } catch {
        }
        ctx._ctxScope = previousCtxScope;
        ctx._orderFrame = previousOrderFrame;

        // restore ordering metadata
        ctx._iterationIndex = _prevIterationIndex;
        ctx._scanCounter = _prevScanCounter;
        ctx._artifactCounter = _prevArtifactCounter;
        ctx._scanStride = _prevScanStride;

        try {
            ctx.popVarScope?.();
        } catch {
        }
    }
}

async function runForEachElementConcurrent({
                                               action,
                                               parentCtx,
                                               mainPage,
                                               sel,
                                               plan,
                                               concurrency,
                                               isolation,
                                               closeWorkerPages,
                                               maxSeconds,
                                               perPageDelayMs,
                                               timeout,
                                               depth,
                                               actionPathPrefix,
                                               itemOrder = null
                                           }) {
    const startMs = Date.now();

    const homeUrl = safePageUrl(mainPage);
    if (!homeUrl) {
        throw new Error('forEachElement: mainPage has no URL (cannot seed workers).');
    }

    const waitUntil = normalizeWaitUntil(action.waitUntil || 'domcontentloaded');
    const navTimeout = toNumber(action.timeout, 60000);

    const waitForSelectorSel = isNonEmptyString(action.waitForSelector) ? action.waitForSelector.trim() : null;
    const waitVisible = action.waitVisible !== false; // default true
    const waitTimeout = toNumber(action.waitTimeout, timeout);

    const iterSetupActions = Array.isArray(action.iterSetupActions)
        ? action.iterSetupActions.filter(s => !isDisabled(s))
        : null;

    // No more workers than items: each one opens a page and loads the list
    // first, so a concurrency of 500 over 20 links opened 500 pages (330 s).
    const workerCount = Math.max(1, Math.min(concurrency, plan.length));
    const workers = [];
    const start = await readStartState(mainPage);
    let stopped = false;

    // A worker page on the loop's start page, holding `place` in the page budget.
    async function openWorker(place) {
        const w = {page: null, ctx: null, browserContext: null, place, released: false};
        workers.push(w);
        try {
            const {workerPage, workerContext} = await createCrawlWorkerTarget(mainPage, parentCtx, {
                isolation,
                inheritViewport: true
            });
            w.page = workerPage;
            w.browserContext = workerContext;
            // The loop ended while the page opened.
            if (w.released) {
                await closeWorker(w);
                return w;
            }
            await seedSessionStorage(workerPage, start, isolation);

            const workerCtx = createChildContext(parentCtx);
            workerCtx.bindAbortToPage?.(workerPage);

            // Ensure worker is on the same page as the main thread before doing anything else
            await runActionAction(workerPage, {
                type: 'navigate',
                url: homeUrl,
                waitUntil,
                timeout: navTimeout
            }, workerCtx, null, depth + 1, actionPathPrefix);
            await addStartCss(workerPage, start);

            // Optional readiness selector (if configured on the action)
            if (waitForSelectorSel) {
                await workerCtx.race(
                    waitForSel(workerPage, waitForSelectorSel, {visible: waitVisible, timeout: waitTimeout}),
                    `forEachElement worker waitForSel ${waitForSelectorSel}`
                ).catch(() => {});
            }

            // Always ensure the target list exists before building/resolving plan items
            await workerCtx.race(
                waitForSel(workerPage, sel, {visible: false, timeout: waitTimeout}),
                `forEachElement worker waitForSel target ${sel}`
            ).catch(() => {});

            w.ctx = workerCtx;
            return w;
        } catch (err) {
            await release(w);
            throw err;
        }
    }

    const total = plan.length;
    let nextJob = 0;

    const continueOnIterationError = action.continueOnIterationError === true;
    const maxIterationErrors = Number.isFinite(action.maxIterationErrors) ? action.maxIterationErrors : Infinity;
    let iterationErrors = 0;

    async function closeWorker(w) {
        if (w.page) {
            try {
                await w.page.close();
            } catch {
            }
        }
        if (w.browserContext) {
            try {
                await w.browserContext.close();
            } catch {
            }
        }
    }

    // A worker with nothing left to take gives its place back and closes its
    // page at once: the others can run on for a long while.
    async function release(w) {
        if (w.released) return;
        w.released = true;
        w.place();
        if (closeWorkerPages || w.ctx === null) await closeWorker(w);
    }

    const live = () => workers.filter((w) => !w.released).length;
    const wantKey = {};
    // How many more workers the loop could use now, so a new run waits while it wants them.
    const updateWant = () => wantPlaces(parentCtx, wantKey,
        stopped ? 0 : Math.min(workerCount - live(), total - nextJob - live()));

    // A first error ends the loop, as it stops every worker.
    let fail;
    const failed = new Promise((_, reject) => {
        fail = reject;
    });
    failed.catch(() => {});
    const loops = [];
    const run = (w) => loops.push(runWorkerLoop(w).catch((err) => fail(err)));

    // Another worker when a place comes free, while there are items for it.
    function grow() {
        try {
            addWorkers();
        } finally {
            updateWant();
        }
    }

    function addWorkers() {
        while (!stopped && live() < workerCount && total - nextJob > live()) {
            const place = takePlace(parentCtx);
            if (!place) return;
            loops.push(openWorker(place).then((w) => {
                if (w.released) return undefined;
                if (stopped) return release(w);
                return runWorkerLoop(w);
            }, (err) => {
                if (err && err._wfCancelled) throw err;
                pushLog(parentCtx, 'warning', `${formatActionPrefix(actionPathPrefix)}forEachElement: could not open another worker: ${String(err && err.message ? err.message : err)}`, {depth});
                return undefined;
            }).catch((err) => fail(err)));
        }
    }

    // `reload`: also when the page is already at the list's address, which navigate leaves as it is.
    async function goHome(w, {reload = false} = {}) {
        if (reload && safePageUrl(w.page) === homeUrl) {
            await w.ctx.race(w.page.reload({waitUntil, timeout: navTimeout}), 'forEachElement worker reload');
        } else {
            await runActionAction(w.page, {
                type: 'navigate',
                url: homeUrl,
                waitUntil,
                timeout: navTimeout
            }, w.ctx, null, depth + 1, actionPathPrefix);
        }
        await addStartCss(w.page, start);

        if (waitForSelectorSel) {
            await w.ctx.race(
                waitForSel(w.page, waitForSelectorSel, {visible: waitVisible, timeout: waitTimeout}),
                `forEachElement worker waitForSel ${waitForSelectorSel}`
            ).catch(() => {});
        }

        await w.ctx.race(
            waitForSel(w.page, sel, {visible: false, timeout: waitTimeout}),
            `forEachElement worker waitForSel target ${sel}`
        ).catch(() => {});
    }

    // Iteration setup actions, run before selecting the element as in sequential mode; false when they skip the item.
    async function runIterSetup(w, myIndex) {
        if (!iterSetupActions || !iterSetupActions.length) return true;
        try {
            await applyActions(w.page, iterSetupActions, null, 0, w.ctx, Object.create(null), depth + 1, actionPathPrefix);
            return true;
        } catch (err) {
            if (err && err._wfSkipIteration) {
                pushLog(parentCtx, 'info', `Iteration skipped (iterSetupActions) (${myIndex + 1}/${total})`, {depth});
                await postStepDelay(parentCtx, w.page);
                return false;
            }
            throw err;
        }
    }

    async function runWorkerLoop(w) {
        while (true) {
            w.ctx.checkCancel?.('forEachElement worker');
            // Over the page budget: a worker gives its place back between items, the last one stays.
            if (budgetOver(parentCtx) && live() > 1) {
                await release(w);
                return;
            }
            grow();
            const myIndex = nextJob++;
            if (myIndex >= total) {
                await release(w);
                return;
            }

            if (maxSeconds != null) {
                const elapsedSec = (Date.now() - startMs) / 1000;
                if (elapsedSec > maxSeconds) {
                    throw new Error("forEachElement: maxSeconds exceeded.");
                }
            }

            const planItem = plan[myIndex];

            // Back on the list page before resolving the next element.
            const current = safePageUrl(w.page);
            if (!current || current !== homeUrl) await goHome(w);

            if (!(await runIterSetup(w, myIndex))) continue;

            const findOptions = {
                reverse: action.reverse === true,
                dedupeBy: (action.dedupeBy === 'text') ? 'text' : 'href',
                onlyVisible: action.onlyVisible === true
            };
            let h = null;
            try {
                h = await _forEachFindHandleForPlanItem(w.page, sel, planItem, findOptions);

                // The page can be at the list's address and still not show it (an
                // error page, a load cut short): one reload before the item fails.
                if (!h) {
                    pushLog(parentCtx, 'info', `${formatActionPrefix(actionPathPrefix)}forEachElement item ${myIndex + 1}/${total}: not found on its worker page, reloading the list page`, {depth});
                    await goHome(w, {reload: true});
                    if (!(await runIterSetup(w, myIndex))) continue;
                    h = await _forEachFindHandleForPlanItem(w.page, sel, planItem, findOptions);
                }

                if (!h) {
                    throw new Error(await _forEachDescribeMiss(w.page, sel, planItem));
                }

                await runForEachElementIterationOnPage({
                    page: w.page,
                    ctx: w.ctx,
                    action,
                    candidateHandle: h,
                    iterationIndex: myIndex,
                    iterationTotal: total,
                    timeout,
                    depth,
                    actionPathPrefix,
                    itemOrder
                });

                if (perPageDelayMs) {
                    await sleep(perPageDelayMs);
                }
            } catch (err) {
                if (err && err._wfCancelled) throw err;
                // A page the cancel closed fails with its own error: it is still the cancel.
                w.ctx.checkCancel?.('forEachElement worker');
                iterationErrors += 1;

                const msg = String(err && err.message ? err.message : err);

                recordIterationFailure(parentCtx, {
                    iteratorType: 'forEachElement',
                    iteratorLabel: action.label || null,
                    iterationIndex: myIndex,
                    iterationOneBased: myIndex + 1,
                    iterationTotal: total,
                    error: msg,
                    url: safePageUrl(w.page) || null
                });

                pushLog(parentCtx, 'error', `forEachElement iteration ${myIndex + 1}/${total} failed${continueOnIterationError ? ", continuing" : ""}: ${msg}`, {depth});

                try {
                    if (h) await h.dispose();
                } catch {
                }

                if (!continueOnIterationError) throw err;
                if (iterationErrors >= maxIterationErrors) {
                    throw new Error(`forEachElement stopped after ${iterationErrors} iteration errors`);
                }
            } finally {
                try {
                    if (h) await h.dispose();
                } catch {
                }
            }
        }
    }

    try {
        await openWorker(takePlaceAlways(parentCtx));
        while (workers.length < workerCount) {
            const place = takePlace(parentCtx);
            if (!place) break;
            await openWorker(place);
        }
        if (workers.length < workerCount) {
            pushLog(parentCtx, 'info', `${formatActionPrefix(actionPathPrefix)}forEachElement: starts with ${workers.length} of ${workerCount} workers, as many as the server's page budget has room for; more join as places come free`, {depth});
        }
        updateWant();
        loopAsksForItself(parentCtx);
        for (const w of [...workers]) run(w);
        const allEnded = (async () => {
            for (let i = 0; i < loops.length; i += 1) await loops[i];
        })();
        await Promise.race([allEnded, failed]);
    } finally {
        stopped = true;
        updateWant();
        for (const w of workers) await release(w);
    }
}

// How long a forEachElement loop that has already run looks for more targets
// before taking it that none are left (see the loop's own check).
const LOOP_END_CHECK_MS = 1000;

const STEPS = {
    'forEachElement': stepForEachElement
};

module.exports = {STEPS, bindEngine, LOOP_END_CHECK_MS, _forEachGetKey, _forEachGetOwnLabel, _forEachDescribeMiss, buildForEachElementPlan, _forEachFindHandleForPlanItem, runForEachElementIterationOnPage, runForEachElementConcurrent};
