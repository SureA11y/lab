'use strict';

const {describe, test} = require('node:test');
const assert = require('node:assert/strict');

const {_forEachGetOwnLabel, buildForEachElementPlan, _forEachFindHandleForPlanItem} = require('./for-each');

const SEL = 'tree-node[aria-level="1"]';

function text(value) {
    return {nodeType: 3, nodeValue: value};
}

function el(tagName, attrs, children = []) {
    return {
        nodeType: 1,
        tagName,
        childNodes: children,
        getAttribute: (name) => (Object.hasOwn(attrs, name) ? attrs[name] : null),
        get textContent() {
            return children.map(c => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join('');
        }
    };
}

// A menu section: its label button, and its items in a role="group" list once rendered.
function section(label, items) {
    const children = [el('BUTTON', {}, [el('SPAN', {}, [text(label)]), el('SPAN', {}, [text(' contains updates')])])];
    if (items) {
        children.push(el('DIV', {role: 'group'}, items.map(item => el('TREE-NODE', {}, [el('A', {href: `#/${item}`}, [text(item)])]))));
    }
    return el('TREE-NODE', {'aria-level': '1'}, children);
}

function pageOf(nodes) {
    return {
        $$: async (sel) => {
            assert.equal(sel, SEL);
            return nodes.map(node => ({node, evaluate: async (fn, ...args) => fn(node, ...args), dispose: async () => {}}));
        }
    };
}

const OPTS = {reverse: false, dedupeBy: 'href', onlyVisible: false};

describe('forEachElement plan items on worker pages', () => {
    test('a target\'s own label leaves out nested items and role="group" subtrees', async () => {
        const node = el('TREE-NODE', {}, [
            text('Components '),
            el('SPAN', {}, [text('new')]),
            el('TREE-NODE', {}, [text('Button')]),
            el('DIV', {role: 'group'}, [text('Card')])
        ]);
        assert.equal(await _forEachGetOwnLabel({evaluate: async (fn) => fn(node)}), 'Components new');
    });

    test('a link has no own label: its href already identifies it', async () => {
        const link = el('A', {href: '#/x'}, [text('X')]);
        assert.equal(await _forEachGetOwnLabel({evaluate: async (fn) => fn(link)}), '');
    });

    test('a section shown expanded on the worker page is found by its own label, not by position', async () => {
        const plan = await buildForEachElementPlan(pageOf([section('UI Elements', null), section('Theming', null)]), SEL, OPTS);
        const worker = [section('Search', null), section('UI Elements', ['Button', 'Card']), section('Theming', null)];

        const found = await _forEachFindHandleForPlanItem(pageOf(worker), SEL, plan[0], OPTS);

        assert.equal(found.node, worker[1]);
    });

    test('sections with the same label are told apart by which occurrence they are', async () => {
        const plan = await buildForEachElementPlan(pageOf([section('Overview', ['A']), section('Overview', ['B'])]), SEL, OPTS);
        const worker = [section('Overview', ['A', 'A2']), section('Overview', ['B', 'B2'])];

        const found = await _forEachFindHandleForPlanItem(pageOf(worker), SEL, plan[1], OPTS);

        assert.equal(plan[1].occurrence, 1);
        assert.equal(found.node, worker[1]);
    });
});
