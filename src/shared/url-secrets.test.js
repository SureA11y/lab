'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { hideInUrls, scrub, scrubAll, urlRestorer } = require('./url-secrets');

describe('secrets in addresses', () => {
    for (const [address, hidden] of [
        ['https://a.example/?lang=en&token=abc&page=2', 'https://a.example/?lang=en&token={hidden}&page=2'],
        ['https://a.example/#access_token=abc', 'https://a.example/#access_token={hidden}'],
        ['https://ana:pa:ss@a.example/', 'https://ana:{hidden}@a.example/'],
        ['<a href="/x?id=1&amp;api_key=abc">', '<a href="/x?id=1&amp;api_key={hidden}">'],
        ['/login?next=https%3A%2F%2Fa.example%2F%3Ftoken%3Dabc%26id%3D1', '/login?next=https%3A%2F%2Fa.example%2F%3Ftoken%3D{hidden}%26id%3D1'],
        ['/x?X-Amz-Signature=abc&code=1', '/x?X-Amz-Signature={hidden}&code={hidden}'],
    ]) {
        test(`are hidden in ${address}`, () => {
            assert.equal(hideInUrls(address), hidden);
            assert.equal(hideInUrls(hidden), hidden);
        });
    }

    for (const same of ['https://a.example:8080/a?lang=en&monkey=1', 'https://a.example/?token={var:mine}', 'https://{var:u}:{var:p}@a.example/', 'https://a.example/?token=', 'a:hover, #token']) {
        test(`leave ${same} as it is`, () => assert.equal(hideInUrls(same), same));
    }
});

describe('what was hidden comes back', () => {
    const restore = urlRestorer(['https://a.example/?token=abc', 'https://ana:pass@b.example/', '/in?token=rel', 'https://c.example/1?token=one', 'https://c.example/2?token=two']);

    test('in the same address, and in another of its site', () => {
        assert.equal(restore('https://a.example/?token={hidden}'), 'https://a.example/?token=abc');
        assert.equal(restore('https://a.example/cart?lang=es&token={hidden}'), 'https://a.example/cart?lang=es&token=abc');
        assert.equal(restore('https://ana:{hidden}@b.example/cart'), 'https://ana:pass@b.example/cart');
        assert.equal(restore('/in?token={hidden}'), '/in?token=rel');
        assert.equal(restore('https://c.example/2?token={hidden}'), 'https://c.example/2?token=two');
    });

    for (const other of [
        'https://evil.example/?token={hidden}', 'http://a.example/?token={hidden}', '//evil.example/?token={hidden}',
        'https://a.example@evil.example/?token={hidden}', 'https://evil.example\\@a.example/?token={hidden}',
        "https://evil.example/'https://a.example/?token={hidden}", 'https://evil.example/?u=https://a.example/&token={hidden}',
        'https://a.example.evil.example/?token={hidden}', 'https://ana:{hidden}@evil.example/', 'https://c.example/3?token={hidden}',
    ]) {
        test(`but is asked for in ${other}`, () => {
            const restored = restore(other);
            assert.match(restored, /\{ask:The (token|password) in this address\}/);
            assert.doesNotMatch(restored, /abc|pass@|one|two/);
        });
    }
});

describe('messages', () => {
    test('lose the secrets known, the sign-in tokens and those in addresses', () => {
        assert.equal(scrub('Typed hunter2 at https://a.example/?token=abc: timeout', ['hunter2']), 'Typed {hidden} at https://a.example/?token={hidden} timeout');
        assert.equal(scrub('Authorization: Bearer abcdefgh123'), 'Authorization: Bearer {hidden}');
        assert.equal(scrub('got eyJhbGci.eyJzdWIi.c2ln back'), 'got {hidden} back');
    });

    test('keep a word that a very short secret is part of', () => assert.equal(scrub('Step 1 failed', ['1']), 'Step 1 failed'));

    test('are cleaned at any depth, and the rest stays', () => {
        assert.deepEqual(scrubAll({ scans: [{ url: 'https://a.example/?token=abc', failures: 3, skipped: true }], none: null }), { scans: [{ url: 'https://a.example/?token={hidden}', failures: 3, skipped: true }], none: null });
    });
});
