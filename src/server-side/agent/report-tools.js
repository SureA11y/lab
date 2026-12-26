'use strict';

/**
 * The tools the chat's agent has: they read the findings from the page's
 * digest, the steps to check a criterion, and the person's own skills and
 * documents. They only
 * read, but for the plan, which is handed to the page to show.
 */

const { proceduresForRequirements } = require('../procedures');
const { placeFindings } = require('../../shared/plan');
const { CHANGES, count, findingLines, findingTexts, isComparison, textsOf } = require('../../shared/digest-text');
const { understandingUrl } = require('../../shared/wcag-criteria');

const PAGE = 40;
const GROUPS = 40;
const MAX_READ = 12;
const MAX_PICTURES = 4;
// Told what is wrong this many times, a plan is shown as it is.
const MAX_REFUSALS = 2;
const MAX_PROCEDURE_CHARS = 8_000;

const string = (description) => ({ type: 'string', description });
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });

/**
 * `onUse(words)` hears what is being read, for the panel to say,
 * `onPlan` gets a plan to show, and `getPicture(id)` gives a finding's picture,
 * { data, mimeType }, the data in base64.
 */
function reportTools(digest, library, { onUse = () => {}, onPlan = () => {}, getPicture = null, procedures = proceduresForRequirements } = {}) {
    const textOf = textsOf(digest);
    const compared = isComparison(digest);

    const filters = {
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
    };
    const matching = ({ rule, text, ...exact }) => {
        const words = String(text || '').toLowerCase();
        return digest.findings.filter((f) => (!rule || f.rule.includes(rule))
            && Object.entries(exact).every(([key, value]) => !value || f[key] === value)
            && (!words || `${f.target}\n${textOf(f.html)}\n${textOf(f.what)}`.toLowerCase().includes(words)));
    };
    const where = compared ? 'page' : 'scan';
    const GROUP_BY = {
        rule: (f) => f.rule,
        [where]: (f) => f[where],
        element: (f) => f.target || 'the page',
        problem: (f) => textOf(f.what) || 'not said',
        severity: (f) => f.severity,
        ...(compared ? { change: (f) => f.change } : { outcome: (f) => f.outcome }),
    };

    const tools = [
        {
            name: 'list_findings',
            description: `Lists the ${compared ? 'failing elements of the comparison' : 'report\'s findings'}, ${PAGE} at a time: id, ${compared ? 'what became of it, severity, rule, page' : 'outcome, severity, rule, scan'}, element and what is wrong. Every filter is optional; they add up. To count or compare groups, count_findings is shorter.`,
            input: object({
                ...filters,
                offset: { type: 'integer', minimum: 0, description: 'Where to start, for the next page' },
            }),
            run({ offset = 0, ...filter }) {
                onUse('Looking through the findings');
                const found = matching(filter);
                if (!found.length) return 'No finding matches.';
                const page = found.slice(offset, offset + PAGE);
                const next = offset + page.length;
                return [
                    `${count(found.length, 'finding')}, showing ${offset + 1} to ${next}:`,
                    findingLines(digest, page),
                    ...(next < found.length ? [`For more, ask again with offset ${next}.`] : []),
                ].join('\n');
            },
        },
        {
            name: 'count_findings',
            description: `Counts the ${compared ? 'failing elements' : 'findings'} by ${Object.keys(GROUP_BY).join(', ')}, most first, with how many ${where}s each group is in and an example id: to see what repeats, or which element or problem has most, without listing them. Takes the filters of list_findings.`,
            input: object({
                by: { type: 'string', enum: Object.keys(GROUP_BY), description: 'What to count by' },
                ...filters,
                offset: { type: 'integer', minimum: 0, description: 'Where to start, for the next groups' },
            }, ['by']),
            run({ by, offset = 0, ...filter }) {
                onUse('Counting the findings');
                const found = matching(filter);
                if (!found.length) return 'No finding matches.';
                const groups = [...Map.groupBy(found, GROUP_BY[by])].sort((a, b) => b[1].length - a[1].length);
                const page = groups.slice(offset, offset + GROUPS);
                const next = offset + page.length;
                return [
                    `${count(found.length, 'finding')} in ${count(groups.length, 'group')} by ${by}, showing ${offset + 1} to ${next}:`,
                    ...page.map(([key, members]) => `- ${String(key).replace(/\s+/g, ' ').slice(0, 300)}: ${members.length}, in ${count(new Set(members.map((f) => f[where])).size, where)}, such as ${members[0].id}`),
                    ...(next < groups.length ? [`For more, ask again with offset ${next}.`] : []),
                ].join('\n');
            },
        },
        {
            name: 'read_finding',
            description: `Reads findings whole, up to ${MAX_READ} at once: the HTML, what is wrong, how to fix it, who it affects and how to check it by hand. A text already given for an earlier finding of the same answer is named, not repeated.`,
            input: object({ ids: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Finding ids, such as occ_d43362042c1f78' } }, ['ids']),
            run({ ids }) {
                onUse('Reading the findings');
                if (ids.length > MAX_READ) throw new Error(`Ask for ${MAX_READ} at most`);
                const found = ids.map((id) => digest.findings.find((x) => x.id === id));
                const whole = findingTexts(digest, found.filter(Boolean));
                const missing = ids.filter((_, i) => !found[i]).map((id) => `${id}: there is no such finding in this report.`);
                return [whole, ...missing].filter(Boolean).join('\n\n');
            },
        },
        procedureTool({ onUse, procedures }),
    ];
    if (getPicture && digest.findings.some((f) => f.picture)) {
        tools.push({
            name: 'look_at',
            description: `Shows the pictures of elements, ${MAX_PICTURES} at most, each with a box drawn around the element. Only for what the HTML cannot settle: whether a text alternative fits its image, contrast over a picture, what an icon means. Findings with a picture say so when read.`,
            input: object({ ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: MAX_PICTURES, description: 'Finding ids' } }, ['ids']),
            async run({ ids }) {
                onUse('Looking at the pictures');
                const found = await Promise.all(ids.map(async (id) => {
                    if (!digest.findings.some((f) => f.id === id && f.picture)) return { text: `${id}: there is no picture of it.` };
                    try { return { text: `${id}: the picture below.`, image: await getPicture(id) }; } catch (error) { return { text: `${id}: ${error.message}` }; }
                }));
                return { text: found.map((f) => f.text).join('\n'), images: found.flatMap((f) => f.image || []) };
            },
        });
    }
    return [...tools, planTool(digest, { onUse, onPlan }), ...libraryTools(library, { onUse })];
}

/** How to check a criterion by hand, for any conversation about results. */
function procedureTool({ onUse = () => {}, procedures = proceduresForRequirements } = {}) {
    return {
        name: 'read_procedure',
        description: 'Reads how a person checks a WCAG criterion by hand.',
        input: object({ criterion: { type: 'string', pattern: '^\\d\\.\\d{1,2}\\.\\d{1,2}$', description: 'A WCAG criterion number, such as 2.4.7' } }, ['criterion']),
        run({ criterion }) {
            onUse(`Reading how to check ${criterion}`);
            const found = procedures(criterion).procedures?.[criterion];
            const link = understandingUrl(criterion);
            return [found ? procedureText(found) : `There are no steps for ${criterion}.`, ...(link ? [`Understanding ${criterion}, for the reader: ${link}`] : [])].join('\n\n');
        },
    };
}

const COVERS = {
    findings: { type: 'array', items: { type: 'string' }, description: 'Ids of the failures it covers' },
    rules: { type: 'array', items: { type: 'string' }, description: 'Rule ids: every failure of the rule that no other part names by id' },
};

function planTool(digest, { onUse, onPlan }) {
    let refused = 0;
    return {
        name: 'write_plan',
        description: 'Hands over a plan of what to fix, from which the app draws a roadmap and a list of issues to read, edit and download. Every failure goes in one item or in leftOut. The app adds the counts, pages, elements, criteria and severities, so do not write them. A new plan replaces the one before, whole.',
        input: object({
            title: string('What the plan is for'),
            summary: string('For whoever decides: what matters most and why, in a short paragraph'),
            items: {
                type: 'array', minItems: 1, description: 'One for each fix, the most important first',
                items: object({
                    id: string('The item\'s id in the plan the reader has, to change it; left out for a new one'),
                    title: string('The fix, as an action: "Give the password field a label"'),
                    phase: { type: 'string', enum: ['now', 'next', 'later'] },
                    why: string('Why it goes there, for this site'), fix: string('What to do'), doneWhen: string('How to tell it is done'), ...COVERS,
                }, ['title', 'phase', 'why', 'fix', 'doneWhen']),
            },
            leftOut: { type: 'array', description: 'Failures the plan does not take on, and why', items: object({ why: string('Why'), ...COVERS }, ['why']) },
        }, ['title', 'summary', 'items']),
        run(plan) {
            onUse('Checking the plan');
            const { items, notPlaced, problems } = placeFindings(plan, digest);
            const rules = [...new Set(notPlaced.map((f) => f.rule))];
            if (rules.length) problems.push(`${count(notPlaced.length, 'failure')} in no item and not in leftOut, of the rules ${rules.join(', ')}`);
            if (problems.length && refused < MAX_REFUSALS) {
                refused += 1;
                return `Not shown yet. Put these right and write the whole plan again:\n${problems.slice(0, 30).map((p) => `- ${p}`).join('\n')}`;
            }
            onPlan(plan);
            return `The reader sees it below your answer, to open as a roadmap or a list of issues. ${count(items.length, 'item')}.${problems.length ? ` It still has these problems, so tell them:\n${problems.map((p) => `- ${p}`).join('\n')}` : ''}`;
        },
    };
}

/** The skills and documents, for any conversation. `onUse` gets { skill } or { documents } too. */
function libraryTools(library, { onUse = () => {} } = {}) {
    const tools = [];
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

module.exports = { reportTools, libraryTools, procedureTool };
