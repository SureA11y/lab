'use strict';

const fs = require('fs');
const path = require('path');
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { ACTION_DEFINITIONS } = require('../../workflow/action-definitions');
const { checkWorkflowSteps } = require('../step-check');
const { carried, instructionsFor, promptFor } = require('./chat');
const { LAB_FOLDER, combine, readLabLibrary, readLibrary } = require('./library');
const { callTool } = require('./tool-server');
const { KNOWLEDGE, catalogueOf, checkWorkflow, workflowText } = require('./workflow-text');
const { workflowTools } = require('./workflow-tools');
const { REQUESTS, workflowOf } = require('./workflow/trial-requests');

const SKILLS = path.join(LAB_FOLDER, 'skills');
const none = readLibrary('/nonexistent');
const click = (selector) => ({ type: 'click', selector });
const workflow = (parts = {}) => ({
    version: 1, kind: 'workflow', name: 'Shop', url: 'https://example.com/', vars: ['country'],
    actions: [click('#a'), { type: 'group', label: 'Menu', actions: [{ type: 'runCustomStep', customStepId: 'open', argsJson: { name: 'Cart' } }] }],
    customSteps: [{ id: 'open', name: 'Open a section', inputs: [{ name: 'name', required: true }], actions: [{ type: 'clickByText', labelText: '{var:name}' }] }],
    ...parts,
});

