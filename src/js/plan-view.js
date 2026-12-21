'use strict';

// A plan of what to fix (shared/plan.js), in the main area in place of the
// section's content, as a roadmap or a list of issues: read, edited, taken out
// of, and downloaded. Edits are kept in the plan given, with the names of the
// fields changed in each item's `edited`.

import {createEl as el} from './a11y-ui.utils.js';
import {downloadBlob} from './export.js';

const FIELDS = {title: 'Title', why: 'Why', fix: 'Fix', doneWhen: 'Done when'};
const KINDS = {roadmap: 'Roadmap', issues: 'List of issues'};
const shared = () => globalThis.A11Y_PLAN;

let shown = null;

const button = (text, run, more = {}) => {
    const node = el('button', {type: 'button', className: 'secondary-button', textContent: text, ...more});
    node.addEventListener('click', run);
    return node;
};

export const planIsOpen = (plan) => !!shown && shown.plan === plan;

/** Opens a saved plan from a file the reader picks: the plan, or null when none is picked. */
export async function pickPlanFile() {
    const input = el('input', {type: 'file', accept: '.json,application/json'});
    const file = await new Promise((resolve) => {
        input.addEventListener('change', () => resolve(input.files[0]));
        input.addEventListener('cancel', () => resolve(null));
        input.click();
    });
    if (!file) return null;
    let doc;
    try { doc = JSON.parse(await file.text()); } catch { doc = null; }
    return shared().checkPlan(doc);
}

export function closePlan({focus = true} = {}) {
    if (!shown) return;
    shown.root.remove();
    document.documentElement.classList.remove('has-plan');
    const {returnTo} = shown;
    shown = null;
    if (focus) (returnTo?.isConnected && returnTo.getClientRects().length ? returnTo : document.querySelector('.chat-button'))?.focus();
}

/**
 * `digest` is the report or comparison in view, which says what became of
 * the plan's failures when the plan is from another; `show(finding)` goes to
 * one, and says whether it did.
 */
export function openPlan(plan, {digest, show}) {
    closePlan({focus: false});
    const root = el('section', {className: 'plan-view', 'aria-labelledby': 'plan-title'});
    shown = {plan, digest, show, root, kind: 'roadmap', editing: null, returnTo: document.activeElement};
    document.querySelector('main').prepend(root);
    document.documentElement.classList.add('has-plan');
    draw();
    root.querySelector('#plan-title').focus();
    root.scrollIntoView({block: 'start'});
}

/** The open plan's new version, in its place. */
export function refreshPlan(plan) {
    if (!shown) return;
    shown.plan = plan;
    shown.editing = null;
    draw();
}

/** The state of each item, when the plan is from another report than the one in view. */
function statesOf({plan, digest}) {
    if (digest.kind !== 'comparison' && digest.date === plan.report.date && digest.url === plan.report.url) return {};
    return Object.fromEntries(plan.items.map((item) => [item.id, shared().stateText(shared().stateOf(item.findings, digest))]));
}

const fileName = (plan, end) => `${plan.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'plan'}${end}`;

function downloads() {
    const {plan} = shown;
    const save = (type, end, make) => () => {
        downloadBlob(new Blob([make()], {type}), fileName(plan, end));
        say('Downloaded');
    };
    return el('div', {className: 'plan-view__row', role: 'group', 'aria-label': 'Download'}, [
        el('span', {textContent: 'Download:', 'aria-hidden': 'true'}),
        button('Markdown', save('text/markdown', `.${shown.kind}.md`, () => shared().planMarkdown(plan, shown.kind, statesOf(shown)))),
        button('HTML', save('text/html', `.${shown.kind}.html`, () => shared().planHtml(plan, shown.kind, statesOf(shown)))),
        button('Issues as JSON', save('application/json', '.issues.json', () => JSON.stringify(shared().planIssues(plan), null, 2))),
        button('The plan, to open later', save('application/json', '.a11y-plan.json', () => JSON.stringify(plan, null, 2))),
    ]);
}

function say(text) {
    shown.root.querySelector('[role="status"]').textContent = text;
}

/** Draws the plan again and puts the focus on what `selector` finds in it. */
function redraw(selector, text = '') {
    draw();
    (shown.root.querySelector(selector) || shown.root.querySelector('#plan-title')).focus();
    say(text);
}

const at = (item, what) => `[data-item="${CSS.escape(item.id)}"] ${what}`;

function editForm(item) {
    const id = (key) => `plan-${item.id}-${key}`;
    const inputs = Object.fromEntries(Object.entries(FIELDS).map(([key]) => {
        const input = key === 'title' ? el('input', {type: 'text', id: id(key)}) : el('textarea', {id: id(key), rows: 3});
        input.value = item[key];
        return [key, input];
    }));
    const phase = el('select', {id: id('phase')}, Object.entries(shared().PHASES).map(([value, name]) => el('option', {value, textContent: name})));
    phase.value = item.phase;
    const form = el('form', {className: 'plan-edit', 'aria-label': `Edit ${item.title}`}, [
        ...Object.entries(FIELDS).flatMap(([key, name]) => [el('label', {for: id(key), textContent: name}), inputs[key]]),
        el('label', {for: id('phase'), textContent: 'Phase'}), phase,
        el('div', {className: 'plan-view__row'}, [
            el('button', {type: 'submit', textContent: 'Save'}),
            button('Cancel', () => { shown.editing = null; redraw(at(item, '.plan-item__edit')); }),
        ]),
    ]);
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const next = {...Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value.trim() || item[key]])), phase: phase.value};
        item.edited = [...new Set([...(item.edited || []), ...Object.keys(next).filter((key) => next[key] !== item[key])])];
        Object.assign(item, next);
        shown.editing = null;
        redraw(at(item, '.plan-item__edit'), 'Saved');
    });
    return form;
}

