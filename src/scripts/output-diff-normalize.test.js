'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { comparable } = require('./output-diff-normalize');

const of = (file, value, options) => comparable(file, Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)), options);

const payload = (over = {}) => ({
    runId: 'run_f7e0ca2a602b460a', timestamp: '2026-01-01T10:00:00.123Z', score: 28,
    diagnostics: { durationMs: 120 }, findings: [{ ruleId: 'a', outcome: 'fail', occurrences: 2 }], ...over,
});

describe('comparable', () => {
    test('two runs that differ in their times, ids and folders are the same', async () => {
        const later = payload({ runId: 'run_0123456789abcdef', timestamp: '2026-02-02T11:11:11Z', diagnostics: { durationMs: 95.5 } });
        assert.equal(await of('payload.json', payload()), await of('payload.json', later));
        assert.equal(
            await of('console.txt', 'Payload /tmp/a/payload.json (995 KB)\nAction 1 completed in 12ms', { dirs: ['/tmp/a'] }),
            await of('console.txt', 'Payload /tmp/b/payload.json (1.2 MB)\nAction 1 completed in 9ms', { dirs: ['/tmp/b'] })
        );
    });

    test('a finding, a score, a count or an exit code that differs is seen', async () => {
        const before = await of('payload.json', payload());
        assert.notEqual(before, await of('payload.json', payload({ score: 29 })));
        assert.notEqual(before, await of('payload.json', payload({ findings: [{ ruleId: 'a', outcome: 'cantTell', occurrences: 2 }] })));
        assert.notEqual(before, await of('payload.json', payload({ findings: [{ ruleId: 'a', outcome: 'fail', occurrences: 3 }] })));
        assert.notEqual(await of('console.txt', 'exit code 0'), await of('console.txt', 'exit code 3'));
    });

    test('a field added, removed or moved is seen', async () => {
        const { score, ...without } = payload();
        const before = await of('payload.json', payload());
        assert.notEqual(before, await of('payload.json', without));
        assert.notEqual(before, await of('payload.json', { ...without, score }));
    });

    test('a picture is seen to be there or not, and not what it shows', async () => {
        const shot = (name) => of('payload.json', { dataUrl: name });
        assert.equal(await shot('images/254024ca6b212e082b27.jpg'), await shot('images/d5f769957ec6a50c84f1.jpg'));
        assert.equal(await shot('data:image/png;base64,AAAA'), await shot('data:image/png;base64,BBB='));
        assert.notEqual(await shot('images/254024ca6b212e082b27.jpg'), await shot(null));
    });

    test('a log and a page are laid out line by line', async () => {
        assert.equal((await of('run.log.jsonl', '{"a":1}\n{"a":2}\n')).split('\n').length, 7);
        assert.equal(await of('conformance-report.html', '<p>a</p><p>b</p>'), '<p>a</p>\n<p>b</p>');
    });
});
