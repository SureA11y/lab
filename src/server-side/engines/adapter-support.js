'use strict';

/**
 * What the adapters of engines other than surea11y share: which of an
 * engine's rules a scan runs, and the canonical model around its findings.
 */

const { CANON_VERSION } = require('../a11y-canonical');
const { splitOutcomeCounts, selectionTags, tagsBesideSelection } = require('../conformance-targets');

const listOf = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
    .map((x) => String(x).trim()).filter(Boolean);

/** wcag143 -> 1.4.3, wcag1412 -> 1.4.12; null for a tag that names no criterion. */
function criterionOfTag(tag) {
    const m = /^wcag(\d)(\d)(\d{1,2})$/i.exec(String(tag));
    return m ? `${m[1]}.${m[2]}.${m[3]}` : null;
}

function criteriaOfTags(tags) {
    return [...new Set(listOf(tags).map(criterionOfTag).filter(Boolean))];
}

/**
 * The rules a scan runs, from `rules` ([{ ruleId, tags }]): those the
 * selection's tags name, or, when the step includes rules or tags of its own,
 * those instead, less the ones it excludes. A rule `optIn` keeps off runs only
 * when the step names it.
 * -> { ruleIds, unknown }, `unknown` the ids the step names that no rule has.
 */
function selectRules(rules, { selection, runOnly, optIn = () => false } = {}) {
    const byId = new Map(rules.map((r) => [r.ruleId, r]));
    const ro = runOnly && typeof runOnly === 'object' ? runOnly : {};
    const tagsOf = (r) => new Set(r.tags.map((t) => t.toLowerCase()));
    const lower = (v) => listOf(v).map((t) => t.toLowerCase());

    const includeIds = listOf(ro.includeRuleIds);
    const excludeIds = listOf(ro.excludeRuleIds);
    const includeTags = [...lower(ro.includeTags), ...tagsBesideSelection(ro).map((t) => t.toLowerCase())];
    const excludeTags = lower(ro.excludeTags);
    const every = ro.includeMode === 'and';

    const inTarget = selection ? new Set(selectionTags(selection)) : null;
    const targeted = (r) => !inTarget || r.tags.some((t) => inTarget.has(t.toLowerCase()));
    const tagged = (r) => {
        const own = tagsOf(r);
        return every ? includeTags.every((t) => own.has(t)) : includeTags.some((t) => own.has(t));
    };

    let picked;
    if (includeIds.length || includeTags.length) {
        const byTag = includeTags.length ? rules.filter((r) => !optIn(r) && tagged(r) && targeted(r)).map((r) => r.ruleId) : [];
        if (includeIds.length && includeTags.length && every) picked = includeIds.filter((id) => byTag.includes(id));
        else picked = [...new Set([...includeIds, ...byTag])];
    } else {
        picked = rules.filter((r) => !optIn(r) && targeted(r)).map((r) => r.ruleId);
    }

    const excluded = new Set(excludeIds);
    return {
        ruleIds: picked.filter((id) => byId.has(id) && !excluded.has(id)
            && !(excludeTags.length && [...tagsOf(byId.get(id))].some((t) => excludeTags.includes(t)))),
        unknown: [...includeIds, ...excludeIds].filter((id) => !byId.has(id)),
    };
}

/** A finding in the canonical model. */
function finding({ engine, ruleId, outcome, title, description, helpUrl, severity, tags, criteria, bestPractice, occurrences }) {
    return {
        id: ruleId,
        uid: `${engine.id}:${outcome}:${ruleId}`,
        ruleId,
        provenance: { engineId: engine.id, engineName: engine.name, engineVersion: engine.version },
        title: title || ruleId,
        description: description || null,
        helpUrl: helpUrl || null,
        outcome,
        severity: severity || 'unknown',
        type: 'automatic',
        tags,
        wcag: { sc: criteria, scNormative: criteria.slice() },
        standards: { normativeMappings: [], informativeReferences: [] },
        ...(bestPractice ? { bestPractice: true } : {}),
        occurrences,
    };
}

/** The canonical model around a scan's findings. */
function canonicalOf({ pageUrl, pageTitle, contextSelector, excludeSelectors, selection, findings, notices }) {
    const counts = splitOutcomeCounts(findings);
    return {
        version: CANON_VERSION,
        page: { url: pageUrl || null, title: pageTitle || null, viewport: null, timestamp: new Date().toISOString() },
        scope: { include: [contextSelector || 'html'], exclude: listOf(excludeSelectors) },
        runOptions: {
            standardTags: selectionTags(selection),
            includeBestPractice: !!(selection && selection.bestPractices),
            resultTypes: [],
            engineOptions: {},
        },
        summary: counts,
        findings,
        notices,
        rules: [],
        raw: null,
        diagnostics: { durationMs: 0, estimatedNodes: 0, warnings: [], errors: [] },
    };
}

function scopeUnmatchedNotice(engine, contextSelector) {
    return {
        engineId: engine.id,
        code: 'context-unmatched',
        params: { scope: JSON.stringify(contextSelector) },
        message: `${engine.name} scanned nothing: the scan scope ${JSON.stringify(contextSelector)} matched no element on the page.`,
    };
}

module.exports = { listOf, criteriaOfTags, selectRules, finding, canonicalOf, scopeUnmatchedNotice };
