'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('./alfa-engine');

const AA = { version: '2.2', level: 'AA', profile: null, bestPractices: false };
const idsFor = async (selection, runOnly = {}) => (await engine.getRulesForRunOnly(null, runOnly, { selection })).map((r) => r.ruleId);

describe('alfa-engine: the rules a scan runs', () => {
    test('are those of the selection\'s version and level', async () => {
        const v22 = await idsFor(AA);
        const v21 = await idsFor({ ...AA, version: '2.1' });
        const v20 = await idsFor({ ...AA, version: '2.0' });
        assert.ok(v20.length < v21.length && v21.length < v22.length);
        assert.ok(v22.includes('sia-r69'));
        assert.ok(!v22.includes('sia-r66'), 'enhanced contrast is AAA');
        assert.ok((await idsFor({ ...AA, level: 'AAA' })).includes('sia-r66'));
    });

    test('include best practices when asked, and parts of other rules only by id', async () => {
        assert.ok(!(await idsFor(AA)).includes('sia-r59'));
        const all = await idsFor({ ...AA, bestPractices: true });
        assert.ok(all.includes('sia-r59'));
        assert.ok(!all.includes('sia-r26'));
        assert.deepEqual(await idsFor(AA, { includeRuleIds: ['sia-r26'] }), ['sia-r26']);
    });
});

describe('alfa-engine: the catalog', () => {
    test('gives each rule its criteria and a title', () => {
        const { rules } = engine.getRulesCatalog();
        const byId = new Map(rules.map((r) => [r.ruleId, r]));
        assert.deepEqual(byId.get('sia-r2').wcag.sc, ['1.1.1']);
        assert.deepEqual(byId.get('sia-r2').tags, ['wcag2a', 'wcag111']);
        assert.equal(byId.get('sia-r2').title, 'Non-text Content');
        assert.equal(byId.get('sia-r59').title, 'Document has headings');
        assert.ok(rules.every((r) => r.title && r.helpUrl));
    });
});
