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

// An item with nothing to identify it by: no href and no text.
function blank(visible = true) {
    const node = el('TREE-NODE', {'aria-level': '1'});
    node.getBoundingClientRect = () => (visible ? {width: 10, height: 10, top: 0, left: 0, bottom: 10, right: 10} : {width: 0, height: 0, top: 0, left: 0, bottom: 0, right: 0});
    node.__visible = visible;
    return node;
}

function withDomGlobals(work) {
    const keys = ['getComputedStyle', 'window'];
    const saved = keys.map(k => [k, Object.hasOwn(global, k), global[k]]);
    global.getComputedStyle = (node) => ({display: node.__visible === false ? 'none' : 'block', visibility: 'visible'});
    global.window = {innerWidth: 1000, innerHeight: 800};
    return Promise.resolve().then(work).finally(() => {
        for (const [k, had, v] of saved) {
            if (had) global[k] = v; else delete global[k];
        }
    });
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

    test('with reverse, an item found only by position is the same item on the worker page', async () => {
        const nodes = [blank(), blank(), blank()];
        const plan = await buildForEachElementPlan(pageOf(nodes), SEL, {...OPTS, reverse: true});

        const found = await _forEachFindHandleForPlanItem(pageOf(nodes), SEL, plan[0], {...OPTS, reverse: true});

        assert.equal(found.node, nodes[2]);
    });

    test('with onlyVisible, a hidden item before the target does not shift its position', async () => {
        const nodes = [blank(false), blank(), blank()];
        const opts = {...OPTS, onlyVisible: true};
        const plan = await withDomGlobals(() => buildForEachElementPlan(pageOf(nodes), SEL, opts));

        const found = await withDomGlobals(() => _forEachFindHandleForPlanItem(pageOf(nodes), SEL, plan[1], opts));

        assert.equal(plan.length, 2);
        assert.equal(found.node, nodes[2]);
    });
});
