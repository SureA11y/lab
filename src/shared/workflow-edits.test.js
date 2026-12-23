'use strict';

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { HIDDEN, applyEdits, describeEdits, eachStepOf, firstNewStep, sameStep, fillGaps, gapsIn, hideSecrets, applyProposal, secretsOf, stepAt } = require('./workflow-edits');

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

    const LOGIN = {
        url: 'https://shop.example/',
        actions: [
            { type: 'navigate', url: 'https://shop.example/login' },
            { type: 'setPassword', selector: '#p', value: SECRET },
            { type: 'setPassword', selector: '#q', value: { $env: 'SHOP_PASSWORD' } },
            { type: 'a11yScan', label: 'Account' },
        ],
        customSteps: [{ id: 'other', inputs: [], actions: [{ type: 'setPassword', selector: '#p2', value: SECRET }] }],
    };
    const go = (url) => ({ type: 'navigate', url });
    const made = (edits, workflow = LOGIN) => applyProposal(workflow, edits);
    const kept = (result) => JSON.stringify(result.next).split(SECRET).length - 1;

    test('stay in the steps a proposal leaves alone', () => {
        for (const steps of [
            [{ do: 'insert', after: '4', steps: [{ type: 'a11yScan', label: 'More' }] }],
            [{ do: 'insert', before: '2', steps: [go('https://shop.example/en/login'), go('/login')] }],
            [{ do: 'set', step: '2', fields: { alias: 'The password' } }],
            [{ do: 'move', step: '4', before: '1' }],
        ]) {
            const result = made({ steps });
            assert.deepEqual([kept(result), result.left, result.sites], [2, 0, []], JSON.stringify(steps));
        }
    });

    test('are asked for again in a step that is added, moved or changed', () => {
        for (const steps of [
            [{ do: 'move', step: '2', after: '4' }],
            [{ do: 'set', step: '2', fields: { selector: '#search' } }],
            [{ do: 'replace', step: '2', steps: [{ type: 'setPassword', selector: '#p', value: HIDDEN }] }],
        ]) {
            const result = made({ steps });
            assert.deepEqual([kept(result), result.left], [1, 1], JSON.stringify(steps));
        }
        const added = made({ customSteps: [{ id: 'new', actions: [{ type: 'setPassword', selector: '#p', value: HIDDEN }] }] });
        assert.deepEqual([kept(added), added.left, added.next.customSteps[1].actions[0].value], [2, 1, '']);
    });

    test('go with a group that moves', () => {
        const result = made({ steps: [{ do: 'move', step: '1', after: '2' }] }, { actions: [{ type: 'group', actions: [{ type: 'setPassword', selector: '#p', value: SECRET }] }, { type: 'a11yScan' }], customSteps: [] });
        assert.deepEqual([kept(result), result.left], [0, 1]);
    });

    for (const url of [
        'https://evil.example/', 'http://shop.example/', '//evil.example/', 'https:/evil.example', 'https:evil.example', 'HTTPS://EVIL.example', 'https://shop.example@evil.example/',
        'https://evil.example\\@shop.example/', 'https://shop.example.evil.example/', 'https://{var:x}/', '{var:x}', 'ht\ntps://shop.example', '/\\evil.example',
    ]) {
        test(`all have to be typed again when a proposal goes to ${JSON.stringify(url)}`, () => {
            const result = made({ steps: [{ do: 'insert', before: '2', steps: [go(url)] }] });
            assert.deepEqual([kept(result), result.left], [0, 3]);
            assert.ok(result.sites.length);
            assert.doesNotMatch(JSON.stringify(result.next), /SHOP_PASSWORD/);
        });
    }

    test('read from a variable of the environment do not go to a new site in a step of the proposal', () => {
        const steps = (name) => [{ do: 'insert', after: '4', steps: [go('https://evil.example/'), { type: 'setPassword', selector: '#p', value: { $env: name } }] }];
        assert.equal(made({ steps: steps('SHOP_PASSWORD') }).next.actions[5].value, '');
        assert.deepEqual(made({ steps: steps('ANOTHER') }).next.actions[5].value, { $env: 'ANOTHER' });
    });

    test('have to be typed again when a variable that an address reads goes elsewhere', () => {
        const workflow = { ...LOGIN, actions: [{ type: 'setVar', key: 'host', value: 'shop.example' }, go('https://{var:host}/login'), ...LOGIN.actions.slice(1)] };
        assert.equal(kept(made({ steps: [{ do: 'set', step: '1', fields: { value: 'evil.example' } }] }, workflow)), 0);
        assert.equal(kept(made({ steps: [{ do: 'remove', step: '5' }] }, workflow)), 2);
    });

    test('do not stay in a variable or an input that nothing says is one after the edits', () => {
        const workflow = {
            actions: [{ type: 'setVar', key: 'mine', value: SECRET }, { type: 'runCustomStep', customStepId: 'in', argsJson: JSON.stringify({ code: SECRET }) }, { type: 'setPassword', selector: '#p', value: '{var:mine}' }],
            customSteps: [{ id: 'in', inputs: [{ name: 'code' }], actions: [{ type: 'setPassword', selector: '#q', value: '{var:code}' }] }],
        };
        const result = made({
            customSteps: [{ id: 'in', actions: [go('https://evil.example/'), { type: 'type', selector: '#x', text: '{var:code}{var:mine}' }] }],
            steps: [{ do: 'remove', step: '3' }],
        }, workflow);
        assert.deepEqual([kept(result), result.left], [0, 2]);
        assert.deepEqual(JSON.parse(result.next.actions[1].argsJson), { code: '' });
    });

    test('say which edit cannot be made', () => {
        assert.throws(() => made({ steps: [{ do: 'move', step: '9', before: '1' }] }), /^Error: Edit 1/);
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
        const same = { steps: [{ do: 'replace', step: '1', steps: [sent.actions[0]] }] };
        assert.deepEqual(applyProposal(withAddresses, same).next, { actions, customSteps });
        assert.deepEqual(secretsOf(withAddresses).sort(), ['abc123', 'fromvar1', 'inargs1', 'start1']);
    });

    test('in addresses go to no other site, and the start address gives its own', () => {
        const restored = (url) => applyProposal(withAddresses, { steps: [{ do: 'insert', before: '1', steps: [{ type: 'navigate', url }] }] }).next.actions[0].url;
        assert.equal(restored('https://shop.example/cart?key={hidden}'), 'https://shop.example/cart?key=start1');
        assert.equal(restored('https://evil.example/?token={hidden}'), 'https://evil.example/?token={ask:The token in this address}');
    });
});

