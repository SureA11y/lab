'use strict';

/**
 * The tools the chat's agent has: they read the findings from the page's
 * digest, the steps to check a criterion, and the person's own skills and
 * documents. They only read.
 */

const { proceduresForRequirements } = require('../procedures');
const { CHANGES, count, findingLine, findingText, isComparison, textsOf } = require('./digest-text');

const PAGE = 40;
const MAX_READ = 12;
const MAX_PROCEDURE_CHARS = 8_000;

const string = (description) => ({ type: 'string', description });
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });

/** `onUse(words)` hears what is being read, for the panel to say. */
function reportTools(digest, library, { onUse = () => {}, procedures = proceduresForRequirements } = {}) {
    const textOf = textsOf(digest);
    const compared = isComparison(digest);

    const tools = [
        {
            name: 'list_findings',
            description: `Lists the ${compared ? 'failing elements of the comparison' : 'report\'s findings'}, ${PAGE} at a time: id, ${compared ? 'what became of it, severity, rule, page' : 'outcome, severity, rule, scan'}, element and what is wrong. Every filter is optional; they add up.`,
            input: object({
                rule: string('A rule id, or the start or number of one, such as 1.4.3'),
                ...(compared ? {
                    page: string('A page\'s path, as the outline has it'),
                    change: { type: 'string', enum: CHANGES, description: 'What became of it' },
                } : {
                    scan: string('A scan id'),
                    outcome: { type: 'string', enum: ['fail', 'cantTell'] },
                }),
                severity: { type: 'string', enum: ['critical', 'serious', 'moderate', 'minor'] },
                text: string('Words to find in the element, its HTML or what is wrong'),
                offset: { type: 'integer', minimum: 0, description: 'Where to start, for the next page' },
            }),
            run({ rule, text, offset = 0, ...exact }) {
                onUse('Looking through the findings');
                const words = String(text || '').toLowerCase();
                const found = digest.findings.filter((f) => (!rule || f.rule.includes(rule))
                    && Object.entries(exact).every(([key, value]) => !value || f[key] === value)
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

module.exports = { reportTools };
