'use strict';

/**
 * What the chat's agent knows of a report: its outline, given with every
 * message, and the tools that read the rest from the page's digest
 * (shared/report-digest.js). They only read.
 */

const { isKnown, plainFor } = require('../../shared/plain-language');
const { proceduresForRequirements } = require('../procedures');

const MAX_SCANS = 60;
const MAX_RULES = 60;
const PAGE = 40;
const MAX_READ = 12;
const MAX_PROCEDURE_CHARS = 8_000;

const SPREAD = {
    component: 'in most scans, few elements each: likely a shared component',
    template: 'in most scans, many elements each: likely a template',
    page: 'in few scans, many elements each: likely a page or state of its own',
    oneOff: 'in few scans, few elements each: one-off',
};
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MAX_WHOLE_CHARS = 12_000;
const MAX_LINES_CHARS = 8_000;

const oneLine = (s, max = 200) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max)}…` : t; };
const more = (total, shown, what) => (total > shown ? [`(${total - shown} more ${what} not listed here)`] : []);

/** Throws when the page sent something that is not a digest. */
function checkDigest(digest) {
    const ok = digest && digest.version === 1 && digest.totals
        && ['scans', 'rules', 'findings', 'texts'].every((key) => Array.isArray(digest[key]));
    if (!ok) throw new Error('This is not a report the chat can read');
    return digest;
}

function outlineOf(digest) {
    const { totals, scans, rules } = digest;
    const scanLine = (s) => `- ${s.id}: ${oneLine(s.label) || 'no name'}, ${s.url}: ${s.skipped ? 'skipped' : `${count(s.failures, 'failure')}, ${s.cantTell} can't tell`}`;
    const ruleLine = (r) => `- ${r.id} (${r.severity}): ${oneLine(r.title)}. ${r.count} in ${count(r.scans, 'scan')}${r.spread ? `, ${SPREAD[r.spread] || r.spread}` : ''}. ${r.standards.join(', ')}`;
    const rulesOf = (outcome, title) => {
        const rows = rules.filter((r) => r.outcome === outcome);
        return rows.length ? ['', `${title}:`, ...rows.slice(0, MAX_RULES).map(ruleLine), ...more(rows.length, MAX_RULES, 'rules')] : [];
    };
    // The scans with most to fix first, when not all fit.
    const listed = scans.length > MAX_SCANS ? [...scans].sort((a, b) => b.failures - a.failures) : scans;
    const profiles = [...new Set(scans.flatMap((s) => s.profiles || []))];
    return [
        `Report: ${oneLine(digest.title) || 'no name'}`,
        `Address: ${digest.url}`,
        `Date: ${digest.date}`,
        `Checked against: ${profiles.join(', ') || 'not recorded'}`,
        `In view: ${count(totals.scans, 'scan')}, ${count(totals.failures, 'failure')}, ${count(totals.cantTell, "can't-tell result")}`,
        ...(digest.pattern ? [`How the failures are spread: ${digest.pattern}`] : []),
        '', 'Scans:', ...listed.slice(0, MAX_SCANS).map(scanLine), ...more(scans.length, MAX_SCANS, 'scans'),
        ...rulesOf('fail', 'Failures, by rule'),
        ...rulesOf('cantTell', "Can't tell, by rule: a person has to decide"),
    ].join('\n');
}

const textsOf = (digest) => (at) => (Number.isInteger(at) ? digest.texts[at] || '' : '');

function findingLine(digest, f) {
    const scan = digest.scans.find((s) => s.id === f.scan);
    return `- ${f.id} | ${f.outcome}${f.lean ? `, leans to ${f.lean}` : ''} | ${f.severity} | ${f.rule} | ${f.scan} (${oneLine(scan?.label || scan?.url, 60)}) | ${oneLine(f.target, 160) || 'the page'} | ${oneLine(textsOf(digest)(f.what))}`;
}

function findingText(digest, f) {
    const textOf = textsOf(digest);
    const scan = digest.scans.find((s) => s.id === f.scan);
    const number = /\b\d+\.\d+\.\d+\b/.exec(f.rule)?.[0];
    const check = f.check === undefined ? null : JSON.parse(textOf(f.check));
    return [
        `${f.id}: ${f.outcome}, ${f.severity}, ${f.rule}`,
        `Standards: ${(digest.rules.find((r) => r.id === f.rule)?.standards || []).join(', ')}`,
        `Scan: ${f.scan}, ${scan?.label || ''}, ${f.page || scan?.url || ''}`,
        `Element: ${f.target || 'the page'}`,
        `HTML: ${textOf(f.html)}`,
        `What is wrong: ${textOf(f.what)}`,
        `How to fix it: ${textOf(f.hint)}`,
        `Why this severity: ${textOf(f.why)}`,
        ...(f.lean ? [`The evidence leans to: ${f.lean}`] : []),
        ...(isKnown(f.rule, number) ? [`Who it affects, in general: ${plainFor(f.rule, number).impact}`] : []),
        ...(check ? ['How to check it by hand:', ...(check.steps || []).map((s, i) => `  ${i + 1}. ${s}`), `  Passes when: ${check.passWhen || ''}`, `  Fails when: ${check.failWhen || ''}`] : []),
    ].join('\n');
}

/**
 * What goes with every message: the outline, and the findings too where they
 * are few. Each look-up is another request that sends everything again.
 */
function reportText(digest) {
    const parts = [outlineOf(digest)];
    const of = (outcome) => digest.findings.filter((f) => f.outcome === outcome);
    const failures = of('fail').map((f) => findingText(digest, f)).join('\n\n');
    if (failures && failures.length <= MAX_WHOLE_CHARS) parts.push(`Every failure, whole, as read_finding gives it:\n\n${failures}`);
    const questions = of('cantTell').map((f) => findingLine(digest, f)).join('\n');
    if (questions && questions.length <= MAX_LINES_CHARS) parts.push(`Every can't-tell result, as list_findings gives it:\n${questions}`);
    return parts.join('\n\n');
}

