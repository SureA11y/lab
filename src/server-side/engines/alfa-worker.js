'use strict';

/**
 * Runs Alfa's audit on a page snapshot, in a thread of its own: an audit
 * keeps its thread busy to the end, so only here can it be stopped.
 * workerData: { page, ruleIds, elementCount }. Posts one entry per outcome:
 * { ruleId, outcome, element, message }, `element` its place in the snapshot.
 */

const { parentPort, workerData } = require('node:worker_threads');
const { Audit, Outcome } = require('@siteimprove/alfa-act');
const { Attribute, Element, Node } = require('@siteimprove/alfa-dom');
const { Page } = require('@siteimprove/alfa-web');
const { default: allRules } = require('@siteimprove/alfa-rules');

/** Each element's place, in the order alfa-engine.js lists the page's own. */
function placesOf(document) {
    const places = new Map();
    const visit = (node) => {
        if (Element.isElement(node)) places.set(node, places.size);
        for (const child of node.children()) visit(child);
        if (Element.isElement(node)) {
            for (const shadow of node.shadow) visit(shadow);
            for (const content of node.content) visit(content);
        }
    };
    visit(document);
    return places;
}

/** The element a target is, or is in; for a document, its root element. */
function elementOf(target) {
    if (Attribute.isAttribute(target)) return target.owner.getOr(null);
    let node = target;
    while (node && !Element.isElement(node)) {
        const root = node.type === 'document' ? [...node.children()].find((c) => Element.isElement(c)) : null;
        node = root || node.parent().getOr(null);
    }
    return node;
}

function outcomeOf(x) {
    if (Outcome.isFailed(x)) return 'fail';
    if (Outcome.isPassed(x)) return 'pass';
    return Outcome.isCantTell(x) ? 'cantTell' : 'notApplicable';
}

function messageOf(x, outcome) {
    if (outcome === 'cantTell') return x.diagnostic.message;
    if (outcome !== 'fail') return null;
    return [...x.expectations].map(([, r]) => r).filter((r) => r.isErr()).map((r) => r.getErr().message).join(' ');
}

async function main() {
    const page = Page.from(workerData.page).getUnsafe();
    const places = placesOf(page.document);
    if (places.size !== workerData.elementCount) throw new Error('Alfa read the page snapshot differently from the page.');

    const wanted = new Set(workerData.ruleIds);
    const rules = [...allRules].filter((r) => wanted.has(r.uri.split('/').pop()));
    const out = [];
    for (const x of await Audit.of(page, rules).evaluate()) {
        const outcome = outcomeOf(x);
        const entry = { ruleId: x.rule.uri.split('/').pop(), outcome, message: messageOf(x, outcome) };
        if (outcome === 'notApplicable') {
            out.push({ ...entry, element: null });
            continue;
        }
        const targets = Node.isNode(x.target) ? [x.target] : [...x.target];
        for (const target of targets) out.push({ ...entry, element: places.get(elementOf(target)) ?? null });
    }
    parentPort.postMessage(out);
}

main();
