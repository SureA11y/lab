'use strict';

/**
 * Workflows in words, for the chat's agent (docs/design/workflow-chat-design.md):
 * every kind of step there is, how to choose between them, and the workflow
 * the page sent, { actions, customSteps, vars, url, name, lastRun }.
 */

const fs = require('fs');
const path = require('path');
const { ACTION_DEFINITIONS } = require('../../workflow/action-definitions');
const { describeStep, eachStep, eachStepOf } = require('../../shared/workflow-edits');

const MAX_WHOLE_CHARS = 14_000;
const MAX_LINES = 400;

const GUIDE = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'choosing-steps.md'), 'utf8').replace(/\n[^\n]*\[step reference\][^\n]*\n/, '\n').replace(/^How to pick.*$/m, '').trim();

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const labelOf = (type) => ACTION_DEFINITIONS[type]?.label || type;

// A field that means the same in this many kinds of step is explained once, above them.
const SHARED_AT = 3;

/** Field name -> its description, where that many kinds have the field with the same one. */
function sharedFields(definitions) {
    const seen = new Map();
    for (const def of Object.values(definitions)) {
        for (const [name, field] of Object.entries(def.fields || {})) {
            const key = `${name}\n${oneLine(field.description)}`;
            seen.set(key, (seen.get(key) || 0) + 1);
        }
    }
    // The most frequent wording of a name is the one said once: later entries win.
    return new Map([...seen].filter(([, n]) => n >= SHARED_AT).sort((a, b) => a[1] - b[1]).map(([key]) => key.split('\n')));
}

function fieldLine(name, field, shared = new Map()) {
    const options = (field.options || field.enum || []).map((o) => (o && typeof o === 'object' ? o.value : o));
    const given = field.default !== undefined && field.default !== null && field.default !== '' ? `, default ${JSON.stringify(field.default)}` : '';
    const description = oneLine(field.description);
    const said = shared.get(name) === description ? '' : `: ${description}`;
    return `  ${name}${field.required ? '*' : ''} (${field.type}${given})${said}${options.length ? ` [${options.join(' | ')}]` : ''}`;
}

/** Every kind of step and every field, from the definitions the app and the runs use. */
function catalogueOf(definitions) {
    const shared = sharedFields(definitions);
    const kinds = Object.entries(definitions)
        .map(([type, def]) => [`${type} ("${def.label}"): ${oneLine(def.description)}`, ...Object.entries(def.fields || {}).map(([name, field]) => fieldLine(name, field, shared))].join('\n'))
        .join('\n\n');
    const common = [...shared].map(([name, description]) => `- ${name}: ${description}`).join('\n');
    return common ? `Where a field below has no words of its own, it means:\n${common}\n\n${kinds}` : kinds;
}

/** The same for every workflow and message, so that the agent's service can reuse it. */
const KNOWLEDGE = `The kinds of step there are, each with its fields. * marks a required one. No other type or field exists. Every step also takes "alias", a title of its own for the editor, and "disabled".

<steps>
${catalogueOf(ACTION_DEFINITIONS)}
</steps>

<guide>
${GUIDE}
</guide>`;

const lines = (list, prefix) => {
    const out = [];
    eachStep(list, (step, address) => {
        const depth = address.slice(prefix.length).split('.').length - 1;
        const held = /\.([a-z]\w*)\.\d+$/i.exec(address)?.[1];
        out.push(`${'  '.repeat(depth)}${address}. ${held ? `(${held}) ` : ''}${describeStep(step, labelOf)}`);
    }, prefix);
    return out;
};

const inputText = (input) => (typeof input === 'string' ? input : `${input.name}${input.required ? '*' : ''}${input.default !== undefined ? ` = ${JSON.stringify(input.default)}` : ''}`);

const MAX_ROWS_NAMED = 20;

function settingsLines({ settings, batch }) {
    const out = [];
    if (Array.isArray(settings) && settings.length) out.push(`Run settings: ${settings.map((s) => oneLine(String(s))).join('; ')}`);
    if (batch && Array.isArray(batch.rows)) {
        const names = batch.rows.slice(0, MAX_ROWS_NAMED).map((n) => oneLine(String(n))).join(', ');
        const more = batch.rows.length > MAX_ROWS_NAMED ? `, and ${batch.rows.length - MAX_ROWS_NAMED} more` : '';
        const state = batch.ready === false ? 'has problems to fix' : batch.on ? 'on' : 'off';
        out.push(`Batch: ${state}, ${batch.rows.length} rows${names ? ` (${names}${more})` : ''}; each sets ${(batch.varNames || []).map((v) => oneLine(String(v))).join(', ') || 'no variables'}`);
    }
    return out;
}

