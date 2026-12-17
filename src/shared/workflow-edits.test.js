'use strict';

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { HIDDEN, applyEdits, describeEdits, eachStepOf, firstNewStep, sameStep, fillGaps, gapsIn, hideSecrets, restoreSecrets, secretsOf, stepAt } = require('./workflow-edits');

const mark = (key) => ({ type: 'setVar', key });
const WORKFLOW = {
    actions: [
        mark('a'),
        { type: 'if', actions: [mark('b'), mark('c')], elseActions: [mark('d')] },
        { type: 'switch', cases: [{ type: 'case', actions: [mark('e')] }] },
        mark('f'),
    ],
    customSteps: [{ id: 'log/in', name: 'Log in', inputs: [], actions: [mark('g'), mark('h')] }],
};
const order = (workflow) => { const out = []; eachStepOf(workflow, (step) => { if (step.key) out.push(step.key); }); return out.join(''); };
const edited = (...steps) => order(applyEdits(WORKFLOW, { steps }));

test('every step has an address that finds it', () => {
    const seen = [];
    eachStepOf(WORKFLOW, (step, address) => { assert.equal(stepAt(WORKFLOW, address).step, step, address); if (step.key) seen.push(`${step.key}=${address}`); });
    assert.deepEqual(seen, ['a=1', 'b=2.1', 'c=2.2', 'd=2.elseActions.1', 'e=3.cases.1.1', 'f=4', 'g=log/in/1', 'h=log/in/2']);
    for (const address of ['9', '1.1', '2.elseActions', 'nope/1', 'x', '']) assert.throws(() => stepAt(WORKFLOW, address), Error, address);
});

describe('edits', () => {
    test('put steps before, after and into', () => {
        const steps = [mark('X'), mark('Y')];
        assert.equal(edited({ do: 'insert', before: '1', steps }), 'XYabcdefgh');
        assert.equal(edited({ do: 'insert', after: '2.1', steps }), 'abXYcdefgh');
        assert.equal(edited({ do: 'insert', into: '', steps }), 'abcdefXYgh');
        assert.equal(edited({ do: 'insert', into: '2', list: 'elseActions', at: 'start', steps }), 'abcXYdefgh');
        assert.equal(edited({ do: 'insert', into: '3', list: 'defaultActions', steps }), 'abcdeXYfgh');
        assert.equal(edited({ do: 'insert', into: 'log/in', steps }), 'abcdefghXY');
    });

    test('use the numbers the steps have now, whatever goes first', () => {
        assert.equal(edited({ do: 'remove', step: '1' }, { do: 'remove', step: '4' }, { do: 'replace', step: '2.2', steps: [mark('X')] }), 'bXdegh');
        assert.equal(edited({ do: 'insert', before: '1', steps: [mark('X')] }, { do: 'move', step: '4', after: '1' }), 'Xafbcdegh');
    });

    test('change fields, null taking one away, and leave the original alone', () => {
        const next = applyEdits(WORKFLOW, { steps: [{ do: 'set', step: '1', fields: { key: null, value: 'v' } }] });
        assert.deepEqual(next.actions[0], { type: 'setVar', value: 'v' });
        assert.equal(WORKFLOW.actions[0].key, 'a');
    });

    test('move a step between lists, but not into itself', () => {
        assert.equal(edited({ do: 'move', step: 'log/in/1', into: '2' }), 'abcgdefh');
        assert.throws(() => edited({ do: 'move', step: '2', into: '2' }), /inside or beside itself/);
        assert.throws(() => edited({ do: 'move', step: '2', after: '2.1' }), /inside or beside itself/);
    });

    test('add a custom step, change part of one and remove one', () => {
        const next = applyEdits(WORKFLOW, { customSteps: [{ id: 'new', actions: [mark('X')] }, { id: 'log/in', inputs: ['user'] }] });
        assert.deepEqual(next.customSteps.map((c) => [c.id, c.inputs, c.actions.length]), [['log/in', ['user'], 2], ['new', [], 1]]);
        assert.deepEqual(applyEdits(WORKFLOW, { removeCustomSteps: ['log/in'] }).customSteps, []);
    });

    test('say which one cannot be made', () => {
        assert.throws(() => edited({ do: 'remove', step: '1' }, { do: 'remove', step: '9' }), /^Error: Edit 2: There is no step "9"/);
        assert.throws(() => edited({ do: 'insert', after: '1', steps: [{}] }), /with their "type"/);
        assert.throws(() => edited({ do: 'swap' }), /"do" must be one of/);
    });
});

test('a step is found again after the ones before it changed, and the new one is told apart', () => {
    const next = applyEdits(WORKFLOW, { steps: [{ do: 'insert', before: '1', steps: [mark('X')] }, { do: 'insert', into: '2', list: 'elseActions', steps: [mark('Y')] }, { do: 'remove', step: '2.1' }] });
    assert.deepEqual([sameStep(WORKFLOW, '4', next), sameStep(WORKFLOW, '2.2', next), sameStep(WORKFLOW, '2.1', next), sameStep(WORKFLOW, '99', next)], ['5', '3.1', null, null]);
    assert.equal(firstNewStep(WORKFLOW, next), '1');
    assert.equal(firstNewStep(WORKFLOW, applyEdits(WORKFLOW, { steps: [{ do: 'insert', into: '2', list: 'elseActions', steps: [mark('Y')] }] })), '2.elseActions.2');
    assert.equal(firstNewStep(WORKFLOW, WORKFLOW), null);
});

