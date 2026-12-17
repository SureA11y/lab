'use strict';

/**
 * plan.js (shared)
 *
 * The plan the chat's agent writes (docs/design/report-chat-design.md): what
 * to fix, grouped into items by the reader's priorities. The agent gives the
 * decisions; what fails, where and how badly comes from the report's digest
 * (report-digest.js, comparison-digest.js). A plan document holds all it
 * shows, so it can be saved, opened again, and read against a later report.
 *
 * Browser: available as globalThis.A11Y_PLAN.
 * Node:    module.exports.
 */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./plain-language.js'), require('./report-format.js'));
    else root.A11Y_PLAN = factory(root.A11Y_PLAIN_LANGUAGE, root.A11Y_REPORT_FORMAT);
}(typeof globalThis !== 'undefined' ? globalThis : this, function (plain, reportFormat) {

    const PHASES = { now: 'Now', next: 'Next', later: 'Later' };
    const TEXTS = ['title', 'why', 'fix', 'doneWhen'];
    const SEVERITIES = ['critical', 'serious', 'moderate', 'minor'];
    const list = (v) => (Array.isArray(v) ? v : []);
    const text = (v) => (typeof v === 'string' ? v.trim() : '');
    const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
    const worst = (findings) => SEVERITIES.find((s) => findings.some((f) => f.severity === s)) || 'unknown';

    const fails = (digest) => (f) => (digest.kind === 'comparison' && digest.context !== 'variants' ? f.states.at(-1) === 'fail' : f.outcome === 'fail');

    /**
     * Which failures each part of the agent's plan covers: the ones it names,
     * and the rest of each rule it names. -> { items: [[finding]], leftOut:
     * [[finding]], notPlaced: [finding], problems: [string] }
     */
    function placeFindings(plan, digest) {
        const problems = [];
        const open = new Map(digest.findings.filter(fails(digest)).map((f) => [f.id, f]));
        const all = new Map(open);
        const parts = [...list(plan.items).map((part, i) => ({ part, name: `item ${i + 1}` })), ...list(plan.leftOut).map((part, i) => ({ part, name: `leftOut ${i + 1}` }))];
        const placed = parts.map(({ part, name }) => list(part.findings).flatMap((id) => {
            if (!all.has(id)) { problems.push(`${name}: there is no failure ${id}`); return []; }
            if (!open.has(id)) { problems.push(`${name}: ${id} is already in another item`); return []; }
            open.delete(id);
            return [all.get(id)];
        }));
        const taken = new Map();
        parts.forEach(({ part, name }, i) => {
            for (const rule of list(part.rules)) {
                if (taken.has(rule)) { problems.push(`${name}: the rule ${rule} is already in ${taken.get(rule)}: say there which findings it takes`); continue; }
                taken.set(rule, name);
                const rest = [...open.values()].filter((f) => f.rule === rule);
                if (!rest.length && ![...all.values()].some((f) => f.rule === rule)) problems.push(`${name}: no failure has the rule ${rule}`);
                for (const f of rest) { open.delete(f.id); placed[i].push(f); }
            }
            if (!placed[i].length) problems.push(`${name} covers no failure`);
        });
        list(plan.items).forEach((item, i) => {
            for (const key of TEXTS) if (!text(item[key])) problems.push(`item ${i + 1} has no "${key}"`);
            if (!PHASES[item.phase]) problems.push(`item ${i + 1}: "phase" is one of ${Object.keys(PHASES).join(', ')}`);
        });
        if (!list(plan.items).length) problems.push('It has no items');
        const n = list(plan.items).length;
        return { items: placed.slice(0, n), leftOut: placed.slice(n), notPlaced: [...open.values()], problems };
    }

    /** The plan with everything its documents show. */
    function buildPlan(plan, digest) {
        const placed = placeFindings(plan, digest);
        const textOf = (at) => (Number.isInteger(at) ? digest.texts[at] || '' : '');
        const pageOf = (f) => f.page || list(digest.scans).find((s) => s.id === f.scan)?.url || '';
        const full = (f) => {
            const rule = list(digest.rules).find((r) => r.id === f.rule) || {};
            const number = /\b\d+\.\d+\.\d+\b/.exec(f.rule)?.[0];
            return {
                id: f.id, rule: f.rule, scan: f.scan, title: rule.title || f.rule, severity: f.severity, standards: list(rule.standards),
                page: pageOf(f), element: f.target || '', html: textOf(f.html), what: textOf(f.what),
                ...(plain.isKnown(f.rule, number) ? { affects: plain.plainFor(f.rule, number).impact } : {}),
            };
        };
        return {
            type: 'a11y-plan', version: 1, title: text(plan.title) || 'What to fix', summary: text(plan.summary),
            report: { title: digest.title || '', url: digest.url || '', date: digest.date || '' },
            items: list(plan.items).map((item, i) => ({
                id: text(item.id) || `item-${i + 1}`,
                ...Object.fromEntries(TEXTS.map((key) => [key, text(item[key])])),
                phase: PHASES[item.phase] ? item.phase : 'later', findings: placed.items[i].map(full),
            })),
            leftOut: list(plan.leftOut).map((part, i) => ({ why: text(part.why), findings: placed.leftOut[i].map(full) })),
            notPlaced: placed.notPlaced.map(full),
        };
    }

    /**
     * A new version of a plan with what the reader wrote kept: `edited` names
     * the fields of an item they changed, and the new text for one of those
     * goes to `suggested`.
     */
    function keepEdits(next, before) {
        const removed = new Set(list(before?.removed));
        const items = next.items.filter((item) => !removed.has(item.id)).map((item) => {
            const old = list(before?.items).find((i) => i.id === item.id);
            if (!list(old?.edited).length) return item;
            const suggested = {};
            const out = { ...item, edited: old.edited };
            for (const key of old.edited) {
                if (item[key] !== old[key]) suggested[key] = item[key];
                out[key] = old[key];
            }
            return Object.keys(suggested).length ? { ...out, suggested } : out;
        });
        const taken = next.items.filter((item) => removed.has(item.id)).flatMap((item) => item.findings);
        return { ...next, items, ...(removed.size ? { removed: [...removed] } : {}), notPlaced: [...next.notPlaced, ...taken] };
    }

    /** A plan for the agent to go on from: its decisions, and which texts are the reader's. */
    function planForAgent(doc) {
        return {
            title: doc.title, summary: doc.summary,
            items: doc.items.map(({ id, title, phase, why, fix, doneWhen, findings, edited }) => ({ id, title, phase, why, fix, doneWhen, ...(list(edited).length ? { writtenByReader: edited } : {}), findings: findings.map((f) => f.id) })),
            leftOut: doc.leftOut.map(({ why, findings }) => ({ why, findings: findings.map((f) => f.id) })),
            ...(list(doc.removed).length ? { takenOutByReader: doc.removed } : {}),
        };
    }

    /** Throws when a file is not a saved plan. */
    function checkPlan(doc) {
        const withFindings = (part) => part && typeof part === 'object' && Array.isArray(part.findings) && part.findings.every((f) => typeof f?.id === 'string');
        if (doc?.type !== 'a11y-plan' || doc.version !== 1 || !list(doc.items).length || !doc.items.every((item) => withFindings(item) && PHASES[item.phase]) || !list(doc.leftOut).every(withFindings)) {
            throw new Error('This file is not a saved plan');
        }
        return { ...doc, title: text(doc.title) || 'What to fix', summary: text(doc.summary), leftOut: list(doc.leftOut), notPlaced: list(doc.notPlaced), report: doc.report || {} };
    }

    /**
     * What became of an item's failures in the report or comparison in view:
     * { fixed, failing, review, unscanned }. A failure that is not found is
     * fixed only when its page was scanned.
     */
    function stateOf(findings, digest) {
        const counts = { fixed: 0, failing: 0, review: 0, unscanned: 0 };
        const known = new Map(digest.findings.map((f) => [f.id, f]));
        const compared = digest.kind === 'comparison';
        const pages = new Set(list(digest.scans).filter((s) => !s.skipped).map((s) => reportFormat.pagePath(s.url)));
        for (const { id, page } of findings) {
            const now = known.get(id);
            const state = now ? (compared ? now.states.at(-1) : now.outcome) : !compared && pages.has(reportFormat.pagePath(page)) ? 'clear' : 'unscanned';
            counts[{ fail: 'failing', review: 'review', cantTell: 'review', clear: 'fixed' }[state] || 'unscanned'] += 1;
        }
        return counts;
    }

    function stateText({ fixed, failing, review, unscanned }) {
        if (!failing && !review && !unscanned) return 'Done: all its failures are fixed';
        return [fixed && `${fixed} fixed`, failing && `${failing} still failing`, review && `${review} to review`, unscanned && `${unscanned} on pages not scanned`].filter(Boolean).join(', ');
    }

    const pagesOf = (findings) => [...new Set(findings.map((f) => f.page).filter(Boolean))];
    const clears = ({ findings }) => `Clears ${plural(findings.length, 'failure')} on ${plural(pagesOf(findings).length, 'page')}. Worst severity: ${worst(findings)}.`;
    const standardsOf = ({ findings }) => [...new Set(findings.flatMap((f) => f.standards))];
    const affectsOf = ({ findings }) => [...new Set(findings.map((f) => f.affects).filter(Boolean))];

    /**
     * A document of the plan as parts, for the app, Markdown and HTML to draw
     * alike: { heading, level }, { paragraph }, { label, value }, { list },
     * { code }. `kind` is 'roadmap' or 'issues'; `states` an item's state by
     * its id.
     */
    function planParts(doc, kind, states = {}) {
        const out = [{ heading: doc.title, level: 1 }];
        const { title, url, date } = doc.report;
        out.push({ paragraph: `From the report ${[title, url, date.slice(0, 10)].filter(Boolean).join(', ')}.` });
        if (doc.summary) out.push({ paragraph: doc.summary });
        for (const [phase, name] of Object.entries(PHASES)) {
            const items = doc.items.filter((item) => item.phase === phase);
            if (!items.length) continue;
            out.push({ heading: name, level: 2 });
            for (const item of items) {
                out.push({ heading: item.title, level: 3, item: item.id });
                if (states[item.id]) out.push({ label: 'State', value: states[item.id] });
                if (kind === 'roadmap') { out.push({ paragraph: item.why }, { paragraph: clears(item) }); continue; }
                out.push({ label: 'Why', value: item.why });
                if (affectsOf(item).length) out.push({ label: 'Who it affects', value: affectsOf(item).join(' ') });
                out.push({ label: 'Fix', value: item.fix }, { label: 'Done when', value: item.doneWhen }, { label: 'Severity', value: worst(item.findings) });
                if (standardsOf(item).length) out.push({ label: 'Criteria', value: standardsOf(item).join(', ') });
                out.push({ label: 'Where', value: plural(item.findings.length, 'failure') }, { list: item.findings.map((f) => `${f.element || 'The page'}, on ${f.page}${f.what ? `: ${f.what}` : ''}`) });
                const html = item.findings.find((f) => f.html)?.html;
                if (html) out.push({ code: html });
            }
        }
        const others = [...doc.leftOut.map(({ why, findings }) => [why, findings]), ...(doc.notPlaced.length ? [['Not placed in the plan', doc.notPlaced]] : [])];
        if (others.length) out.push({ heading: 'Not in the plan', level: 2 }, { list: others.map(([why, findings]) => `${plural(findings.length, 'failure')}: ${why}`) });
        return out;
    }

    // What has a meaning in Markdown, in text from a page or a person.
    const md = (s) => String(s).replace(/([\\`*_[\]<>|])/g, '\\$1').replace(/\s*\n\s*/g, ' ').replace(/^([#+-]|\d+[.)])(?=\s)/, '\\$1');
    const fenced = (code) => { const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1))); return `${fence}html\n${code}\n${fence}`; };

    function planMarkdown(doc, kind, states) {
        return `${planParts(doc, kind, states).map((part) => {
            if (part.heading) return `${'#'.repeat(part.level)} ${md(part.heading)}`;
            if (part.label) return `**${part.label}:** ${md(part.value)}`;
            if (part.list) return part.list.map((line) => `- ${md(line)}`).join('\n');
            return part.code ? fenced(part.code) : md(part.paragraph);
        }).join('\n\n')}\n`;
    }

    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

    /** A page of its own. `lang` is the plan's language, when known. */
    function planHtml(doc, kind, states, lang = 'en') {
        const body = planParts(doc, kind, states).map((part) => {
            if (part.heading) return `<h${part.level}>${esc(part.heading)}</h${part.level}>`;
            if (part.label) return `<p><strong>${part.label}:</strong> ${esc(part.value)}</p>`;
            if (part.list) return `<ul>${part.list.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>`;
            return part.code ? `<pre tabindex="0"><code>${esc(part.code)}</code></pre>` : `<p>${esc(part.paragraph)}</p>`;
        }).join('\n');
        return `<!doctype html>\n<html lang="${esc(lang)}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width">\n<title>${esc(doc.title)}</title>\n`
            + '<style>:root{color-scheme:light dark}body{max-width:48rem;margin:2rem auto;padding:0 1rem;font:1rem/1.5 system-ui,sans-serif;overflow-wrap:anywhere}h2{margin-top:2.5rem;border-bottom:1px solid}h3{margin-top:2rem}pre{padding:.75rem;border:1px solid;overflow-x:auto;white-space:pre-wrap}</style>\n'
            + `</head>\n<body>\n<main>\n${body}\n</main>\n</body>\n</html>\n`;
    }

    /** One issue an item, for a script that files them in a tracker. */
    function planIssues(doc) {
        return doc.items.map((item) => ({
            title: item.title, phase: item.phase, severity: worst(item.findings), why: item.why, fix: item.fix, doneWhen: item.doneWhen,
            standards: standardsOf(item), pages: pagesOf(item.findings), ids: item.findings.map((f) => f.id),
            elements: item.findings.map(({ id, rule, page, element, html, what }) => ({ id, rule, page, element, html, what })),
        }));
    }

    return { PHASES, TEXTS, placeFindings, buildPlan, keepEdits, planForAgent, checkPlan, stateOf, stateText, planParts, planMarkdown, planHtml, planIssues, clears, worst };
}));
