'use strict';

/** Engine adapter for axe-core (Deque). */

const axe = require('axe-core');
const { normalizeOccurrenceDetails } = require('../../shared/scan-notes.js');
const { criteriaOfTags, selectRules, finding, canonicalOf, scopeUnmatchedNotice } = require('./adapter-support');

const ENGINE = { id: 'axe', name: 'axe-core', version: axe.version };
const OUTCOMES = [['violations', 'fail'], ['incomplete', 'cantTell'], ['passes', 'pass'], ['inapplicable', 'notApplicable']];

const RULES = axe.getRules().map((r) => ({
    ruleId: r.ruleId,
    title: r.help,
    help: r.help,
    description: r.description,
    helpUrl: r.helpUrl,
    tags: r.tags,
    type: 'automatic',
    wcag: { sc: criteriaOfTags(r.tags), scNormative: criteriaOfTags(r.tags) },
}));
const RULE_BY_ID = new Map(RULES.map((r) => [r.ruleId, r]));

// axe leaves these off unless they are asked for by id.
const isOptIn = (r) => r.tags.includes('experimental') || r.tags.includes('deprecated');

const rulesFor = ({ selection, runOnly }) => selectRules(RULES, { selection, runOnly, optIn: isOptIn });

/**
 * Where an axe target points: each entry but the last is an iframe, and an
 * entry that is a list goes through shadow hosts to the element.
 */
function locate(target) {
    const path = Array.isArray(target) ? target : [];
    const last = path[path.length - 1];
    const inShadow = Array.isArray(last);
    const selector = inShadow ? last[last.length - 1] : last;
    const frames = path.slice(0, -1).map((f) => (Array.isArray(f) ? f.join(' >>> ') : String(f)));
    return {
        target: selector ? [String(selector)] : [],
        ...(inShadow && last.length > 1 ? { shadowHostSelectors: last.slice(0, -1).map(String) } : {}),
        ...(frames.length ? { frameSelectors: frames } : {}),
    };
}

function occurrenceOf(node, outcome, rule, pageUrl) {
    const summary = node.failureSummary || rule.title;
    const checks = [...(node.any || []), ...(node.all || []), ...(node.none || [])];
    const measured = checks.find((c) => c.data && typeof c.data === 'object' && !Array.isArray(c.data));
    const details = outcome === 'pass' ? null : normalizeOccurrenceDetails(measured && measured.data);
    const why = outcome === 'cantTell' ? checks.find((c) => c.message) : null;
    return {
        pageUrl,
        ...locate(node.target),
        html: node.html || '',
        failureSummary: summary,
        summary,
        occurrenceOutcome: outcome,
        ...(why ? { uncertainty: { code: String((why.data && why.data.messageKey) || why.id), needed: why.message } } : {}),
        ...(details ? { details } : {}),
    };
}

async function runOnPage(page, { selection, runOnly, contextSelector, excludeSelectors, frames = false } = {}) {
    const pageUrl = page.url();
    const pageTitle = await page.title().catch(() => null);
    const notices = [];
    const { ruleIds, unknown } = rulesFor({ selection, runOnly });
    if (unknown.length) notices.push({ engineId: ENGINE.id, code: 'unknown-rule-ids', message: `axe-core has no rule named ${unknown.join(', ')}; it was ignored.` });
    if (!ruleIds.length) notices.push({ engineId: ENGINE.id, code: 'no-known-rules', message: 'axe-core ran no rules: none matches what this scan includes.' });

    const matched = !contextSelector || await page.evaluate((s) => !!document.querySelector(s), contextSelector);
    if (!matched) notices.push(scopeUnmatchedNotice(ENGINE, contextSelector));

    let native = { violations: [], incomplete: [], passes: [], inapplicable: [] };
    if (matched && ruleIds.length) {
        const inject = `${axe.source};axe.configure({ allowedOrigins: ['<unsafe_all_origins>'] });`;
        for (const frame of frames ? page.frames() : [page.mainFrame()]) {
            await frame.evaluate(inject).catch((e) => { if (frame === page.mainFrame()) throw e; });
        }
        native = await page.evaluate((include, exclude, values, iframes) => window.axe.run(
            { include: include ? [[include]] : [document], exclude: exclude.map((s) => [s]) },
            { runOnly: { type: 'rule', values }, iframes, resultTypes: ['violations', 'incomplete', 'passes', 'inapplicable'] }
        ), contextSelector || null, excludeSelectors || [], ruleIds, frames);
    }

    const findings = [];
    for (const [bucket, outcome] of OUTCOMES) {
        for (const result of native[bucket]) {
            const rule = RULE_BY_ID.get(result.id);
            findings.push(finding({
                engine: ENGINE,
                ruleId: rule.ruleId,
                outcome,
                title: rule.title,
                description: rule.description,
                helpUrl: rule.helpUrl,
                severity: result.impact,
                tags: rule.tags,
                criteria: rule.wcag.sc,
                bestPractice: rule.tags.includes('best-practice'),
                occurrences: result.nodes.map((n) => occurrenceOf(n, outcome, rule, pageUrl)),
            }));
        }
    }

    return {
        native: { engineId: ENGINE.id, url: pageUrl, ...native },
        canonical: canonicalOf({ pageUrl, pageTitle, contextSelector, excludeSelectors, selection, findings, notices }),
    };
}

module.exports = {
    engineId: ENGINE.id,
    engineName: ENGINE.name,
    engineVersion: ENGINE.version,
    getRulesCatalog: () => ({ version: ENGINE.version, rules: RULES }),
    getRulesForRunOnly: async (_page, runOnly, { selection } = {}) => {
        const ids = new Set(rulesFor({ selection, runOnly }).ruleIds);
        return RULES.filter((r) => ids.has(r.ruleId));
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
