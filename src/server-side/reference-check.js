'use strict';

/**
 * What a workflow's steps refer to, checked before it runs: the custom steps
 * they call with the inputs they give, and the variables they read. Each would
 * otherwise show only when the run gets to that step.
 *
 * Paths are as in step-check.js: "$.customSteps[0].actions[2].selector".
 */

const { parseRepeatItemsText } = require('../workflow/engine/repeat-items');

const STEP_LISTS = ['preActions', 'iterSetupActions', 'actions', 'elseActions', 'defaultActions'];
// Their variables end with them (workflow/steps: each runs its steps in a scope of its own).
const SCOPED = new Set(['group', 'if', 'ifUrl', 'switch', 'repeat', 'forEachElement', 'crawlQueue']);
const NAMES_SET = { setVar: ['key'], getText: ['var'], getCount: ['var'] };
const LOOP_NAMES = { repeat: ['index', 'oneBased', 'total', 'item', 'value'], forEachElement: ['index', 'oneBased', 'total'] };
const READ = /\{var:([A-Za-z_][\w-]*)((?:\.[\w-]+)*)\}/g;
// A value someone still has to give, left by whoever wrote the step.
const ASKED = /\{ask:([^{}]+)\}/g;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const textOf = (v) => (typeof v === 'string' ? v.trim() : '');
const isOn = (step) => isObject(step) && step.disabled !== true;
const calledId = (step) => textOf(step.customStepId) || textOf(step.id);

