'use strict';

const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');

let isFieldChanged, isFieldUsed, timeInWords, stepNumber;

before(async () => {
    ({ isFieldChanged, isFieldUsed, timeInWords } = await import('./step-field-state.js'));
    ({ stepNumber } = await import('./number-input.js'));
});

const used = (when, values) => isFieldUsed(when, (name) => values[name] ?? '');

describe('isFieldUsed', () => {
    test('a field with no condition is always used', () => {
        assert.equal(used(undefined, {}), true);
    });

    test('compares the field it depends on', () => {
        assert.equal(used({field: 'a'}, {a: 'x'}), true);
        assert.equal(used({field: 'a'}, {}), false);
        assert.equal(used({field: 'a', empty: true}, {}), true);
        assert.equal(used({field: 'a', is: ['url']}, {a: 'text'}), false);
        assert.equal(used({field: 'a', not: ['url']}, {a: 'text'}), true);
        assert.equal(used({field: 'a', above: 1}, {a: '1'}), false);
        assert.equal(used({field: 'a', above: 1}, {a: '2'}), true);
        assert.equal(used({field: 'a', notAbove: 1}, {a: '2'}), false);
        assert.equal(used({all: [{field: 'a'}, {field: 'b'}]}, {a: 'x'}), false);
    });

    test('a variable, known only in the run, keeps the field unless read literally', () => {
        assert.equal(used({field: 'a', is: ['url']}, {a: '{var:mode}'}), true);
        assert.equal(used({field: 'a', is: ['url'], literal: true}, {a: '{var:mode}'}), false);
    });
});

test('isFieldChanged compares with what a new step starts with', () => {
    assert.equal(isFieldChanged({type: 'number', default: 500}, '500'), false);
    assert.equal(isFieldChanged({type: 'boolean'}, 'false'), false);
    assert.equal(isFieldChanged({type: 'string', initial: 'load'}, ''), true);
});

test('timeInWords says a time from a second up', () => {
    assert.equal(timeInWords('500'), '');
    assert.equal(timeInWords('10000'), '10 s');
    assert.equal(timeInWords('90500'), '1 min 30.5 s');
    assert.equal(timeInWords('600', 's'), '10 min');
    assert.equal(timeInWords('{var:t}'), '');
});

describe('stepNumber', () => {
    test('moves by the step, and stops at the limits', () => {
        assert.equal(stepNumber('1000', 1, {step: 500}), 1500);
        assert.equal(stepNumber('300', -1, {step: 500}), 0);
        assert.equal(stepNumber('8', 1, {max: 8}), 8);
        assert.equal(stepNumber('0.2', 1, {step: 0.1}), 0.3);
    });

    test('starts an empty field from its usual value, and leaves a variable alone', () => {
        assert.equal(stepNumber('', 1, {step: 500, from: 1000}), 1500);
        assert.equal(stepNumber('{var:t}', 1), null);
    });
});