describe('what the agent is told', () => {
    test('every kind of step and every field there is', () => {
        for (const [type, def] of Object.entries(ACTION_DEFINITIONS)) {
            assert.ok(KNOWLEDGE.includes(`\n${type} ("${def.label}")`), type);
            for (const name of Object.keys(def.fields || {})) assert.match(KNOWLEDGE, new RegExp(`\\n  ${name}\\*? \\(`), `${type}.${name}`);
        }
    });

    test('a field that means the same in several kinds of step is explained once', () => {
        const kind = (fields) => ({ label: 'K', description: 'Does it', fields });
        const optional = { type: 'boolean', default: false, description: 'Go on if it fails.' };
        const catalogue = catalogueOf({
            a: kind({ optional, selector: { type: 'string', description: 'Which one' } }),
            b: kind({ optional, selector: { type: 'string', description: 'Where to look' } }),
            c: kind({ optional: { ...optional, description: 'Something else' } }),
            d: kind({ optional }),
            e: kind({ optional: { ...optional, description: 'Something else' } }),
            f: kind({ optional: { ...optional, description: 'Something else' } }),
            g: kind({ optional }),
        });
        assert.equal(catalogue.match(/Go on if it fails/g).length, 1);
        assert.match(catalogue, /^Where a field below has no words of its own, it means:\n- optional: Go on if it fails\.\n/);
        assert.match(catalogue, /\na \("K"\): Does it\n {2}optional \(boolean, default false\)\n {2}selector \(string\): Which one/);
        assert.match(catalogue, /\n {2}optional \(boolean, default false\): Something else/);
    });

    test('the workflow with its numbers, and who calls each custom step', () => {
        const text = workflowText(workflow({ lastRun: { kind: 'dry run', ok: false, problems: ['Step 1 failed: no #a'] } }));
        assert.match(text, /\n1\. Click #a\n2\. Group "Menu"\n {2}2\.1\. Custom step open \(name: Cart\)/);
        assert.match(text, /"open" \(Open a section\)\. Inputs: name\*\. Places: none\. Called from: 2\.1\n {2}open\/1\. Click by text \{var:name\}/);
        assert.match(text, /Variables it starts with: country/);
        assert.match(text, /What went wrong in the last dry run:\n- Step 1 failed: no #a/);
    });

    test('the last run\'s time, scans and longest steps', () => {
        const timing = { tookMs: 1200000, scans: 195, scansRun: 420, longest: [{ step: '5', type: 'forEachElement', ms: 1170000 }] };
        const done = workflowText(workflow({ lastRun: { kind: 'run', ok: true, problems: [], timing } }));
        assert.match(done, /The last run ended with no step failing\. The last run took 20\.0 min for 195 scans \(420 before merging\)\. Longest steps: step 5 \(forEachElement\) 19\.5 min, 98%\./);
        const failed = workflowText(workflow({ lastRun: { kind: 'run', ok: false, problems: ['Step 2 failed: x'], timing: { tookMs: 30000, scans: 3, scansRun: 3, longest: [] } } }));
        assert.match(failed, /- Step 2 failed: x\nThe last run took 30 s for 3 scans\.$/m);
    });

    test('the run settings, and a saved batch\'s rows by name', () => {
        const text = workflowText(workflow({
            settings: ['Viewport: Mobile (375 × 812)', 'Expected scans: 40'],
            savedBatch: { on: true, rows: Array.from({ length: 22 }, (_, i) => `row ${i + 1}`), varNames: ['path'] },
        }));
        assert.match(text, /\nRun settings: Viewport: Mobile \(375 × 812\); Expected scans: 40\n/);
        assert.match(text, /\nBatch: on, 22 rows \(row 1, .*row 20, and 2 more\); each sets path\n/);
        assert.doesNotMatch(workflowText(workflow()), /Run settings|Batch:/);
    });

    test('the batch in the editor with its rows, as many as fit', () => {
        const rows = (n) => Array.from({ length: n }, (_, i) => ({ name: `row ${i + 1}`, vars: { path: `v${i}` } }));
        const told = (batch) => workflowText(workflow({ batch: { rows: [], namePattern: '', enabled: false, ...batch } }));
        assert.match(told({ rows: rows(2), enabled: true, namePattern: 'R {var:name}' }), /\nBatch: on, 2 rows; run name: R \{var:name\}; they set path\n {2}1: \{"name":"row 1","vars":\{"path":"v0"\}\}\n {2}2: /);
        assert.match(told({ rows: rows(500) }), /\nBatch: off, 500 rows[\s\S]*\n {2}\(\d+ more: read them with read_batch_rows\)\n/);
        assert.match(told({}), /Batch: no rows/);
        assert.match(told({ unreadable: true }), /Batch: what is written .* is not a list of rows/);
    });

    test('what never changes goes first, and the workflow stays out of the instructions', () => {
        const prompt = promptFor(workflow(), [{ role: 'user', text: 'Hello' }]);
        assert.equal(prompt[0], KNOWLEDGE);
        assert.match(prompt[1], /2\.1\. Custom step open/);
        assert.doesNotMatch(instructionsFor(none, workflow()), /Open a section/);
    });

    test('the lab\'s workflow skills for a workflow, and its report skills for a report', () => {
        const lab = readLabLibrary();
        assert.ok(carried(workflow(), lab).skills.length >= 5);
        assert.ok(carried(workflow(), none).always.some((part) => part.what === 'steps'));
        const forReport = carried(null, lab).skills.map((s) => s.id);
        assert.deepEqual(forReport, ['explain-results', 'prioritise-fixes']);
        const theirs = { ...none, skills: [{ id: 'scan-well', description: 'Ours', files: [], chats: [] }], readSkill: () => 'Our way', scored: () => [] };
        const both = combine(lab, theirs);
        assert.equal(both.skills.filter((s) => s.id === 'scan-well').length, 1);
        assert.equal(both.readSkill('scan-well'), 'Our way');
    });
});

describe('the examples in the skills', () => {
    for (const id of fs.readdirSync(SKILLS)) {
        const text = fs.readFileSync(path.join(SKILLS, id, 'SKILL.md'), 'utf8');
        test(`${id} has a description, and its workflows pass the checks of a run`, () => {
            assert.match(text, new RegExp(`^---\\nname: ${id}\\ndescription: .{40,}\\nchats: [a-z, ]+\\n---\\n`));
            for (const [, json] of text.matchAll(/```json\n([\s\S]*?)```/g)) {
                const example = JSON.parse(json);
                assert.deepEqual(checkWorkflowSteps({ ...example, vars: [] }), { errors: [], warnings: [] }, json);
            }
        });
    }
});

describe('the tools', () => {
    const toolsFor = (given = workflow()) => {
        const shown = [];
        const tools = workflowTools(given, { onProposal: (p) => shown.push(p) });
        return { shown, call: (name, args) => callTool(tools.find((t) => t.name === name), args) };
    };

    test('read steps by number and custom steps by id', async () => {
        const { call } = toolsFor();
        assert.match(await call('read_steps', { steps: ['2.1', 'open/1', 'open', '9'] }), /^2\.1: \{"type":"runCustomStep"[\s\S]*open\/1: \{"type":"clickByText"[\s\S]*open: \{"id":"open"[\s\S]*9: There is no step "9"/);
        assert.match(await call('read_examples', { types: ['repeat', 'nope'] }), /itemsText[\s\S]*nope: there is no such kind/);
    });

    test('a proposal is shown once it passes the checks', async () => {
        const { call, shown } = toolsFor();
        const bad = { why: 'Opens help', steps: [{ do: 'insert', after: '2.1', steps: [{ type: 'runCustomStep', customStepId: 'open', argsJson: { title: 'Help' } }] }] };
        assert.match(await call('propose_changes', bad), /Not shown yet[\s\S]*gives no "name"/);
        assert.equal(shown.length, 0);
        bad.steps[0].steps[0].argsJson = { name: 'Help' };
        assert.match(await call('propose_changes', bad), /The reader sees it/);
        assert.deepEqual(shown[0].problems, []);
    });

    test('a field or a kind of step that does not exist is sent back', async () => {
        const { call } = toolsFor();
        const insert = (step) => call('propose_changes', { why: 'x', steps: [{ do: 'insert', into: '', steps: [step] }] });
        assert.match(await insert({ type: 'clickByText', text: 'Help' }), /needs "labelText"[\s\S]*"text" is not a known field/);
        assert.match(await insert({ type: 'tap', selector: '#a' }), /Not shown yet/);
    });

    test('what is left wrong after two tries is shown with it', async () => {
        const { call, shown } = toolsFor();
        const bad = { why: 'x', steps: [{ do: 'insert', into: '', steps: [{ type: 'clickByText' }] }] };
        await call('propose_changes', bad);
        await call('propose_changes', bad);
        assert.match(await call('propose_changes', bad), /shown with these problems/);
        assert.equal(shown[0].problems.length, 1);
    });

    test('a value to be given is a gap and not a problem', async () => {
        const { call, shown } = toolsFor();
        await call('propose_changes', { why: 'x', steps: [{ do: 'insert', into: '', steps: [click('{ask:The help link}')] }] });
        assert.deepEqual([shown[0].gaps, shown[0].problems], [['The help link'], []]);
    });

    test('the problems the workflow already had are not the proposal\'s', async () => {
        const { call, shown } = toolsFor(workflow({ actions: [{ type: 'clickByText' }, click('#b')] }));
        await call('propose_changes', { why: 'x', steps: [{ do: 'insert', before: '1', steps: [click('#c')] }] });
        assert.deepEqual(shown[0].problems, []);
    });

    const batch = (more = {}) => ({ rows: [{ name: 'One', vars: { country: 'es' } }, { name: 'Two', vars: { country: 'fr' } }], namePattern: '', enabled: true, ...more });

    test('a batch is checked with the steps that read its variables', async () => {
        const { call, shown } = toolsFor(workflow({ batch: batch() }));
        const steps = [{ do: 'insert', into: '', steps: [{ type: 'a11yScan', label: '{var:lang}' }] }];
        assert.match(await call('propose_changes', { why: 'x', steps }), /Not shown yet[\s\S]*lang/);
        assert.match(await call('propose_changes', { why: 'x', steps, batch: { setRows: [{ row: 1, vars: { lang: 'es' } }] } }), /Not shown yet[\s\S]*Batch: The workflow uses \{var:lang\}, but workflow 2 does not set it/);
        await call('propose_changes', { why: 'x', steps, batch: { setRows: [1, 2].map((row) => ({ row, vars: { lang: 'x' } })) } });
        assert.deepEqual(shown.map((p) => p.problems), [[]]);
    });

    test('rows a batch cannot run are sent back, and a value to give in one is a gap', async () => {
        const { call, shown } = toolsFor(workflow({ batch: batch() }));
        assert.match(await call('propose_changes', { why: 'x', batch: { addRows: [{ name: 'One' }] } }), /Batch: Workflows 1 and 3 are both named "One"/);
        assert.match(await call('propose_changes', { why: 'x', batch: { addRows: [{ name: 'Three', vars: { item: 'a', country: 'it' } }] } }), /"item" is a name every loop sets/);
        await call('propose_changes', { why: 'x', batch: { addRows: [{ name: 'Three', url: '{ask:The staging address}', vars: { country: '{ask:Its country}' } }] } });
        assert.deepEqual([shown[0].gaps, shown[0].problems], [['The staging address', 'Its country'], []]);
        await assert.rejects(async () => call('propose_changes', { why: 'x', batch: { removeRows: [9] } }), /there is no row 9/);
        await assert.rejects(async () => call('propose_changes', { why: 'x', batch: { enabled: true } }), /change nothing/);
    });

    test('the rows are read by number, where there is a batch to read', async () => {
        const { call } = toolsFor(workflow({ batch: batch() }));
        assert.equal(await call('read_batch_rows', { from: 2 }), '2: {"name":"Two","vars":{"country":"fr"}}');
        assert.match(await call('read_batch_rows', { from: 3 }), /There is no row 3: the batch has 2/);
        assert.ok(!workflowTools(workflow()).some((t) => t.name === 'read_batch_rows'));
    });

    test('edits that cannot be made, or change nothing, are refused', async () => {
        const { call } = toolsFor();
        await assert.rejects(async () => call('propose_changes', { why: 'x', steps: [{ do: 'remove', step: '7' }] }), /There is no step "7"/);
        await assert.rejects(async () => call('propose_changes', { why: 'x' }), /change nothing/);
    });
});

test('the requests of the trial start from workflows that can be read', () => {
    for (const request of REQUESTS) assert.ok(workflowText(checkWorkflow(workflowOf(request))), request.id);
    assert.throws(() => checkWorkflow({ version: 1, kind: 'workflow', actions: [] }));
});