function outlineOf(workflow) {
    const callers = new Map();
    eachStepOf(workflow, (step, address) => {
        if (step.type !== 'runCustomStep') return;
        const id = step.customStepId || step.id;
        callers.set(id, [...(callers.get(id) || []), address]);
    });
    const cut = (list) => (list.length > MAX_LINES ? [...list.slice(0, MAX_LINES), `(${list.length - MAX_LINES} more steps: read them with read_steps)`] : list);
    const steps = lines(workflow.actions, '');
    return [
        `Workflow: ${oneLine(workflow.name) || 'no name'}`,
        `Starts at: ${workflow.url || 'no address given yet'}`,
        `Variables it starts with: ${workflow.vars.join(', ') || 'none'}`,
        ...settingsLines(workflow),
        '', 'Steps:', ...(steps.length ? cut(steps) : ['(none yet)']),
        '', 'Custom steps:', ...(workflow.customSteps.length ? [] : ['(none yet)']),
        ...workflow.customSteps.flatMap((custom) => [
            `"${custom.id}"${custom.name && custom.name !== custom.id ? ` (${oneLine(custom.name)})` : ''}. Inputs: ${(custom.inputs || []).map(inputText).join(', ') || 'none'}. Places: ${(custom.slots || []).map(inputText).join(', ') || 'none'}. Called from: ${(callers.get(custom.id) || []).join(', ') || 'nowhere'}`,
            ...cut(lines(custom.actions, `${custom.id}/`)).map((line) => `  ${line}`),
        ]),
    ].join('\n');
}

const minutes = (ms) => (ms >= 60000 ? `${(ms / 60000).toFixed(1)} min` : `${Math.round(ms / 1000)} s`);

function timingText(timing, kind) {
    const { tookMs, scans, scansRun, longest } = timing || {};
    if (!Number.isFinite(tookMs) || tookMs <= 0) return null;
    const merged = Number.isFinite(scansRun) && scansRun !== scans ? ` (${scansRun} before merging)` : '';
    const steps = (Array.isArray(longest) ? longest : [])
        .filter((s) => s && Number.isFinite(s.ms))
        .map((s) => `step ${oneLine(String(s.step))} (${oneLine(String(s.type))}) ${minutes(s.ms)}, ${Math.round((100 * s.ms) / tookMs)}%`);
    return `The last ${kind} took ${minutes(tookMs)} for ${Number(scans) || 0} scans${merged}.${steps.length ? ` Longest steps: ${steps.join('; ')}.` : ''}`;
}

function lastRunText({ kind, ok, problems, timing }) {
    const took = timingText(timing, kind);
    if (ok) return [`The last ${kind} ended with no step failing.`, took].filter(Boolean).join(' ');
    return [`What went wrong in the last ${kind}:`, ...problems.slice(0, 30).map((p) => `- ${oneLine(p).slice(0, 600)}`), ...(took ? [took] : [])].join('\n');
}

function workflowText(workflow) {
    const { actions, customSteps } = workflow;
    const whole = JSON.stringify({ actions, customSteps });
    return [
        outlineOf(workflow),
        ...((actions.length || customSteps.length) && whole.length <= MAX_WHOLE_CHARS ? [`The same, whole:\n${whole}`] : []),
        ...(workflow.lastRun ? [lastRunText(workflow.lastRun)] : []),
    ].join('\n\n');
}

/** Throws when the page sent something that is not a workflow. */
function checkWorkflow(workflow) {
    const ok = workflow?.version === 1 && ['actions', 'customSteps', 'vars'].every((key) => Array.isArray(workflow[key]))
        && workflow.customSteps.every((custom) => typeof custom?.id === 'string')
        && (!workflow.lastRun || Array.isArray(workflow.lastRun.problems));
    if (!ok) throw new Error('This is not a workflow the chat can read');
    return workflow;
}

module.exports = { KNOWLEDGE, catalogueOf, checkWorkflow, labelOf, workflowText };
