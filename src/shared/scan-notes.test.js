'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { largePageNotice, occurrenceSeverityOf, mergeOccurrenceSeverity } = require('./scan-notes.js');

test('a page past the threshold is noted as large, with how long its scan took and how to make it faster', () => {
    const note = largePageNotice(100006, 25000, 20522);
    assert.equal(note.code, 'large-page');
    assert.match(note.message, /^This page has 100,006 elements, more than 25,000\. It was scanned in full, which took 21 s\./);
    assert.match(note.message, /Include selectors/);
    assert.match(largePageNotice(30006, 25000, 7591).message, /which took 7\.6 s/);
    assert.equal(largePageNotice(24999, 25000, 1000), null);
});

test('a page its server answered with an error is noted, with the status; another page\'s error is not', () => {
    const { httpErrorNotice } = require('./scan-notes.js');
    const note = httpErrorNotice({ url: 'https://x.test/a', status: 500, statusText: 'Internal Server Error' }, 'https://x.test/a#top');
    assert.equal(note.code, 'http-error');
    assert.match(note.message, /^The server answered HTTP 500 \(Internal Server Error\) for this page/);
    assert.equal(httpErrorNotice({ url: 'https://x.test/a', status: 404 }, 'https://x.test/b'), null);
    assert.equal(httpErrorNotice({ url: 'https://x.test/a', status: 200 }, 'https://x.test/a'), null);
    assert.equal(httpErrorNotice(null, 'https://x.test/a'), null);
});

test('a public site opened over http is noted once per origin, from the address alone', () => {
    const { plainHttpNotice } = require('./scan-notes.js');
    const noted = new Set();
    const note = plainHttpNotice('http://wdyc.ch/about', noted);
    assert.equal(note.code, 'opened-over-http');
    assert.deepEqual(note.params, { origin: 'http://wdyc.ch' });
    assert.match(note.message, /^Opened over http: http:\/\/wdyc\.ch did not redirect to https/);
    assert.match(note.message, /Earlier runs may have scanned its https version/);
    assert.match(note.message, /Plain http addresses to Try https first/);
    // The same origin again, another page of it: no second note.
    assert.equal(plainHttpNotice('http://wdyc.ch/contact', noted), null);
    // Another origin (a subdomain, another port) is its own.
    assert.ok(plainHttpNotice('http://www.wdyc.ch/', noted));
    assert.ok(plainHttpNotice('http://wdyc.ch:8080/', noted));
    assert.deepEqual([...noted], ['http://wdyc.ch', 'http://www.wdyc.ch', 'http://wdyc.ch:8080']);
});

test('an https page, a local one or something that is not an address is not noted', () => {
    const { plainHttpNotice, isPublicHost } = require('./scan-notes.js');
    for (const url of ['https://wdyc.ch/', 'http://localhost:3000/', 'http://127.0.0.1/', 'http://[::1]/',
        'http://intranet/', 'http://shop.test/', 'http://site.example/', 'http://printer.local/', 'about:blank', '', null]) {
        assert.equal(plainHttpNotice(url, new Set()), null, String(url));
    }
    assert.equal(isPublicHost('wdyc.ch'), true);
    assert.equal(isPublicHost('dev.localhost'), false);
});

const WORD_END = { key: 'wordEnd', why: 'The word can usually still be read.', i18n: { whyKey: 'k' } };

test('a graded finding keeps its own severity, its rule\'s under a profile, and the criterion it meets', () => {
    assert.deepEqual(occurrenceSeverityOf({ severity: 'moderate', severityBasis: WORD_END }), {
        severity: 'moderate', severityBasis: { key: 'wordEnd', why: 'The word can usually still be read.' },
    });
    assert.deepEqual(occurrenceSeverityOf({ severity: 'critical', ruleSeverity: 'moderate', severityBasis: { key: 'wordEnd' } }), {
        severity: 'critical', ruleSeverity: 'moderate', severityBasis: { key: 'wordEnd' },
    });
    assert.equal(occurrenceSeverityOf({ severity: 'severe' }), null);
    assert.equal(occurrenceSeverityOf({ summary: 'x' }), null);
    assert.equal(occurrenceSeverityOf(null), null);
});

test('an element two checks flagged takes the higher own severity, or none where one check grades none', () => {
    const merged = mergeOccurrenceSeverity({ severity: 'moderate', severityBasis: WORD_END }, { severity: 'serious', severityBasis: { key: 'lost', why: 'Text is lost.' } });
    assert.deepEqual(merged, { severity: 'serious', severityBasis: { key: 'lost', why: 'Text is lost.' } });
    const kept = mergeOccurrenceSeverity({ severity: 'serious', severityBasis: { key: 'lost' } }, { severity: 'minor' });
    assert.deepEqual(kept, { severity: 'serious', severityBasis: { key: 'lost' } });
    assert.deepEqual(mergeOccurrenceSeverity({ severity: 'serious', target: ['p'] }, { target: ['p'] }), { target: ['p'] });
});
