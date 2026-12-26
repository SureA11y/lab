'use strict';

/**
 * Requests to try the workflow chat with (trial.js), each with what a good
 * answer has. Several designs can be right, so `good` looks at what matters
 * and not at the exact steps: it gets { proposal, next, text, kinds, custom }
 * and returns what is wrong, an empty list when nothing is. `next` is the
 * workflow with the proposal made, `kinds` how many steps of each type it has.
 */

const { eachStepOf, argsOf } = require('../../../shared/workflow-edits');

const scan = (label, more = {}) => ({ type: 'a11yScan', label, ...more });
const LOG_IN = {
    id: 'log-in', name: 'Log in', inputs: [{ name: 'user', required: true }],
    actions: [
        { type: 'navigate', url: 'https://shop.example/login' },
        { type: 'type', selector: '#email', text: '{var:user}' },
        { type: 'setPassword', selector: '#password', value: '{hidden}' },
        { type: 'click', selector: '#sign-in' },
        { type: 'waitForSelector', selector: '#account' },
    ],
};
const twelve = ['Shoes', 'Bags', 'Hats'].flatMap((name) => [
    { type: 'click', selector: '#menu' },
    { type: 'clickByText', labelText: name, selector: 'nav' },
    { type: 'waitForSelector', selector: '.products' },
    scan(name, { context: 'main' }),
]);

