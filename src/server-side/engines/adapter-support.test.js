'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { criteriaOfTags, selectRules } = require('./adapter-support');

const RULES = [
    { ruleId: 'alt', tags: ['wcag2a', 'wcag111', 'cat.images'] },
    { ruleId: 'contrast', tags: ['wcag2aa', 'wcag143', 'cat.color'] },
    { ruleId: 'contrast-enhanced', tags: ['wcag2aaa', 'wcag146', 'cat.color'] },
    { ruleId: 'target-size', tags: ['wcag22aa', 'wcag258'] },
    { ruleId: 'heading-order', tags: ['best-practice'] },
    { ruleId: 'trial', tags: ['wcag2a', 'experimental'] },
];
const optIn = (r) => r.tags.includes('experimental');
const AA = { version: '2.2', level: 'AA', profile: null, bestPractices: false };
const pick = (runOnly, selection = AA) => selectRules(RULES, { selection, runOnly, optIn });

describe('criteriaOfTags', () => {
    test('reads criteria, two-digit ones included, and no version or level tag', () => {
        assert.deepEqual(criteriaOfTags(['wcag2a', 'wcag22aa', 'wcag143', 'wcag1412', 'best-practice']), ['1.4.3', '1.4.12']);
    });
});

describe('selectRules', () => {
    test('runs the rules of the selection\'s version and level', () => {
        assert.deepEqual(pick({}).ruleIds, ['alt', 'contrast', 'target-size']);
        assert.deepEqual(pick({}, { ...AA, version: '2.1' }).ruleIds, ['alt', 'contrast']);
        assert.deepEqual(pick({}, { ...AA, bestPractices: true }).ruleIds, ['alt', 'contrast', 'target-size', 'heading-order']);
    });

    test('runs the rules a step includes instead, and names the ones it does not have', () => {
        assert.deepEqual(pick({ includeRuleIds: ['trial', 'nope'] }), { ruleIds: ['trial'], unknown: ['nope'] });
        assert.deepEqual(pick({ includeRuleIds: ['nope'] }).ruleIds, []);
    });

    test('keeps an included tag within the target', () => {
        assert.deepEqual(pick({ includeTags: ['cat.color'] }).ruleIds, ['contrast']);
        assert.deepEqual(pick({ includeTags: ['cat.color'], includeRuleIds: ['alt'] }).ruleIds, ['alt', 'contrast']);
        assert.deepEqual(pick({ includeTags: ['cat.color'], includeRuleIds: ['alt'], includeMode: 'and' }).ruleIds, []);
    });

    test('leaves out excluded rules and tags', () => {
        assert.deepEqual(pick({ excludeRuleIds: ['alt'], excludeTags: ['cat.color'] }).ruleIds, ['target-size']);
    });
});