const string = (description) => ({ type: 'string', description });
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });

/** `onUse(words)` hears what is being read, for the panel to say. */
function reportTools(digest, library, { onUse = () => {}, procedures = proceduresForRequirements } = {}) {
    const textOf = textsOf(digest);

    const tools = [
        {
            name: 'list_findings',
            description: `Lists the report's findings, ${PAGE} at a time: id, outcome, severity, rule, scan, element and what is wrong. Every filter is optional; they add up.`,
            input: object({
                rule: string('A rule id, or the start or number of one, such as 1.4.3'),
                scan: string('A scan id'),
                outcome: { type: 'string', enum: ['fail', 'cantTell'] },
                severity: { type: 'string', enum: ['critical', 'serious', 'moderate', 'minor'] },
                text: string('Words to find in the element, its HTML or what is wrong'),
                offset: { type: 'integer', minimum: 0, description: 'Where to start, for the next page' },
            }),
            run({ rule, scan, outcome, severity, text, offset = 0 }) {
                onUse('Looking through the findings');
                const words = String(text || '').toLowerCase();
                const found = digest.findings.filter((f) => (!rule || f.rule.includes(rule)) && (!scan || f.scan === scan)
                    && (!outcome || f.outcome === outcome) && (!severity || f.severity === severity)
                    && (!words || `${f.target}\n${textOf(f.html)}\n${textOf(f.what)}`.toLowerCase().includes(words)));
                if (!found.length) return 'No finding matches.';
                const page = found.slice(offset, offset + PAGE);
                const next = offset + page.length;
                return [
                    `${count(found.length, 'finding')}, showing ${offset + 1} to ${next}:`,
                    ...page.map((f) => findingLine(digest, f)),
                    ...(next < found.length ? [`For more, ask again with offset ${next}.`] : []),
                ].join('\n');
            },
        },
        {
            name: 'read_finding',
            description: `Reads findings whole, up to ${MAX_READ} at once: the HTML, what is wrong, how to fix it, who it affects and how to check it by hand.`,
            input: object({ ids: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Finding ids, such as occ_d43362042c1f78' } }, ['ids']),
            run({ ids }) {
                onUse('Reading the findings');
                if (ids.length > MAX_READ) throw new Error(`Ask for ${MAX_READ} at most`);
                return ids.map((id) => {
                    const f = digest.findings.find((x) => x.id === id);
                    if (!f) return `${id}: there is no such finding in this report.`;
                    return findingText(digest, f);
                }).join('\n\n');
            },
        },
        {
            name: 'read_procedure',
            description: 'Reads how a person checks a WCAG criterion by hand.',
            input: object({ criterion: { type: 'string', pattern: '^\\d\\.\\d{1,2}\\.\\d{1,2}$', description: 'A WCAG criterion number, such as 2.4.7' } }, ['criterion']),
            run({ criterion }) {
                onUse(`Reading how to check ${criterion}`);
                const found = procedures(criterion).procedures?.[criterion];
                return found ? procedureText(found) : `There are no steps for ${criterion}.`;
            },
        },
    ];
    if (library.skills.length) {
        tools.push({
            name: 'read_skill',
            description: 'Reads one of the skills listed in your instructions, or a file that comes with it.',
            input: object({ skill: string('The skill\'s name'), file: string('One of its files; left out, the skill itself') }, ['skill']),
            run({ skill, file }) {
                const text = library.readSkill(skill, file);
                onUse(`Reading the skill ${skill}`, { skill });
                return text;
            },
        });
    }
    if (library.references.length) {
        tools.push({
            name: 'search_documents',
            description: 'Finds passages in the person\'s reference documents.',
            input: object({ query: string('The words to look for') }, ['query']),
            run({ query }) {
                const found = library.search(query);
                onUse('Searching the documents', { documents: [...new Set(found.map((p) => p.name))] });
                return found.length ? found.map((p) => `From ${p.name}${p.heading ? `, "${p.heading}"` : ''}:\n${p.text}`).join('\n\n---\n\n') : 'Nothing found. Try other words.';
            },
        });
    }
    return tools;
}

/** A criterion's steps as text: the ones for a person, or each rule's own where there are none. */
function procedureText(procedure) {
    const lines = [`${procedure.id} ${procedure.title || ''} (${procedure.level || ''})`];
    const facets = procedure.facets || [];
    const manual = facets.filter((facet) => facet.procedure);
    const parts = manual.length
        ? manual.map((facet) => [facet.label, facet.procedure])
        : facets.flatMap((facet) => (facet.variants || []).map((variant) => [facet.label, variant]));
    for (const [label, part] of parts) {
        lines.push('', label || '', ...(part.steps || []).map((step, i) => `${i + 1}. ${step}`));
        if (part.passWhen) lines.push(`Passes when: ${part.passWhen}`);
        if (part.failWhen) lines.push(`Fails when: ${part.failWhen}`);
    }
    const text = lines.join('\n');
    return text.length > MAX_PROCEDURE_CHARS ? `${text.slice(0, MAX_PROCEDURE_CHARS)}…` : text;
}

module.exports = { checkDigest, outlineOf, reportText, reportTools };
