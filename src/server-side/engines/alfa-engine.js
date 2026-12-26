'use strict';

/**
 * Engine adapter for Alfa (Siteimprove). Alfa checks a snapshot of the page
 * in Node, so the page itself is read and never written to.
 */

const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { selectionTags } = require('../conformance-targets');
const { selectRules, finding, canonicalOf, scopeUnmatchedNotice } = require('./adapter-support');

const ENGINE = { id: 'alfa', name: 'Alfa', version: require('@siteimprove/alfa-rules/package.json').version };
const DEFAULT_TIMEOUT_MS = 60000;
const VERSIONS = ['2.0', '2.1', '2.2'];

/** The tag of the WCAG version that brought a criterion in, and its level: wcag21aa. */
function levelTagOf(criterion, Conformance) {
    const version = VERSIONS.find((v) => Conformance.isAAA(v)(criterion));
    if (!version) return null;
    const level = ['A', 'AA', 'AAA'].find((l) => Conformance[`is${l}`](version)(criterion));
    return `wcag${version === '2.0' ? '2' : version.replace('.', '')}${level.toLowerCase()}`;
}

function describeRule(rule, Conformance) {
    const ruleId = rule.uri.split('/').pop();
    const requirements = [...rule.requirements];
    const criteria = requirements.filter((r) => r.type === 'criterion')
        .map((c) => ({ sc: c.chapter, title: c.title, levelTag: levelTagOf(c, Conformance) }));
    // A rule with neither is a part of another rule, which reports for it.
    const advice = criteria.length ? [] : requirements.filter((r) => r.type === 'best practice' || r.type === 'ARIA');
    const practice = advice.find((r) => r.type === 'best practice');
    const slug = practice ? practice.uri.replace(/-/g, ' ') : '';
    const title = criteria.length ? criteria.map((c) => c.title).join(', ') : slug.charAt(0).toUpperCase() + slug.slice(1);
    const sc = criteria.map((c) => c.sc);
    return {
        ruleId,
        title: title || ruleId,
        help: title || ruleId,
        description: null,
        helpUrl: rule.uri,
        tags: [...new Set([
            ...criteria.flatMap((c) => [c.levelTag, `wcag${c.sc.replace(/\./g, '')}`]).filter(Boolean),
            ...(advice.length ? ['best-practice'] : []),
        ])],
        type: 'automatic',
        wcag: { sc, scNormative: sc.slice() },
        criteria,
    };
}

// Loaded on first use: the lab reads every adapter when it starts.
let rulesCache = null;
function allRules() {
    if (!rulesCache) {
        const { default: rules } = require('@siteimprove/alfa-rules');
        const { Conformance } = require('@siteimprove/alfa-wcag');
        rulesCache = [...rules].map((r) => describeRule(r, Conformance));
    }
    return rulesCache;
}

const isPart = (r) => r.tags.length === 0;
const rulesFor = ({ selection, runOnly }) => selectRules(allRules(), { selection, runOnly, optIn: isPart });

/** A rule's criteria within the scan's target; all of them for a rule named from outside it. */
function criteriaWithin(rule, selection) {
    const tags = new Set(selectionTags(selection));
    const within = rule.criteria.filter((c) => tags.has(c.levelTag));
    return (within.length ? within : rule.criteria).map((c) => c.sc);
}

/**
 * In the page: Alfa's snapshot, and the page's elements in the snapshot's
 * order. Both come from one task, so the page can't change between them.
 */
function snapshotSource(frames) {
    const { Native: Dom } = require('@siteimprove/alfa-dom/native');
    const { Native: Device } = require('@siteimprove/alfa-device/native');
    return `(async () => {
        const root = await (${Dom.fromNode})(document);
        const device = (${Device.fromWindow})(window);
        const elements = [];
        let unreadFrames = 0;
        const visit = (node, json) => {
            if (node.nodeType === 1) elements.push(node);
            json.children?.forEach((child, i) => visit(node.childNodes[i], child));
            if (node.nodeType !== 1) return;
            if (json.shadow) visit(node.shadowRoot, json.shadow);
            if (!${frames}) json.content = null;
            if (json.content) visit(node.contentDocument, json.content);
            else if (node.localName === 'iframe' || node.localName === 'frame') unreadFrames++;
        };
        visit(document, root);
        return { root, device, elements, unreadFrames, url: location.href };
    })()`;
}

