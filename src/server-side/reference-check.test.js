'use strict';

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { checkReferences, checkContextNames } = require('./reference-check');
const { checkWorkflowSteps } = require('./step-check');

const set = (key, value = 'x') => ({ type: 'setVar', key, value });
const call = (customStepId, argsJson = {}, more = {}) => ({ type: 'runCustomStep', customStepId, argsJson, ...more });
const custom = (id, actions, inputs = [], more = {}) => ({ id, inputs, actions, ...more });
const check = (actions, customSteps = [], vars = []) => checkReferences({ actions, customSteps, vars });
const clean = { errors: [], warnings: [] };

describe('calls to custom steps', () => {
    const open = custom('open', [{ type: 'click', selector: '{var:button}' }], [{ name: 'button', required: true }]);

    test('a required input has to be given', () => {
        assert.deepEqual(check([call('open', { button: '#a' })], [open]), clean);
        assert.deepEqual(check([call('open', '{"button":"#a"}')], [open]), clean);
        assert.deepEqual(check([call('open')], [open]).errors, ['$.actions[0].argsJson gives no "button", which the custom step "open" needs']);
        assert.deepEqual(check([call('open', {}, { disabled: true })], [open]).errors, []);
    });

    test('one with a default may be left out', () => {
        assert.deepEqual(check([call('open')], [custom('open', open.actions, [{ name: 'button', required: true, default: '#b' }])]), clean);
    });

    test('an input it does not have is a warning, unless its steps read it', () => {
        assert.deepEqual(check([call('open', { button: '#a', buton: '#b' })], [open]).warnings, ['$.actions[0].argsJson gives "buton", which the custom step "open" does not have']);
        assert.deepEqual(check([call('c', { name: 'x' })], [custom('c', [set('y', '{var:name}')])]), clean);
    });

    test('a circle is found however far round, and once', () => {
        const customs = [custom('a', [call('b')]), custom('b', [{ type: 'group', actions: [call('c')] }]), custom('c', [call('a')])];
        assert.deepEqual(check([call('a'), call('b')], customs).errors, ['$.customSteps[2].actions[0].customStepId goes round in a circle: a calls b calls c calls a']);
    });

    test('a custom step may call itself where the call allows it', () => {
        assert.deepEqual(check([call('a')], [custom('a', [call('a', {}, { allowRecursion: true })])]).errors, []);
        assert.equal(check([call('a')], [custom('a', [call('a')])]).errors.length, 1);
    });
});

describe('variables', () => {
    const missing = (name, at = '$.actions[0].value') => [`${at} reads {var:${name}}, which no step before it sets`];

    test('one no step sets is a warning, and one the run starts with is not', () => {
        assert.deepEqual(check([set('a', '{var:b}')]).warnings, missing('b'));
        assert.deepEqual(check([set('a', '{var:b}')], [], ['b']), clean);
        assert.deepEqual(checkReferences({ actions: [set('a', '{var:b}')] }), clean);
    });

    test('it has to be set before, and outside a group, a branch or a loop that keeps it', () => {
        assert.deepEqual(check([set('a', '{var:b}'), set('b')]).warnings, missing('b'));
        for (const type of ['group', 'if', 'switch', 'repeat', 'forEachElement']) {
            assert.deepEqual(check([{ type, actions: [set('b'), set('c', '{var:b}')] }, set('a', '{var:b}')]).warnings, missing('b', '$.actions[1].value'), type);
        }
        assert.deepEqual(check([{ type: 'mergedScan', actions: [set('b')] }, set('a', '{var:b}')]), clean);
    });

    test('a Repeat has its own, and its items are read through item', () => {
        const repeat = (value) => [{ type: 'repeat', itemsText: '{"size":"mobile"}', actions: [set('a', value)] }];
        assert.deepEqual(check(repeat('{var:item.size} {var:value} {var:oneBased}')), clean);
        assert.match(check(repeat('{var:size}')).warnings[0], /the Repeat's value is \{var:item\.size\}/);
    });

    test('a custom step reads its inputs and what its caller has, and leaves what it sets', () => {
        const steps = [custom('c', [set('made', '{var:given}{var:around}')], ['given'])];
        assert.deepEqual(check([set('around'), call('c', { given: '1' }), set('a', '{var:made}')], steps), clean);
        assert.deepEqual(check([call('c', { given: '1' })], steps).warnings, missing('around', '$.customSteps[0].actions[0].value'));
    });

    test('the steps a call gives for a place read the custom step\'s inputs', () => {
        const steps = [custom('c', [{ type: 'slot', slot: 'after' }], ['user'], { slots: ['after'] })];
        const given = (value) => [call('c', { user: 'ana' }, { slots: [{ type: 'slotSteps', slot: 'after', actions: [set('a', value)] }] })];
        assert.deepEqual(check(given('{var:user}'), steps), clean);
        assert.deepEqual(check(given('{var:nobody}'), steps).warnings, missing('nobody', '$.actions[0].slots[0].actions[0].value'));
    });
});

test('a value still to be given is an error that says which', () => {
    const steps = [{ type: 'click', selector: '{ask:The button that opens the menu}' }];
    assert.deepEqual(checkWorkflowSteps({ actions: steps, customSteps: [], wording: 'steps' }).errors, ['Step 1 - Click, Element selector: still needs a value: The button that opens the menu']);
});

describe('the names of a Merged scan step\'s scans', () => {
    const scan = (label) => ({ type: 'a11yScan', label });
    const warn = (actions, customSteps = []) => checkContextNames({ actions: [{ type: 'mergedScan', label: 'Page', actions }], customSteps });
    const says = (name) => [`$.actions[0] has several scans named "${name}": give each its own label, as a failure says by it which contexts it is in`];

    test('two of one name are a warning, in a loop or from a custom step too', () => {
        assert.deepEqual(warn([scan('Light'), scan('Dark')]), []);
        assert.deepEqual(warn([scan('Light'), { type: 'group', actions: [scan('Light')] }]), says('Light'));
        assert.deepEqual(warn([{ type: 'forEachElement', actions: [scan('Menu open')] }]), says('Menu open'));
        const steps = [custom('open', [scan('Menu {var:which}')], [{ name: 'which' }])];
        assert.deepEqual(warn([call('open', { which: 'A' }), call('open', { which: 'A' })], steps), says('Menu A'));
        assert.deepEqual(warn([call('open', { which: 'A' }), call('open', { which: 'B' })], steps), []);
        assert.deepEqual(checkWorkflowSteps({ actions: [{ type: 'mergedScan', actions: [scan('Light'), scan('Light')] }], customSteps: [] }).warnings, says('Light'));
    });

    test('ones that only the run tells apart, that no run has both of, or that are off are not', () => {
        assert.deepEqual(warn([{ type: 'repeat', itemsText: 'a\nb', actions: [scan('Tab {var:item}')] }]), []);
        assert.deepEqual(warn([scan(''), scan('')]), []);
        assert.deepEqual(warn([{ type: 'if', actions: [scan('Menu')], elseActions: [scan('Menu')] }]), []);
        assert.deepEqual(warn([scan('Menu'), { ...scan('Menu'), disabled: true }]), []);
        assert.deepEqual(checkContextNames({ actions: [scan('A'), scan('A')] }), []);
    });
});
