'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { summarizeDryRun } = require('./dry-run-summary');

describe('summarizeDryRun', () => {
    test('gives each step as the app shows it, with notes under the step they belong to', () => {
        const actions = [
            { type: 'a11yScan', label: 'Basket', context: '#basket' },
            { type: 'group', alias: 'Checkout', actions: [{ type: 'a11yScan', label: 'Pay', context: '#pay' }, { type: 'click', selector: '#go' }] },
            { type: 'a11yScan', label: 'Done' },
        ];
        const payload = {
            url: 'https://example.com/',
            actionResults: [
                { index: 0, type: 'a11yScan', label: 'Basket', status: 'ok', actionPath: '1' },
                { index: 1, type: 'group', label: null, status: 'failed', error: 'click failed', failedAt: '2.2', actionPath: '2' },
            ],
        };
        const logs = [
            { message: 'Dry run: scan "Basket" would check nothing: its context "#basket" matches nothing on the page', extra: { actionPath: '1', dryRunProblem: 'context' } },
            { message: 'Dry run: scan "Pay" would check nothing: its context "#pay" matches nothing on the page', extra: { actionPath: '2.1', dryRunProblem: 'context' } },
        ];
        const summary = summarizeDryRun({ actions, payload, status: 'error', logs });

        assert.equal(summary.outcome, 'finished');
        assert.deepEqual(summary.steps.map((s) => [s.number, s.status, s.title]), [
            ['1', 'done', 'A11y scan "Basket"'],
            ['2', 'failed', 'Checkout'],
            ['3', 'not-run', 'A11y scan "Done"'],
        ]);
        assert.deepEqual(summary.steps[0].notes, ['would check nothing: its context "#basket" matches nothing on the page']);
        assert.deepEqual(summary.steps[1].notes, ['step 2.1: would check nothing: its context "#pay" matches nothing on the page']);
        assert.equal(summary.steps[1].failedAt, '2.2');
        assert.equal(summary.scansNotRun, 2);
        assert.equal(summary.scansWithNothing, 2);
        assert.equal(summary.problems, 3);
        assert.equal(summary.fits, false);
    });

    test('counts a Merged scan once, as the report would hold it', () => {
        const actions = [{ type: 'mergedScan', actions: [] }, { type: 'a11yScan', label: 'Footer' }];
        const payload = { url: 'u', actionResults: [
            { index: 0, type: 'mergedScan', status: 'ok', actionPath: '1' },
            { index: 1, type: 'a11yScan', status: 'ok', actionPath: '2' },
        ] };
        const scan = (path, key) => ({ message: 'Dry run: scan "x" not run', extra: { actionPath: path, ...(key ? { mergedScanKey: key } : {}) } });
        const logs = [scan('1.1', 'merged-1'), scan('1.2', 'merged-1'), scan('1.3', 'merged-1'), scan('2')];
        const summary = summarizeDryRun({ actions, payload, status: 'done', logs });

        assert.equal(summary.scans, 2);
        assert.equal(summary.scansNotRun, 4);
        assert.equal(summary.scansAtLeast, false);
        assert.equal(summary.scansText, '2 scans not run (4 before merging)');
    });

    test('says the scans are a minimum when a failure kept the run from later ones', () => {
        const actions = [{ type: 'a11yScan' }, { type: 'click', selector: '#go' }, { type: 'a11yScan' }];
        const payload = { url: 'u', actionResults: [
            { index: 0, type: 'a11yScan', status: 'ok', actionPath: '1' },
            { index: 1, type: 'click', status: 'failed', error: 'not found', actionPath: '2' },
        ] };
        const logs = [{ message: 'Dry run: scan without a label not run', extra: { actionPath: '1' } }];
        const summary = summarizeDryRun({ actions, payload, status: 'error', logs });

        assert.equal(summary.scansAtLeast, true);
        assert.equal(summary.scansText, 'at least 1 scan not run');
    });

    test('an optional step that failed makes the scans a minimum only when it holds steps', () => {
        const run = (action) => summarizeDryRun({
            actions: [action],
            payload: { url: 'u', actionResults: [{ index: 0, type: action.type, status: 'failed-optional', actionPath: '1' }] },
            status: 'done',
        });
        assert.equal(run({ type: 'click', selector: '#x' }).scansAtLeast, false);
        assert.equal(run({ type: 'group', actions: [{ type: 'a11yScan' }] }).scansAtLeast, true);
    });

    test('a run that never started, or was cancelled, says so', () => {
        assert.deepEqual(
            summarizeDryRun({ payload: null, status: 'error', error: { details: 'The workflow cannot run: Step 1: …' } }),
            { outcome: 'not-started', startError: 'The workflow cannot run: Step 1: …', steps: [], problems: 0, fits: false }
        );
        assert.equal(summarizeDryRun({ status: 'cancelled' }).outcome, 'cancelled');
    });

    test('is plain data, as the server sends it to the app', () => {
        const summary = summarizeDryRun({ actions: [{ type: 'wait' }], payload: { url: 'u', actionResults: [{ index: 0, type: 'wait', status: 'ok', actionPath: '1' }] }, status: 'done' });
        assert.deepEqual(JSON.parse(JSON.stringify(summary)), summary);
        assert.equal(summary.fits, true);
    });
});