function findingsOf(item) {
    return el('details', {}, [
        el('summary', {textContent: `${item.findings.length} ${item.findings.length === 1 ? 'failure' : 'failures'}`}),
        el('ul', {className: 'plan-findings'}, item.findings.map((f) => el('li', {}, [
            button(f.element || 'The page', async () => {
                const {show, digest} = shown;
                const known = digest.findings.find((x) => x.id === f.id);
                if (!known) { say('This failure is not in the report in view.'); return; }
                closePlan({focus: false});
                await show(known);
            }, {className: 'link-button', title: 'Go to this finding'}),
            el('p', {textContent: `On ${f.page}. ${f.what}`}),
        ]))),
    ]);
}

function card(item, state) {
    const {plan, kind} = shown;
    const box = el('article', {className: 'plan-item', dataset: {item: item.id}, 'aria-label': item.title});
    if (shown.editing === item.id) { box.append(editForm(item)); return box; }
    box.append(el('h4', {textContent: item.title}));
    if (state) box.append(el('p', {className: 'plan-item__state', textContent: state}));
    const row = (name, value) => el('p', {}, [el('strong', {textContent: `${name}: `}), value]);
    if (kind === 'roadmap') box.append(el('p', {textContent: item.why}));
    else {
        box.append(row('Why', item.why), row('Fix', item.fix), row('Done when', item.doneWhen));
        const affects = [...new Set(item.findings.map((f) => f.affects).filter(Boolean))];
        if (affects.length) box.append(row('Who it affects', affects.join(' ')));
        const standards = [...new Set(item.findings.flatMap((f) => f.standards))];
        if (standards.length) box.append(row('Criteria', standards.join(', ')));
    }
    box.append(el('p', {className: 'plan-item__facts', textContent: shared().clears(item)}));
    for (const [key, value] of Object.entries(item.suggested || {})) {
        box.append(el('div', {className: 'plan-suggested'}, [
            el('p', {}, [el('strong', {textContent: `Suggested instead of your ${(FIELDS[key] || 'phase').toLowerCase()}: `}), shared().PHASES[value] || value]),
            el('div', {className: 'plan-view__row'}, [
                button('Use it', () => { item[key] = value; delete item.suggested[key]; redraw(at(item, '.plan-item__edit'), 'Changed'); }),
                button('Keep mine', () => { delete item.suggested[key]; redraw(at(item, '.plan-item__edit'), 'Kept'); }),
            ]),
        ]));
    }
    if (kind === 'issues') box.append(findingsOf(item));
    box.append(el('div', {className: 'plan-view__row'}, [
        button('Edit', () => { shown.editing = item.id; redraw(at(item, 'input')); }, {className: 'secondary-button plan-item__edit', 'aria-label': `Edit ${item.title}`}),
        button('Take out', () => {
            const place = plan.items.indexOf(item);
            plan.items.splice(place, 1);
            plan.removed = [...(plan.removed || []), item.id];
            plan.notPlaced.push(...item.findings);
            shown.undo = () => {
                plan.items.splice(place, 0, item);
                plan.removed = plan.removed.filter((id) => id !== item.id);
                plan.notPlaced = plan.notPlaced.filter((f) => !item.findings.includes(f));
                shown.undo = null;
                redraw(at(item, '.plan-item__edit'), 'Put back');
            };
            redraw('.plan-view__undo', `Taken out: ${item.title}`);
        }, {'aria-label': `Take out ${item.title}`}),
    ]));
    return box;
}

function draw() {
    const {root, plan, kind} = shown;
    const states = statesOf(shown);
    const sections = Object.entries(shared().PHASES).map(([phase, name]) => {
        const items = plan.items.filter((item) => item.phase === phase);
        return items.length ? el('section', {className: 'plan-phase'}, [el('h3', {textContent: name}), ...items.map((item) => card(item, states[item.id]))]) : null;
    });
    const others = [...plan.leftOut.map(({why, findings}) => [why, findings]), ...(plan.notPlaced.length ? [['in no item', plan.notPlaced]] : [])];
    root.replaceChildren(
        el('div', {className: 'plan-view__head'}, [
            el('h2', {id: 'plan-title', tabIndex: -1, textContent: plan.title}),
            button('Close the plan', () => closePlan()),
        ]),
        el('p', {className: 'plan-item__facts', textContent: `From the report ${[plan.report.title, plan.report.url, (plan.report.date || '').slice(0, 10)].filter(Boolean).join(', ')}`}),
        el('p', {textContent: plan.summary}),
        el('div', {className: 'plan-view__bar'}, [
            el('div', {className: 'plan-view__row', role: 'group', 'aria-label': 'Show as'}, Object.entries(KINDS).map(([value, name]) => button(name, () => {
                shown.kind = value;
                redraw(`[data-kind="${value}"]`, name);
            }, {dataset: {kind: value}, 'aria-pressed': String(kind === value)}))),
            downloads(),
        ]),
        ...(shown.undo ? [el('p', {className: 'plan-view__row'}, ['An item was taken out. ', button('Undo', shown.undo, {className: 'secondary-button plan-view__undo'})])] : []),
        ...sections.filter(Boolean),
        ...(others.length ? [el('section', {className: 'plan-phase'}, [el('h3', {textContent: 'Not in the plan'}), el('ul', {}, others.map(([why, findings]) => el('li', {textContent: `${findings.length} ${findings.length === 1 ? 'failure' : 'failures'}: ${why}`})))])] : []),
        el('div', {className: 'visually-hidden', role: 'status'}),
    );
}

document.addEventListener('a11ylab:modechange', () => closePlan({focus: false}));