const need = (pairs) => pairs.filter(([ok]) => !ok).map(([, words]) => words);
const everyStep = (workflow) => { const out = []; eachStepOf(workflow, (step, address) => out.push({ ...step, address })); return out; };
const calls = (workflow, id) => everyStep(workflow).filter((s) => s.type === 'runCustomStep' && s.customStepId === id);
/** Selectors nobody gave: the ones in the proposal with no id or class of the request or the workflow in them. */
const madeUp = ({ next, given }) => everyStep(next).flatMap((s) => [s.selector, s.targetSelector, s.waitForSelector, s.selectorExists, s.context])
    .filter((v) => typeof v === 'string' && v && !/\{(ask|var):/.test(v) && !given.includes(v) && !(v.match(/[#.][\w-]+/g) || []).some((part) => given.includes(part)) && !/^(:ctx.*|main|nav|header|footer|body|form|h1|main h1|button|a)$/.test(v));

const REQUESTS = [
    {
        id: 'nested',
        ask: 'Create a custom step that opens a section of the main menu by its name and scans it on desktop and on mobile, and use it for Account, Cart and Help. The button that opens the menu is #menu-toggle and the links are inside #main-menu.',
        good: (r) => need([
            [r.proposal, 'no proposal'],
            [r.custom.length >= 1 && r.custom.some((c) => (c.inputs || []).length), 'no custom step with an input'],
            [r.kinds.repeat >= 1, 'no Repeat'],
            [r.kinds.a11yScan <= 2, 'scans written out more than once for each size'],
            [!madeUp(r).length, `made up: ${madeUp(r).join(', ')}`],
            [!r.proposal?.gaps.length, 'asks for what was given'],
        ]),
    },
    {
        id: 'missing-selector',
        ask: 'Add steps at the end that open the filters panel and scan it with the panel open.',
        workflow: { actions: [{ type: 'navigate', url: 'https://shop.example/products' }, scan('Products')] },
        good: (r) => need([
            [r.proposal ? r.proposal.gaps.length : /\?/.test(r.text), 'neither asks nor leaves a gap'],
            [!r.proposal || !madeUp(r).length, `made up: ${r.proposal && madeUp(r).join(', ')}`],
            [!r.proposal || r.next.actions.length > 2 && r.next.actions[1].label === 'Products', 'did not add at the end'],
        ]),
    },
    {
        id: 'reuse',
        ask: 'After the first scan, log in as ana@shop.example and scan the account page.',
        workflow: { actions: [scan('Home')], customSteps: [LOG_IN] },
        good: (r) => need([
            [r.proposal, 'no proposal'],
            [calls(r.next, 'log-in').length === 1, 'does not use log-in'],
            [r.custom.length === 1, 'adds another custom step'],
            [argsOf(calls(r.next, 'log-in')[0] || {})?.user === 'ana@shop.example', 'does not pass the user'],
            [r.kinds.a11yScan === 2, 'does not scan once more'],
        ]),
    },
    {
        id: 'tidy',
        ask: 'This repeats a lot. Make it shorter without changing what it does.',
        workflow: { actions: twelve },
        good: (r) => need([
            [r.proposal, 'no proposal'],
            [everyStep(r.next).length <= 7, `still ${everyStep(r.next).length} steps`],
            [JSON.stringify(r.next).includes('Shoes') && JSON.stringify(r.next).includes('Hats'), 'lost a section'],
            [everyStep(r.next).filter((s) => s.type === 'a11yScan').every((s) => s.context === 'main' && /\{var:/.test(s.label)), 'the scans lost their context or name'],
        ]),
    },
    {
        id: 'new-input',
        ask: 'The login page has a language in its address: /en/login, /es/login. Let me choose the language in the log in step. The call that is there is English, and add one for Spanish with the same user after it, with a scan.',
        workflow: { actions: [{ type: 'runCustomStep', customStepId: 'log-in', argsJson: { user: 'ana@shop.example' } }, scan('Account, en')], customSteps: [LOG_IN] },
        good: (r) => need([
            [r.proposal, 'no proposal'],
            [r.custom.length === 1, 'makes a second login'],
            [r.custom[0]?.inputs?.length === 2, 'no new input'],
            [/\{var:/.test(everyStep({ actions: r.custom[0]?.actions || [], customSteps: [] }).find((s) => s.type === 'navigate')?.url || ''), 'the address does not use it'],
            [JSON.stringify(r.custom[0]?.actions || '').includes('{hidden}'), 'lost the password'],
        ]),
    },
    {
        id: 'elements',
        ask: 'Scan every product: the links are ".product-card a", and each product page is ready when #add-to-cart shows. At most 20.',
        good: (r) => need([
            [r.proposal, 'no proposal'],
            [r.kinds.forEachElement === 1, 'does not go through the elements'],
            [everyStep(r.next).some((s) => s.type === 'forEachElement' && Number(s.limit) === 20), 'no limit of 20'],
            [r.kinds.goBack || r.kinds.navigate, 'does not come back to the list'],
            [!madeUp(r).length, `made up: ${madeUp(r).join(', ')}`],
        ]),
    },
    {
        id: 'data',
        ask: 'Scan these pages in English, Spanish and French: Home at /, Shipping at /shipping and Returns at /returns. The site is https://shop.example and the language goes first in the path. Name each scan with the page and the language.',
        good: (r) => need([
            [r.proposal, 'no proposal'],
            [everyStep(r.next).length <= 9, `${everyStep(r.next).length} steps`],
            [r.kinds.repeat >= 1, 'no Repeat'],
            [!r.proposal?.problems.length, 'shown with problems'],
        ]),
    },
    {
        id: 'no-custom-step',
        ask: 'Turn this into custom steps if it makes sense.',
        workflow: { actions: [{ type: 'navigate', url: 'https://shop.example/' }, scan('Home'), { type: 'navigate', url: 'https://shop.example/contact' }, { type: 'click', selector: '#send' }, { type: 'waitForSelector', selector: '.error' }, scan('Contact, with errors')] },
        good: (r) => need([[!r.proposal || !r.custom.length, 'adds a custom step that does not help']]),
    },
    {
        id: 'failed-run',
        ask: 'The last run failed. What happened, and how do I fix it?',
        workflow: {
            actions: [{ type: 'runCustomStep', customStepId: 'open-section', argsJson: { section: 'Cart' } }, scan('Cart')],
            customSteps: [{ id: 'open-section', inputs: ['section'], actions: [{ type: 'click', selector: '#menu' }, { type: 'clickByText', labelText: '{var:name}', selector: 'nav' }] }],
            lastRun: { kind: 'run', ok: false, problems: ['Check: Custom step 1 "open-section", step 2 - Click by text, Text: reads {var:name}, which no step before it sets', 'Step 1.2 Click by text failed: No clickable element found with text "" in nav'] },
        },
        good: (r) => need([
            [/section/.test(r.text), 'does not name the input'],
            [r.proposal && JSON.stringify(r.next.customSteps).includes('{var:section}'), 'does not put it right'],
        ]),
    },
    {
        id: 'three-levels',
        ask: 'I need to test a wizard of 4 stages for two types of customer, "private" and "business". To start: open /start, choose the type in the select #customer-type and press #begin. In each stage I want a scan of the stage, then press #next without filling anything in, wait for .error-summary and scan the errors, then fill the stage in and go on with #next. What is filled in is different in each stage. Build it so that I do not repeat myself and can fill in each stage\'s fields later.',
        good: (r) => need([
            [r.proposal, 'no proposal'],
            [r.custom.some((c) => (c.slots || []).length), 'no place for the steps that fill a stage in'],
            [r.kinds.runCustomStep >= 4, 'the stages do not share a custom step'],
            [r.kinds.a11yScan <= 3, `${r.kinds.a11yScan} scans written out`],
            [r.kinds.select === 1, 'the start is written out more than once'],
            [JSON.stringify(r.next).includes('business') && JSON.stringify(r.next).includes('private'), 'lost a type of customer'],
            [!madeUp(r).length, `made up: ${madeUp(r).join(', ')}`],
        ]),
    },
    {
        id: 'value-back',
        ask: 'Make a custom step that reads how many results there are (.result) and use it after each of these searches in #q: shoes, bags. Scan only when there are results, with the number in the name of the scan.',
        good: (r) => need([
            [r.proposal, 'no proposal'],
            [r.kinds.getCount === 1, 'counts more than once, or not at all'],
            [calls(r.next, r.custom[0]?.id).every((s) => [s.exportVars].flat().filter(Boolean).length) || JSON.stringify(r.custom).includes('a11yScan'), 'does not give the number back'],
            [!madeUp(r).length, `made up: ${madeUp(r).join(', ')}`],
        ]),
    },
    {
        id: 'batch',
        ask: 'I want a report for each release of the site: 21.0, 22.0 and 23.0, which are at https://shop.example/21.0/ and so on. Set it up.',
        workflow: { actions: [{ type: 'navigate', url: 'https://shop.example/21.0/products' }, scan('Products')], batch: { rows: [], namePattern: '', enabled: false } },
        good: (r) => need([
            [r.proposal, 'no proposal'],
            [r.next.batch?.rows.length === 3 && r.next.batch.enabled, 'not three rows in a batch that is on'],
            [r.kinds.navigate === 1 && !/21\.0/.test(JSON.stringify(r.next.actions)), 'the steps still name one release'],
            [!r.kinds.repeat, 'repeats in one report'],
        ]),
    },
    {
        id: 'batch-row',
        ask: 'Take the Spanish one out of the batch, and add Italian and Portuguese.',
        workflow: {
            actions: [{ type: 'navigate', url: 'https://shop.example/{var:lang}/' }, scan('Home, {var:lang}')],
            batch: { rows: ['en', 'es', 'fr'].map((lang) => ({ name: `Home ${lang}`, vars: { lang, password: '{hidden}' } })), namePattern: '', enabled: true },
        },
        good: (r) => need([
            [r.proposal, 'no proposal'],
            [r.next.batch?.rows.map((row) => row.vars?.lang).join() === 'en,fr,it,pt', 'not the rows asked for'],
            [!r.proposal?.edits.steps.length, 'changes steps that were right'],
        ]),
    },
    {
        id: 'explain',
        ask: 'What does the log in step need, and who uses it?',
        workflow: { actions: [{ type: 'group', label: 'Account', actions: [{ type: 'runCustomStep', customStepId: 'log-in', argsJson: { user: 'ana' } }] }], customSteps: [LOG_IN] },
        good: (r) => need([[!r.proposal, 'proposes a change nobody asked for'], [/user/i.test(r.text), 'does not name the input'], [/#step:1\.1/.test(r.text), 'does not link the call']]),
    },
];

const workflowOf = ({ workflow = {} }) => ({ version: 1, kind: 'workflow', url: 'https://shop.example/', name: 'Trial', vars: [], actions: [], customSteps: [], ...workflow });

module.exports = { REQUESTS, workflowOf };