/** In the page: where each element is, its HTML, and whether the scan's scope has it. */
function locate({ elements }, places, include, exclude) {
    const up = (n) => n.parentElement || n.getRootNode().host || (n.ownerDocument.defaultView && n.ownerDocument.defaultView.frameElement);
    const selectorOf = (el) => {
        const root = el.getRootNode();
        const parts = [];
        for (let n = el; n; n = n.parentElement) {
            const byId = n.id ? `#${CSS.escape(n.id)}` : null;
            if (byId && root.querySelectorAll(byId).length === 1) { parts.unshift(byId); break; }
            const same = n.parentNode ? [...n.parentNode.children].filter((s) => s.localName === n.localName) : [];
            parts.unshift(CSS.escape(n.localName) + (same.length > 1 ? `:nth-of-type(${same.indexOf(n) + 1})` : ''));
        }
        return parts.join(' > ');
    };
    return places.map((place) => {
        const el = elements[place];
        let included = !include;
        for (let n = el; n; n = up(n)) {
            if (exclude.some((s) => n.matches(s))) return null;
            if (include && n.matches(include)) included = true;
        }
        if (!included) return null;
        const shadowHostSelectors = [];
        const frameSelectors = [];
        for (let n = el; n;) {
            const host = n.getRootNode().host;
            const frame = host ? null : n.ownerDocument.defaultView && n.ownerDocument.defaultView.frameElement;
            if (host && !frameSelectors.length) shadowHostSelectors.unshift(selectorOf(host));
            if (frame) frameSelectors.unshift(selectorOf(frame));
            n = host || frame;
        }
        const whole = el === el.ownerDocument.documentElement || el === el.ownerDocument.body;
        return {
            target: [selectorOf(el)],
            html: (whole ? el.cloneNode(false) : el).outerHTML.slice(0, 300),
            ...(shadowHostSelectors.length ? { shadowHostSelectors } : {}),
            ...(frameSelectors.length ? { frameSelectors } : {}),
        };
    });
}

function audit(workerData, timeoutMs) {
    return new Promise((resolve, reject) => {
        const worker = new Worker(path.join(__dirname, 'alfa-worker.js'), { workerData });
        const timer = setTimeout(() => {
            reject(new Error(`Alfa did not finish in the scan's ${Math.round(timeoutMs / 1000)} seconds.`));
            worker.terminate();
        }, timeoutMs);
        worker.once('message', resolve);
        worker.once('error', reject);
        worker.once('exit', (code) => {
            clearTimeout(timer);
            reject(new Error(`Alfa stopped without a result (exit code ${code}).`));
        });
    });
}

/** One finding per rule and outcome, each element once per message. */
function findingsOf(outcomes, located, { selection, pageUrl }) {
    const byId = new Map(allRules().map((r) => [r.ruleId, r]));
    const groups = new Map();
    const reported = new Set();
    for (const { ruleId, outcome, element, message } of outcomes) {
        const place = element === null ? null : located.get(element);
        if (outcome !== 'notApplicable' && !place) continue;
        const key = `${ruleId}|${outcome}`;
        if (!groups.has(key)) groups.set(key, { ruleId, outcome, occurrences: [] });
        const once = `${key}|${element}|${message}`;
        if (outcome === 'notApplicable' || reported.has(once)) continue;
        reported.add(once);
        const summary = message || byId.get(ruleId).title;
        groups.get(key).occurrences.push({
            pageUrl,
            ...place,
            failureSummary: summary,
            summary,
            occurrenceOutcome: outcome,
            ...(outcome === 'cantTell' ? { uncertainty: { code: ruleId, needed: summary } } : {}),
        });
    }
    // A rule whose every target is outside the scope had nothing to check in it.
    const seen = new Set([...groups.values()].map((g) => g.ruleId));
    for (const { ruleId } of outcomes) {
        if (!seen.has(ruleId)) groups.set(`${ruleId}|notApplicable`, { ruleId, outcome: 'notApplicable', occurrences: [] });
    }
    return [...groups.values()].map(({ ruleId, outcome, occurrences }) => {
        const rule = byId.get(ruleId);
        return finding({
            engine: ENGINE,
            ruleId,
            outcome,
            title: rule.title,
            helpUrl: rule.helpUrl,
            tags: rule.tags,
            criteria: criteriaWithin(rule, selection),
            bestPractice: rule.tags.includes('best-practice'),
            occurrences,
        });
    });
}

