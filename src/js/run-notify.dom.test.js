'use strict';

// The run notifier (run-notify.js): one choice, kept in this browser, behind
// every "Notify me when runs finish" switch; a notification only while the
// page is not on screen.

const {test, describe, before, beforeEach} = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

let createRunNotifier;
let NOTIFY_TAG;

before(async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    ({createRunNotifier, NOTIFY_TAG} = await import('./run-notify.js'));
});

beforeEach(() => {
    document.body.innerHTML = '';
});

function fakeNotifications(permission, answer = permission) {
    const shown = [];
    function N(title, opts) { shown.push({title, ...opts}); }
    N.permission = permission;
    N.requestPermission = async () => { N.permission = answer; return answer; };
    return {N, shown};
}

function memoryStorage(initial = {}) {
    const m = new Map(Object.entries(initial));
    return {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v))};
}

function fakeDoc(hidden) {
    return {hidden};
}

function box() {
    const label = document.createElement('label');
    label.hidden = true;
    const input = document.createElement('input');
    input.type = 'checkbox';
    label.append(input, ' Notify me when runs finish');
    document.body.append(label);
    return input;
}

async function flip(input) {
    input.checked = !input.checked;
    input.dispatchEvent(new window.Event('change'));
    await new Promise((r) => setTimeout(r, 0));
}

describe('run notifier', () => {
    test('notifies only while the page is not on screen, the choice is on and the browser allows it', () => {
        const on = memoryStorage({'a11y-queue-notify': 'on'});
        const granted = fakeNotifications('granted');
        assert.equal(createRunNotifier({doc: fakeDoc(true), notifications: granted.N, storage: on}).notify('Run finished', 'Checkout'), true);
        assert.deepEqual(granted.shown, [{title: 'Run finished', body: 'Checkout', tag: NOTIFY_TAG}]);

        const cases = [
            [fakeDoc(false), fakeNotifications('granted').N, on, 'page on screen'],
            [fakeDoc(true), fakeNotifications('granted').N, memoryStorage(), 'not chosen'],
            [fakeDoc(true), fakeNotifications('denied').N, on, 'not allowed'],
            [fakeDoc(true), null, on, 'no notifications in this browser'],
        ];
        for (const [doc, notifications, storage, why] of cases) {
            assert.equal(createRunNotifier({doc, notifications, storage}).notify('Run finished'), false, why);
        }
    });

    test('a browser that throws on a notification is no error', () => {
        function Throwing() { throw new Error('no'); }
        Throwing.permission = 'granted';
        const n = createRunNotifier({doc: fakeDoc(true), notifications: Throwing, storage: memoryStorage({'a11y-queue-notify': 'on'})});
        assert.equal(n.notify('Run finished'), false);
    });

    test('a switch is hidden where the browser cannot notify', () => {
        const input = box();
        createRunNotifier({doc: document, notifications: null, storage: memoryStorage()}).bindToggle(input);
        assert.equal(input.closest('label').hidden, true);
        const other = box();
        createRunNotifier({doc: document, notifications: fakeNotifications('default').N, storage: memoryStorage()}).bindToggle(other);
        assert.equal(other.closest('label').hidden, false);
    });

    test('turning one switch on asks the browser once and turns every switch on', async () => {
        const {N} = fakeNotifications('default', 'granted');
        const storage = memoryStorage();
        const said = [];
        const n = createRunNotifier({doc: document, notifications: N, storage});
        const run = box();
        const queue = box();
        n.bindToggle(run, (m, kind) => said.push([m, kind]));
        n.bindToggle(queue);
        await flip(run);
        assert.equal(storage.getItem('a11y-queue-notify'), 'on');
        assert.deepEqual([run.checked, queue.checked], [true, true]);
        assert.match(said.at(-1)[0], /notified when runs finish/);

        await flip(queue);
        assert.equal(storage.getItem('a11y-queue-notify'), 'off');
        assert.deepEqual([run.checked, queue.checked], [false, false]);
    });

    test('a refusal turns the switch back off and says how to allow it', async () => {
        const storage = memoryStorage();
        const said = [];
        const input = box();
        createRunNotifier({doc: document, notifications: fakeNotifications('default', 'denied').N, storage})
            .bindToggle(input, (m, kind) => said.push([m, kind]));
        await flip(input);
        assert.equal(input.checked, false);
        assert.equal(storage.getItem('a11y-queue-notify'), 'off');
        assert.deepEqual(said.at(-1), ['The browser does not allow notifications for this page. You can allow them in its site settings.', 'error']);
    });

    test('a choice made earlier shows as on, unless the browser no longer allows it', () => {
        const stored = memoryStorage({'a11y-queue-notify': 'on'});
        const input = box();
        createRunNotifier({doc: document, notifications: fakeNotifications('granted').N, storage: stored}).bindToggle(input);
        assert.equal(input.checked, true);
        const revoked = box();
        createRunNotifier({doc: document, notifications: fakeNotifications('denied').N, storage: stored}).bindToggle(revoked);
        assert.equal(revoked.checked, false);
    });
});
