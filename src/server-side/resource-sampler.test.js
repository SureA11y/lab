'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { createResourceSampler, processTreeRss, vmStatAvailableBytes, memInfoAvailableBytes, cpuTimes } = require('./resource-sampler');

const PS = [
    '    1     0   1000',
    '  500     1  20000', // the browser
    '  501   500  30000', // a renderer
    '  502   500  10000', // the GPU process
    '  503   501   5000', // under a renderer
    '  900     1  99999', // something else
    'garbage line',
].join('\n');

describe('processTreeRss', () => {
    test('adds up the browser and every process under it', () => {
        assert.deepEqual(processTreeRss(PS, 500), { rssKb: 65000, processes: 4 });
    });

    test('is null when the browser is not listed', () => {
        assert.equal(processTreeRss(PS, 4242), null);
        assert.equal(processTreeRss(null, 500), null);
    });
});

describe('createResourceSampler', () => {
    test('samples Node memory, event loop and CPU, and the browser tree', async () => {
        const sampler = createResourceSampler({ browserPid: () => 500, readPs: async () => PS, platform: 'linux' });
        try {
            const s = await sampler.sample();
            assert.ok(s.heapUsedMb > 0 && s.heapLimitMb > s.heapUsedMb);
            assert.ok(s.heapPct > 0 && s.heapPct < 100);
            assert.ok(s.rssMb > 0);
            assert.ok('p99' in s.loopDelayMs && 'max' in s.loopDelayMs);
            assert.ok(s.cpuPct === null || s.cpuPct >= 0);
            assert.deepEqual(s.browser, { rssMb: 63.5, processes: 4 });
            const h = sampler.host();
            assert.equal(h.platform, 'linux');
            assert.ok(h.cpus >= 1 && h.heapLimitMb > 0);
        } finally {
            sampler.stop();
        }
    });

    test('has no browser figure without a browser, when ps fails, or on Windows', async () => {
        const cases = [
            { browserPid: () => null, readPs: async () => PS, platform: 'linux' },
            { browserPid: () => 500, readPs: async () => null, platform: 'darwin' },
            { browserPid: () => { throw new Error('gone'); }, readPs: async () => PS, platform: 'linux' },
            { browserPid: () => 500, readPs: async () => { throw new Error('should not run'); }, platform: 'win32' },
        ];
        for (const opts of cases) {
            const sampler = createResourceSampler(opts);
            try {
                assert.equal((await sampler.sample()).browser, null);
            } finally {
                sampler.stop();
            }
        }
    });
});

describe('available memory and processor time', () => {
    test('reads free and inactive pages from vm_stat, at its page size', () => {
        const text = [
            'Mach Virtual Memory Statistics: (page size of 16384 bytes)',
            'Pages free:                               1000.',
            'Pages active:                             5000.',
            'Pages inactive:                           3000.',
            'Pages speculative:                         200.',
        ].join('\n');
        assert.equal(vmStatAvailableBytes(text), 4000 * 16384);
        assert.equal(vmStatAvailableBytes('Pages free: 10.'), null);
        assert.equal(vmStatAvailableBytes(null), null);
    });

    test('reads MemAvailable from /proc/meminfo', () => {
        const text = 'MemTotal:       16000000 kB\nMemFree:          500000 kB\nMemAvailable:    8000000 kB\n';
        assert.equal(memInfoAvailableBytes(text), 8000000 * 1024);
        assert.equal(memInfoAvailableBytes('MemFree: 1 kB'), null);
    });

    test('adds up every core\'s time', () => {
        const core = (idle, busy) => ({ times: { user: busy, nice: 0, sys: 0, idle, irq: 0 } });
        assert.deepEqual(cpuTimes([core(30, 70), core(50, 50)]), { idle: 80, total: 200 });
        assert.deepEqual(cpuTimes([]), { idle: 0, total: 0 });
    });

    test('samples the machine\'s busy processor share and its available memory', async () => {
        const times = [
            [{ times: { user: 100, nice: 0, sys: 0, idle: 100, irq: 0 } }],
            [{ times: { user: 175, nice: 0, sys: 0, idle: 125, irq: 0 } }],
        ];
        let call = 0;
        const sampler = createResourceSampler({
            readCpus: () => times[Math.min(call++, 1)],
            readAvailable: async () => 2048 * 1024 * 1024,
            platform: 'linux',
        });
        try {
            const s = await sampler.sample();
            assert.equal(s.systemCpuPct, 75);
            assert.equal(s.availableMemMb, 2048);
        } finally {
            sampler.stop();
        }
    });

    test('has no available memory when it cannot be read', async () => {
        const sampler = createResourceSampler({ readAvailable: async () => { throw new Error('gone'); }, platform: 'linux' });
        try {
            assert.equal((await sampler.sample()).availableMemMb, null);
        } finally {
            sampler.stop();
        }
    });
});