function argsOf(step) {
    const given = step.argsJson ?? step.args;
    if (isObject(given)) return given;
    if (!textOf(given)) return {};
    try {
        const parsed = JSON.parse(given);
        return isObject(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

const inputsOf = (custom) => (Array.isArray(custom?.inputs) ? custom.inputs : [])
    .map((input) => (typeof input === 'string' ? { name: input } : input))
    .filter((input) => isObject(input) && textOf(input.name));

/** Calls visit(text, path) for each text of a step's own fields, not of the steps it holds. */
function eachText(step, path, visit) {
    const walk = (value, at) => {
        if (typeof value === 'string') visit(value, at);
        else if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${at}[${i}]`));
        else if (isObject(value)) for (const [key, v] of Object.entries(value)) walk(v, `${at}.${key}`);
    };
    for (const [key, value] of Object.entries(step)) {
        if (!STEP_LISTS.includes(key) && key !== 'cases' && key !== 'slots' && key !== 'type') walk(value, `${path}.${key}`);
    }
}

/** Each list of steps a step holds: [list, path]. A switch's cases and a call's places hold theirs one level down. */
function listsOf(step, path) {
    const lists = STEP_LISTS.filter((key) => Array.isArray(step[key])).map((key) => [step[key], `${path}.${key}`]);
    for (const key of ['cases', 'slots']) {
        (Array.isArray(step[key]) ? step[key] : []).forEach((held, i) => {
            if (isOn(held) && Array.isArray(held.actions)) lists.push([held.actions, `${path}.${key}[${i}].actions`]);
        });
    }
    return lists;
}

/** Calls visit(step, path) for each step that is on, at any depth. */
function eachStep(list, path, visit) {
    (Array.isArray(list) ? list : []).forEach((step, i) => {
        if (!isOn(step)) return;
        visit(step, `${path}[${i}]`);
        for (const [held, at] of listsOf(step, `${path}[${i}]`)) eachStep(held, at, visit);
    });
}

const setBy = (step) => {
    const names = (NAMES_SET[step.type] || []).map((field) => textOf(step[field]));
    if (step.type === 'crawlQueue') names.push(textOf(step.queueVar) || 'crawl.queue', textOf(step.visitedVar) || 'crawl.visited');
    if (step.type === 'runCustomStep') names.push(...[step.exportVars].flat().flatMap((v) => String(v ?? '').split(',')).map((v) => v.trim()));
    return names.filter(Boolean);
};

function loopNames(step) {
    if (step.type !== 'crawlQueue') return LOOP_NAMES[step.type] || [];
    const ns = textOf(step.varNs) || 'crawl';
    return ['url', 'depth', 'index', 'total'].map((name) => `${ns}_${name}`);
}

/** The names of a Repeat's items, read as {var:item.name} and not as {var:name}. */
function itemNames(step) {
    if (step.type !== 'repeat' || !textOf(step.itemsText)) return [];
    const items = parseRepeatItemsText(step.itemsText) || [];
    return [...new Set(items.filter(isObject).flatMap((item) => Object.keys(item)))].filter((name) => name !== 'value');
}

/**
 * `vars`: the names of the variables the run starts with (a batch's rows
 * included). Left out, variables are not checked.
 * -> { errors: [string], warnings: [string] }
 */
function checkReferences({ actions, customSteps, vars } = {}) {
    const errors = new Set();
    const warnings = new Set();
    const customs = (Array.isArray(customSteps) ? customSteps : []).filter(isObject);
    const byId = new Map(customs.map((custom, i) => [textOf(custom.id), { custom, path: `$.customSteps[${i}]` }]));
    const everyList = [[actions, '$.actions'], ...customs.map((custom, i) => [custom.actions, `$.customSteps[${i}].actions`])];
    const insideCustoms = JSON.stringify(customs);
    const setAnywhere = new Set(vars || []);
    const called = new Set();

    for (const [list, path] of everyList) {
        eachStep(list, path, (step, at) => {
            setBy(step).forEach((name) => setAnywhere.add(name));
            eachText(step, at, (text, field) => {
                for (const [, question] of text.matchAll(ASKED)) errors.add(`${field} still needs a value: ${question.trim()}`);
            });
            if (step.type !== 'runCustomStep') return;
            const id = calledId(step);
            const target = byId.get(id)?.custom;
            const args = argsOf(step);
            if (!target || !args) return;
            called.add(id);
            const inputs = inputsOf(target);
            for (const input of inputs) {
                if (input.required === true && !Object.hasOwn(args, input.name) && !Object.hasOwn(input, 'default')) {
                    errors.add(`${at}.argsJson gives no "${input.name}", which the custom step "${id}" needs`);
                }
            }
            for (const name of Object.keys(args)) {
                const isRead = insideCustoms.includes(`{var:${name}}`) || insideCustoms.includes(`{var:${name}.`) || insideCustoms.includes(`:"${name}"`);
                if (!isRead && !inputs.some((input) => input.name === name)) warnings.add(`${at}.argsJson gives "${name}", which the custom step "${id}" does not have`);
            }
        });
    }

    const done = new Set();
    const findCircles = (list, path, stack) => eachStep(list, path, (step, at) => {
        const id = step.type === 'runCustomStep' ? calledId(step) : '';
        const target = byId.get(id);
        if (!target) return;
        if (stack.includes(id)) {
            if (stack.at(-1) !== id || step.allowRecursion !== true) errors.add(`${at}.customStepId goes round in a circle: ${[...stack.slice(stack.indexOf(id)), id].join(' calls ')}`);
            return;
        }
        if (done.has(id)) return;
        findCircles(target.custom.actions, `${target.path}.actions`, [...stack, id]);
        done.add(id);
    });
    customs.forEach((custom, i) => {
        const id = textOf(custom.id);
        if (!done.has(id)) findCircles(custom.actions, `$.customSteps[${i}].actions`, [id]);
        done.add(id);
    });

    if (vars) {
        const walked = new Map();
        // `fills`: the steps the call around gives for each place.
        const walk = (list, path, known, { items = [], stack = [], fills = {} }) => {
            let names = known;
            (Array.isArray(list) ? list : []).forEach((step, i) => {
                if (!isOn(step)) return;
                const at = `${path}[${i}]`;
                eachText(step, at, (text, field) => {
                    if (field.endsWith('.alias')) return;
                    for (const [, name] of text.matchAll(READ)) {
                        if (names.has(name)) continue;
                        warnings.add(`${field} reads {var:${name}}, which no step before it sets${items.includes(name) ? `: the Repeat's value is {var:item.${name}}` : ''}`);
                    }
                });
                const here = { items: [...items, ...itemNames(step)], stack, fills };
                let inside = new Set([...names, ...loopNames(step)]);
                if (step.type === 'runCustomStep') {
                    inside = walkCall(step, names, { stack, at });
                } else if (step.type === 'slot' && fills[textOf(step.slot)]) {
                    const given = fills[textOf(step.slot)];
                    inside = walk(given.actions, given.path, inside, { stack, fills: given.outer });
                } else {
                    for (const [held, heldAt] of listsOf(step, at)) inside = walk(held, heldAt, inside, here);
                }
                names = SCOPED.has(step.type) ? names : new Set(inside);
                setBy(step).forEach((name) => names.add(name));
            });
            return names;
        };
        const walkCall = (step, names, { stack, at, fills = {} }) => {
            const id = calledId(step);
            const target = byId.get(id);
            if (!target || stack.includes(id)) return names;
            const given = new Set([...names, ...Object.keys(argsOf(step) || {}), ...inputsOf(target.custom).map((input) => input.name)]);
            const places = {};
            (Array.isArray(step.slots) ? step.slots : []).forEach((held, i) => {
                if (isOn(held)) places[textOf(held.slot)] = { actions: held.actions, path: `${at}.slots[${i}].actions`, outer: fills };
            });
            const key = `${id}\n${[...given].sort().join()}\n${Object.keys(places).length ? at : ''}`;
            if (!walked.has(key)) {
                walked.set(key, given);
                walked.set(key, walk(target.custom.actions, `${target.path}.actions`, given, { stack: [...stack, id], fills: places }));
            }
            return walked.get(key);
        };
        walk(actions, '$.actions', new Set(vars), {});
        // Called from nowhere yet: what it reads of its caller cannot be told.
        for (const [id, { custom, path }] of byId) {
            if (!called.has(id)) walk(custom.actions, `${path}.actions`, new Set([...setAnywhere, ...inputsOf(custom).map((input) => input.name)]), { stack: [id] });
        }
    }
    return { errors: [...errors], warnings: [...warnings] };
}

const LOOPS = new Set(['repeat', 'forEachElement', 'crawlQueue']);
// Only one of the lists they hold runs.
const CHOICES = new Set(['if', 'ifUrl', 'switch']);

/**
 * The scans of a Merged scan step that share a name, by which a failure says
 * the contexts it is in. Names that only the run knows are left to it
 * (merged-scan.js numbers those that repeat).
 * -> [string]
 */
function checkContextNames({ actions, customSteps } = {}) {
    const warnings = new Set();
    const customs = (Array.isArray(customSteps) ? customSteps : []).filter(isObject);
    const byId = new Map(customs.map((custom) => [textOf(custom.id), custom]));

    // `seen`: how many scans have each name so far. A loop's count twice.
    const count = (list, seen, { given, times, stack, fills }) => {
        (Array.isArray(list) ? list : []).forEach((step) => {
            if (!isOn(step)) return;
            const here = { given, times, stack, fills };
            if (step.type === 'a11yScan') {
                const name = textOf(step.label).replace(READ, (token, input, path) => (!path && typeof given[input] === 'string' ? given[input] : token));
                if (name && !name.includes('{')) seen.set(name, (seen.get(name) || 0) + times);
            } else if (step.type === 'runCustomStep') {
                const id = calledId(step);
                const target = byId.get(id);
                if (!target || stack.includes(id)) return;
                const inputs = Object.fromEntries(inputsOf(target).map((input) => [input.name, input.default]));
                const places = Object.fromEntries((Array.isArray(step.slots) ? step.slots : []).filter(isOn).map((held) => [textOf(held.slot), { list: held.actions, here }]));
                count(target.actions, seen, { given: { ...inputs, ...(argsOf(step) || {}) }, times, stack: [...stack, id], fills: places });
            } else if (step.type === 'slot' && fills[textOf(step.slot)]) {
                const { list: placed, here: outer } = fills[textOf(step.slot)];
                count(placed, seen, { ...outer, times });
            } else if (CHOICES.has(step.type)) {
                const before = new Map(seen);
                for (const [held] of listsOf(step, '')) {
                    const branch = new Map(before);
                    count(held, branch, here);
                    for (const [name, n] of branch) seen.set(name, Math.max(seen.get(name) || 0, n));
                }
            } else {
                for (const [held] of listsOf(step, '')) count(held, seen, { ...here, times: LOOPS.has(step.type) ? 2 : times });
            }
        });
    };

    const visit = (step, at) => {
        if (step.type !== 'mergedScan') return;
        const seen = new Map();
        count(step.actions, seen, { given: {}, times: 1, stack: [], fills: {} });
        const repeated = [...seen].filter(([, n]) => n > 1).map(([name]) => `"${name}"`);
        if (repeated.length) warnings.add(`${at} has several scans named ${repeated.join(', ')}: give each its own label, as a failure says by it which contexts it is in`);
    };
    eachStep(actions, '$.actions', visit);
    customs.forEach((custom, i) => eachStep(custom.actions, `$.customSteps[${i}].actions`, visit));
    return [...warnings];
}

module.exports = { checkReferences, checkContextNames, eachStep, inputsOf, argsOf };
