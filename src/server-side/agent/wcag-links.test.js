'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createUnderstanding, slugOf, understandingUrl } = require('./wcag-links');

test('a criterion\'s Understanding page is its title in the W3C\'s form', () => {
    assert.equal(understandingUrl('1.4.3'), 'https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html');
    assert.equal(understandingUrl('4.1.2'), 'https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html');
    assert.equal(slugOf('Error Prevention (Legal, Financial, Data)'), 'error-prevention-legal-financial-data');
    assert.equal(slugOf('Re-authenticating'), 're-authenticating');
});

test('4.1.1, removed from WCAG 2.2, goes to its WCAG 2.1 page', () => {
    assert.equal(understandingUrl('4.1.1'), 'https://www.w3.org/WAI/WCAG21/Understanding/parsing.html');
});

test('what is not a criterion, or has no title, has no page', () => {
    assert.equal(understandingUrl('rgaa-3.1'), null);
    assert.equal(understandingUrl('9.9.9'), null);
    const none = createUnderstanding(() => { throw new Error('no procedures'); });
    assert.equal(none('1.4.3'), null);
});