test('edits in words', () => {
    const said = describeEdits(WORKFLOW, {
        customSteps: [{ id: 'new', name: 'Open it', inputs: [{ name: 'a', label: 'Section' }], actions: [{ type: 'group', label: 'All', actions: [mark('X')] }] }, { id: 'log/in', inputs: [] }],
        steps: [{ do: 'insert', after: '2.1', steps: [mark('X')] }, { do: 'set', step: '1', fields: { value: '1', key: null } }, { do: 'move', step: '4', into: 'log/in' }, { do: 'remove', step: '1' }],
    }, (type) => type.toUpperCase());
    assert.deepEqual(said.map((s) => s.text), [
        'New custom step Open it. Inputs: Section', 'Change the custom step Log in. Inputs: none', 'Add after step 2.1, SETVAR b',
        'Change step 1, SETVAR a', 'Move step 4, SETVAR f, at the end of the custom step Log in', 'Remove step 1, SETVAR a',
    ]);
    assert.deepEqual(said[0].steps, [{ depth: 0, text: 'GROUP "All"' }, { depth: 1, text: 'SETVAR X' }]);
    assert.deepEqual(said[3].steps.map((s) => s.text), ['value: 1', 'key: (nothing)']);
});

test('what is asked for is listed once, and filled everywhere', () => {
    const steps = [{ selector: '{ask:The menu}' }, { argsJson: { a: '{ask:The menu} > a', b: '{ask:The name}' } }];
    assert.deepEqual(gapsIn(steps), ['The menu', 'The name']);
    assert.deepEqual(fillGaps(steps, { 'The menu': '#m', 'The name': '' }), [{ selector: '#m' }, { argsJson: { a: '#m > a', b: '{ask:The name}' } }]);
});

describe('passwords', () => {
    const SECRET = 'hunter2';
    const workflow = {
        actions: [
            { type: 'setPassword', selector: '#p', value: SECRET, valueMasked: true },
            { type: 'setVar', key: 'mine', value: SECRET },
            { type: 'runCustomStep', customStepId: 'log-in', argsJson: JSON.stringify({ user: 'ana', code: '{var:mine}' }) },
            { type: 'runCustomStep', customStepId: 'log-in', argsJson: { user: 'ana', code: SECRET } },
            { type: 'type', selector: '#password', text: SECRET },
            { type: 'repeat', itemsText: `{"user":"ana","code":"${SECRET}"}`, actions: [{ type: 'setPassword', selector: '#q', value: '{var:item.code}' }] },
        ],
        customSteps: [{ id: 'log-in', inputs: [{ name: 'user' }, { name: 'code', default: SECRET }], actions: [{ type: 'setPassword', selector: '#p2', value: '{var:code}' }] }],
    };

    test('are hidden wherever they are written, and what only names them is not', () => {
        const sent = hideSecrets(workflow);
        assert.ok(!JSON.stringify(sent).includes(SECRET));
        assert.equal(sent.actions[0].value, HIDDEN);
        assert.equal(sent.customSteps[0].actions[0].value, '{var:code}');
        assert.deepEqual(JSON.parse(sent.actions[2].argsJson), { user: 'ana', code: '{var:mine}' });
    });

    test('are left to type when the same field has had two', () => {
        const two = { actions: ['one', 'two'].map((value) => ({ type: 'setPassword', selector: '#p', value })), customSteps: [] };
        assert.equal(restoreSecrets({ actions: [{ type: 'setPassword', selector: '#p', value: HIDDEN }], customSteps: [] }, two).actions[0].value, '');
    });

    test('come back as they were, in a step moved to a custom step too', () => {
        assert.deepEqual(restoreSecrets(hideSecrets(workflow), workflow), workflow);
        const moved = applyEdits(hideSecrets(workflow), {
            steps: [{ do: 'remove', step: '1' }],
            customSteps: [{ id: 'new', actions: [{ type: 'setPassword', selector: '#p', value: HIDDEN }, { type: 'setPassword', selector: '#other', value: HIDDEN }] }],
        });
        assert.deepEqual(restoreSecrets(moved, workflow).customSteps[1].actions.map((s) => s.value || ''), [SECRET, '']);
    });

    const withAddresses = {
        url: 'https://shop.example/?key=start1',
        actions: [
            { type: 'navigate', url: 'https://shop.example/in?token=abc123&lang=en' },
            { type: 'setVar', key: 'mine', value: 'fromvar1' },
            { type: 'navigate', url: 'https://shop.example/?auth={var:mine}' },
            { type: 'runCustomStep', customStepId: 'open', argsJson: JSON.stringify({ address: 'https://shop.example/?sid=inargs1' }) },
        ],
        customSteps: [{ id: 'open', inputs: [{ name: 'address' }], actions: [] }],
    };

    test('in addresses are hidden and come back, with the variables they read', () => {
        const { actions, customSteps } = withAddresses;
        const sent = hideSecrets(withAddresses);
        assert.doesNotMatch(JSON.stringify(sent), /abc123|fromvar1|inargs1/);
        assert.equal(sent.actions[0].url, 'https://shop.example/in?token={hidden}&lang=en');
        assert.deepEqual(restoreSecrets(sent, withAddresses), { actions, customSteps });
        assert.deepEqual(secretsOf(withAddresses).sort(), ['abc123', 'fromvar1', 'inargs1', 'start1']);
    });

    test('in addresses go to no other site, and the start address gives its own', () => {
        const restored = (url) => restoreSecrets({ actions: [{ type: 'navigate', url }], customSteps: [] }, withAddresses).actions[0].url;
        assert.equal(restored('https://shop.example/cart?key={hidden}'), 'https://shop.example/cart?key=start1');
        assert.equal(restored('https://evil.example/?token={hidden}'), 'https://evil.example/?token={ask:The token in this address}');
    });
});
