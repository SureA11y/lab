'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildReportDigest } = require('./report-digest');
const { outlineOf } = require('./digest-text');

const scan = (findings) => ({ id: 's1', url: 'https://shop.example/', canonical: { findings } });
const element = (target, severity) => ({ target: [target], html: '<i>', failureSummary: 'fails', ...(severity ? { severity } : {}) });

test('a rule whose elements differ in severity gives the mix beside its own', () => {
    const digest = buildReportDigest([scan([
        { ruleId: 'focus', title: 'Focus visible', outcome: 'fail', severity: 'critical', occurrences: [element('a', 'critical'), element('b', 'serious'), element('c', 'serious')] },
        { ruleId: 'alt', title: 'Image alt', outcome: 'fail', severity: 'serious', occurrences: [element('d'), element('e')] },
    ])], {});
    const outline = outlineOf(digest);
    assert.match(outline, /^- focus \(critical, its elements: 1 critical, 2 serious\): Focus visible\./m);
    assert.match(outline, /^- alt \(serious\): Image alt\./m);
});