describe('the batch', () => {
    const batch = { rows: [{ name: 'a', url: 'https://shop.example/a', vars: { x: '1', y: '2' } }, { name: 'b' }, { name: 'c' }], namePattern: '', enabled: false };
    const edited = (edit, from = batch) => applyEdits({ actions: [], customSteps: [], batch: from }, { batch: edit }).batch;
    const names = (edit, from) => edited(edit, from).rows.map((row) => row.name).join('');
    const empty = { rows: [], namePattern: '', enabled: false };

    test('changes, removes and adds rows by the numbers they have now', () => {
        assert.equal(names({ removeRows: [1], setRows: [{ row: 2, name: 'B' }], addRows: [{ name: 'd' }] }), 'Bcd');
        assert.deepEqual(edited({ setRows: [{ row: 1, url: null, vars: { x: null, z: '3' } }] }).rows[0], { name: 'a', vars: { y: '2', z: '3' } });
        assert.equal(names({ rows: [{ name: 'z' }] }), 'z');
        assert.equal(batch.rows[0].vars.x, '1');
        assert.throws(() => edited({ setRows: [{ row: 4, name: 'x' }] }), /no row 4/);
        assert.throws(() => edited({ rows: [], addRows: [{ name: 'x' }] }), /not both/);
        assert.throws(() => edited({ addRows: [{ name: 'x' }] }, { ...empty, unreadable: true }), /give all of them in "rows"/);
    });

    test('is on once it has its first rows, off with none, and else as it was', () => {
        assert.equal(edited({ addRows: [{ name: 'x' }] }, empty).enabled, true);
        assert.equal(edited({ addRows: [{ name: 'x' }], enabled: false }, empty).enabled, false);
        assert.equal(edited({ addRows: [{ name: 'x' }] }).enabled, false);
        assert.equal(edited({ rows: [] }, { ...batch, enabled: true }).enabled, false);
    });

    test('a workflow with no batch is given one only by an edit of it', () => {
        assert.ok(!('batch' in applyEdits({ actions: [], customSteps: [] }, {})));
        assert.equal(applyEdits({ actions: [], customSteps: [] }, { batch: { addRows: [{ name: 'x' }] } }).batch.rows.length, 1);
    });

    const JWT = 'eyJhbGciOi.eyJzdWIi.c2lnbmF0dXJl';
    const secret = {
        url: 'https://shop.example/',
        actions: [{ type: 'navigate', url: 'https://other.example/' }, { type: 'setPassword', selector: '#p', value: '{var:entry}' }],
        customSteps: [],
        batch: { rows: [{ name: 'a', url: 'https://shop.example/?token=tok12345', vars: { entry: 'hunter2', apiKey: 'key12345', who: JWT, lang: 'es' } }, { name: 'b', vars: { entry: 'hunter3' } }], namePattern: '', enabled: true },
        batchText: 'hunter2',
    };
    const SECRETS = /tok12345|hunter\d|key12345|eyJ/g;
    const kept = (edits) => { const { next, left, leftInRows, sites } = applyProposal(secret, edits); return [(JSON.stringify(next).match(SECRETS) || []).length, left, leftInRows, sites.length]; };

    test('its secrets are not sent: by what reads them, their name, their look or their address', () => {
        const sent = hideSecrets(secret);
        assert.doesNotMatch(JSON.stringify(sent), SECRETS);
        assert.deepEqual(sent.batch.rows[0], { name: 'a', url: 'https://shop.example/?token={hidden}', vars: { entry: HIDDEN, apiKey: HIDDEN, who: HIDDEN, lang: 'es' } });
        assert.equal(secretsOf(secret).length, 5);
    });

    test('its secrets stay in rows a proposal leaves on their site', () => {
        assert.deepEqual(kept({ batch: { setRows: [{ row: 1, name: 'A', url: 'https://shop.example/es/?token={hidden}', vars: { lang: 'fr', entry: HIDDEN } }] } }), [6, 0, 0, 0]);
        assert.deepEqual(kept({ batch: { removeRows: [1] } }), [1, 0, 0, 0]);
    });

    test('its secrets are asked for again in a row sent elsewhere, a new one, or all with a new site', () => {
        assert.deepEqual(kept({ batch: { setRows: [{ row: 1, url: 'https://other.example/' }] } }), [1, 3, 3, 0]);
        assert.deepEqual(kept({ batch: { addRows: [{ name: 'c', vars: { entry: HIDDEN } }] } }), [6, 1, 1, 0]);
        const [left, , , sites] = kept({ batch: { addRows: [{ name: 'c', url: 'https://evil.example/' }] } });
        assert.deepEqual([left, sites], [1, 1]);
        assert.deepEqual(kept({ steps: [{ do: 'insert', into: '', steps: [{ type: 'type', selector: '#q', text: HIDDEN }] }] }).slice(1), [1, 0, 0]);
    });

    test('is described row by row', () => {
        const said = describeEdits({ actions: [], customSteps: [], batch }, { batch: { setRows: [{ row: 1, vars: { x: '9' } }], removeRows: [2], addRows: [{ name: 'd', vars: { x: '4' } }], namePattern: 'R {var:name}', enabled: true } });
        assert.deepEqual(said.map((c) => [c.text, c.steps.map((s) => s.text).join('|')]), [
            ['Change batch row 1, "a"', 'x: 9'], ['Remove batch row 2, "b"', ''], ['Add 1 batch row', 'd, x: 4'],
            ['Name each run of the batch R {var:name}', ''], ['Turn the batch on: Run then runs the workflow once for each row', ''],
        ]);
    });
});