async function runOnPage(page, { selection, runOnly, contextSelector, excludeSelectors, frames = false, timeoutMs } = {}) {
    const deadline = Date.now() + (timeoutMs || DEFAULT_TIMEOUT_MS);
    const pageUrl = page.url();
    const pageTitle = await page.title().catch(() => null);
    const notices = [];
    const { ruleIds, unknown } = rulesFor({ selection, runOnly });
    if (unknown.length) notices.push({ engineId: ENGINE.id, code: 'unknown-rule-ids', message: `Alfa has no rule named ${unknown.join(', ')}; it was ignored.` });
    if (!ruleIds.length) notices.push({ engineId: ENGINE.id, code: 'no-known-rules', message: 'Alfa ran no rules: none matches what this scan includes.' });

    const matched = !contextSelector || await page.evaluate((s) => !!document.querySelector(s), contextSelector);
    if (!matched) notices.push(scopeUnmatchedNotice(ENGINE, contextSelector));

    let outcomes = [];
    let findings = [];
    if (matched && ruleIds.length) {
        const handle = await page.evaluateHandle(snapshotSource(frames === true));
        try {
            const { root, device, elementCount, unreadFrames, url } = await handle.evaluate((s) => ({
                root: s.root, device: s.device, elementCount: s.elements.length, unreadFrames: s.unreadFrames, url: s.url,
            }));
            if (frames && unreadFrames) {
                notices.push({ engineId: ENGINE.id, code: 'frames-unread', message: `Alfa could not read ${unreadFrames} of the page's iframes, from another site; they were not scanned.` });
            }
            outcomes = await audit({
                page: {
                    request: { method: 'GET', url, headers: [], body: '' },
                    response: { url, status: 200, headers: [], body: '' },
                    document: root,
                    device,
                },
                ruleIds,
                elementCount,
            }, Math.max(1, deadline - Date.now()));
            const places = [...new Set(outcomes.map((o) => o.element).filter((e) => e !== null))];
            const where = await handle.evaluate(locate, places, contextSelector || null, excludeSelectors || []);
            findings = findingsOf(outcomes, new Map(places.map((p, i) => [p, where[i]])), { selection, pageUrl });
        } finally {
            await handle.dispose().catch(() => {});
        }
    }

    return {
        native: { engineId: ENGINE.id, url: pageUrl, outcomes },
        canonical: canonicalOf({ pageUrl, pageTitle, contextSelector, excludeSelectors, selection, findings, notices }),
    };
}

module.exports = {
    engineId: ENGINE.id,
    engineName: ENGINE.name,
    engineVersion: ENGINE.version,
    getRulesCatalog: () => ({ version: ENGINE.version, rules: allRules() }),
    getRulesForRunOnly: async (_page, runOnly, { selection } = {}) => {
        const ids = new Set(rulesFor({ selection, runOnly }).ruleIds);
        return allRules().filter((r) => ids.has(r.ruleId));
    },
    runOnPage,
    capabilities: {
        selectsBy: 'version',
        actions: {
            a11yScan: {
                label: true, context: true, exclude: true, includeBestPractice: true, wcagLevel: true, timeout: true,
                heavyNodeThreshold: true, waitForSelector: true, waitVisible: true, includeRuleIds: true,
                excludeRuleIds: true, includeTags: true, excludeTags: true, includeMode: true, tags: true,
            },
        },
    },
};
