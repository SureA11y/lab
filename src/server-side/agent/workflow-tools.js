'use strict';

/**
 * The tools the chat's agent has for a workflow: they read its steps and the
 * examples of each kind, and hand over a proposal, which is checked here and
 * shown to the person. Nothing here changes the workflow.
 */

const { ACTION_DEFINITIONS } = require('../../workflow/action-definitions');
const { checkWorkflowSteps } = require('../step-check');
const { applyEdits, gapsIn, fillGaps, stepAt } = require('../../shared/workflow-edits');

const MAX_READ = 20;
// Told what is wrong this many times, it is shown with what is left.
const MAX_REFUSALS = 2;

const string = (description) => ({ type: 'string', description });
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });
const STEPS = { type: 'array', items: { type: 'object' }, description: 'Steps, each {"type": …} with its fields, as in a workflow' };

/** A workflow's problems, warnings too, each under what it says without where, as an edit moves steps. */
function problemsOf(workflow, vars) {
    const gaps = gapsIn(workflow);
    const filled = fillGaps(workflow, Object.fromEntries(gaps.map((gap) => [gap, 'x'])));
    const { errors, warnings } = checkWorkflowSteps({ ...filled, vars, wording: 'paths' });
    return [...errors, ...warnings].map((problem) => ({ problem, what: problem.replace(/^\$\S*/, '') }));
}

/** The problems the edits bring: the ones `before` had, the same number of times, are the workflow's own. */
function newProblems(before, after) {
    const had = new Map();
    for (const { what } of before) had.set(what, (had.get(what) || 0) + 1);
    return after.filter(({ what }) => {
        const left = had.get(what) || 0;
        if (left) had.set(what, left - 1);
        return !left;
    }).map(({ problem }) => problem);
}

/** The edits made and checked: { edits, gaps, problems }. Throws when they cannot be made. */
function checkProposal(workflow, edits) {
    const next = applyEdits(workflow, edits);
    if (JSON.stringify(next) === JSON.stringify({ actions: workflow.actions, customSteps: workflow.customSteps })) throw new Error('These edits change nothing');
    const open = gapsIn({ actions: workflow.actions, customSteps: workflow.customSteps });
    return {
        next,
        gaps: gapsIn(next).filter((gap) => !open.includes(gap)),
        problems: newProblems(problemsOf(workflow, workflow.vars), problemsOf(next, workflow.vars)),
    };
}

/** `onProposal({ why, edits, gaps, problems })` gets each one that is to be shown: the last replaces the ones before. */
function workflowTools(workflow, { onUse = () => {}, onProposal = () => {} } = {}) {
    let refused = 0;
    return [
        {
            name: 'read_steps',
            description: `Reads steps whole, as JSON, up to ${MAX_READ} at once: by number ("3", "3.2", "log-in/2"), or a custom step by its id.`,
            input: object({ steps: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: MAX_READ, description: 'Numbers or custom step ids' } }, ['steps']),
            run({ steps }) {
                onUse('Reading the steps');
                return steps.map((address) => {
                    const custom = workflow.customSteps.find((c) => c.id === address);
                    try { return `${address}: ${JSON.stringify(custom || stepAt(workflow, address).step)}`; } catch (error) { return `${address}: ${error.message}`; }
                }).join('\n\n');
            },
        },
        {
            name: 'read_examples',
            description: 'Reads the examples of kinds of step: look when you have not used one, or are not sure how its fields go together.',
            input: object({ types: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 8, description: 'Types, such as forEachElement' } }, ['types']),
            run({ types }) {
                onUse('Looking at examples');
                return types.map((type) => {
                    const examples = ACTION_DEFINITIONS[type]?.examples;
                    if (!ACTION_DEFINITIONS[type]) return `${type}: there is no such kind of step`;
                    return `${type}:\n${(examples || []).map((e) => `- ${e.title}: ${JSON.stringify(e.snippet)}`).join('\n') || 'no examples'}`;
                }).join('\n\n');
            },
        },
        {
            name: 'propose_changes',
            description: 'Proposes changes to the workflow. They are checked first: problems come back for you to put right and propose again. Then the reader sees them and decides. A new proposal replaces the one before it, so it has to be complete.',
            input: object({
                why: string('What it does and why, in one or two sentences, for the reader'),
                customSteps: {
                    type: 'array',
                    description: 'Custom steps to add, or to change by id: what you leave out of one that exists stays as it is, and "actions" replaces all its steps',
                    items: {
                        type: 'object', required: ['id'], additionalProperties: false,
                        properties: {
                            id: string('Lower case with dashes, such as "scan-at-size"'), name: string('What people read'),
                            inputs: { type: 'array', items: { type: 'object' }, description: '{name, label?, required?, default?}' },
                            slots: { type: 'array', items: { type: 'object' }, description: 'Places for the call\'s steps: {name, label?, required?}' },
                            actions: STEPS,
                        },
                    },
                },
                removeCustomSteps: { type: 'array', items: { type: 'string' }, description: 'Ids' },
                steps: {
                    type: 'array',
                    description: 'Edits to steps already there, in the workflow or in a custom step. Every number is the one the step has now, before any edit. '
                        + '{do:"insert", steps, before|after:"3"} or {do:"insert", steps, into:"3", list?, at?:"start"}, into being a step that holds steps, a custom step\'s id, or "" for the workflow; '
                        + '{do:"replace", step:"3", steps}; {do:"set", step:"3", fields:{name: value, or null to take it away}}; {do:"remove", step:"3"}; {do:"move", step:"3", before|after|into}',
                    items: {
                        type: 'object', required: ['do'], additionalProperties: false,
                        properties: {
                            do: { type: 'string', enum: ['insert', 'replace', 'set', 'remove', 'move'] }, step: string('A step\'s number'), steps: STEPS,
                            fields: { type: 'object' }, before: string('A step\'s number'), after: string('A step\'s number'), into: string('Where'),
                            list: string('Which of its lists, "actions" when left out: elseActions, preActions, cases, defaultActions…'), at: { type: 'string', enum: ['start', 'end'] },
                        },
                    },
                },
            }, ['why']),
            run({ why, customSteps = [], removeCustomSteps = [], steps = [] }) {
                onUse('Checking the steps');
                const edits = { customSteps, removeCustomSteps, steps };
                const { gaps, problems } = checkProposal(workflow, edits);
                if (problems.length && refused < MAX_REFUSALS) {
                    refused += 1;
                    return `Not shown yet. Put these right and propose it all again:\n${problems.map((p) => `- ${p}`).join('\n')}`;
                }
                onProposal({ why, edits, gaps, problems });
                return [
                    'The reader sees it below your answer, with buttons to add it or not. It is not in the workflow yet.',
                    gaps.length ? `It asks them for: ${gaps.join('; ')}.` : '',
                    problems.length ? `It is shown with these problems, so tell them:\n${problems.map((p) => `- ${p}`).join('\n')}` : '',
                ].filter(Boolean).join('\n');
            },
        },
    ];
}

module.exports = { workflowTools, checkProposal };
