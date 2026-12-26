'use strict';

// A finished payload is in the current report format, also when its scans
// came from an older report opened or merged into it.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createWorkflowPayloadBuilder } = require('./workflow-payload-builder');
const { REPORT_VERSION, occurrenceId } = require('./report-format');

function builder() {
    return createWorkflowPayloadBuilder({
        METRIC_DEFS: {},
        sortByOrderKey: (arr) => arr,
        buildGlobalSummary: () => ({ domMetrics: null, a11ySummary: null }),
    });
}

test('a finished payload has the report version, current scan fields and occurrence ids', () => {
    const payload = builder().finalizeWorkflowPayload({
        url: 'https://example.com/',
        scans: [{
            scanId: 's1',
            url: 'https://example.com/a',
            wcagLevel: 'AA',
            wcagVersion: '2.2',
            conformanceProfile: null,
            canonical: { findings: [{ ruleId: 'image-alt', outcome: 'fail', occurrences: [{ target: ['img'] }] }] },
        }],
    });

    assert.equal(payload.reportVersion, REPORT_VERSION);
    const [scan] = payload.scans;
    assert.deepEqual(scan.profile, { id: 'wcag22-aa', label: 'WCAG 2.2 AA' });
    assert.deepEqual(scan.wcag, { version: '2.2', level: 'AA' });
    assert.equal('wcagLevel' in scan, false);
    const id = occurrenceId('image-alt', { target: ['img'] }, 'https://example.com/a');
    assert.equal(scan.canonical.findings[0].occurrences[0].occurrenceId, id);
});

test('a finished payload holds each finding once, in its scan, and occurrences without their repeats', () => {
    const occurrence = {
        pageUrl: 'https://example.com/a',
        target: ['img'],
        html: '<img>',
        failureSummary: 'This <img> has no alt attribute.',
        summary: 'This <img> has no alt attribute.',
        evidence: { engineNode: { url: ['https://example.com/a'], pageUrl: 'https://example.com/a', target: ['img'], html: '<img>', failureSummary: 'This <img> has no alt attribute.' } },
    };
    const payload = builder().finalizeWorkflowPayload({
        url: 'https://example.com/',
        scans: [{ scanId: 's1', url: 'https://example.com/a', canonical: { findings: [{ ruleId: 'image-alt', outcome: 'fail', occurrences: [occurrence] }] } }],
        // As a version 2 report merged into this one saved them.
        findings: { fail: [{ ruleId: 'image-alt', outcome: 'fail', occurrences: [{ target: ['img'] }] }] },
        a11yGlobalFindings: { fail: [], cantTell: [], pass: [], notApplicable: [] },
    });

    assert.equal('findings' in payload, false);
    assert.equal('a11yGlobalFindings' in payload, false);
    const [occ] = payload.scans[0].canonical.findings[0].occurrences;
    assert.deepEqual(Object.keys(occ).sort(), ['failureSummary', 'html', 'occurrenceId', 'pageUrl', 'target']);
});

test('a scan from an older report keeps what it checked against when built into a new payload', () => {
    const b = builder();
    const payload = b.buildWorkflowPayloadBase({
        url: 'https://example.com/',
        scans: [{ id: 's1', url: 'https://example.com/', wcagLevel: 'AAA', wcagVersion: '2.2', canonical: { findings: [] } }],
    });
    const [scan] = b.finalizeWorkflowPayload(payload).scans;
    assert.deepEqual(scan.profile, { id: 'wcag22-aaa', label: 'WCAG 2.2 AAA' });
    assert.deepEqual(scan.wcag, { version: '2.2', level: 'AAA' });
});

test('a scan\'s picture that was clipped says so in the payload', () => {
    const b = builder();
    const payload = b.buildWorkflowPayloadBase({
        url: 'https://example.com/',
        includeScanScreenshots: true,
        scans: [
            { id: 's1', url: 'https://example.com/', canonical: { findings: [] }, screenshot: { dataUrl: 'data:image/jpeg;base64,AA==', clipped: true } },
            { id: 's2', url: 'https://example.com/', canonical: { findings: [] }, screenshot: { dataUrl: 'data:image/jpeg;base64,AA==', clipped: false } },
        ],
    });
    assert.equal(payload.scans[0].screenshots[0].clipped, true);
    assert.equal('clipped' in payload.scans[1].screenshots[0], false);
});

test('a merged scan\'s contexts keep their scans as a report keeps a scan, without an id or metric definitions', () => {
    // As the runner builds each scan of a run's payload.
    const built = builder().buildScanPayload({
            id: 's1',
            url: 'https://example.com/a',
            wcagLevel: 'AA',
            wcagVersion: '2.2',
            mergedScan: true,
            canonical: { findings: [{ ruleId: 'image-alt', outcome: 'fail', occurrences: [{ target: ['img'], contexts: ['Light', 'Dark'] }] }] },
            contexts: [
                { name: 'Light', url: 'https://example.com/a', skipped: false, failCount: 1,
                    scan: { label: 'Light', url: 'https://example.com/a', wcagLevel: 'AA', wcagVersion: '2.2',
                        canonical: { rules: [{ id: 'image-alt' }], findings: [{ ruleId: 'image-alt', outcome: 'fail', occurrences: [{ target: ['img'] }] }] },
                        domMetrics: { totalElements: 50 } } },
                { name: 'Dark', url: 'https://example.com/a', skipped: true, failCount: 0 },
            ],
    });
    assert.equal(built.id, 's1');
    const [light, dark] = built.contexts;
    assert.equal(light.name, 'Light');
    assert.equal(light.scan.label, 'Light');
    assert.equal(light.scan.summary.failCount, 1);
    assert.deepEqual(light.scan.metrics.domMetrics, { totalElements: 50 });
    assert.equal('metricDefs' in light.scan.metrics, false);
    assert.equal('id' in light.scan, false);
    // The rule catalogue is the merged scan's, kept once.
    assert.equal('rules' in light.scan.canonical, false);
    assert.equal(dark.scan, undefined);
});

test('a merged scan\'s contexts say what they ran with only where the merged scan says otherwise', () => {
    const settings = { context: null, exclude: null, tags: null, wcag: null, runOnly: null, profile: { id: 'wcag22-aa', label: 'WCAG 2.2 AA' } };
    const built = builder().buildScanPayload({
        id: 's1', mergedScan: true, ...settings, canonical: { findings: [] },
        contexts: [
            { name: 'Desktop', outcomes: { findings: {} }, metrics: {}, settings },
            { name: 'Mobile', outcomes: { findings: {} }, metrics: {}, settings: { ...settings, runOnly: { includeRuleIds: ['target-size'] } } },
        ],
    });
    assert.deepEqual(built.contexts.map((c) => c.settings), [undefined, { runOnly: { includeRuleIds: ['target-size'] } }]);
    assert.deepEqual(built.contexts.map((c) => 'scan' in c), [false, false]);
});
