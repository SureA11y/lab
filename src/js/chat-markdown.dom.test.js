'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

let html;
before(async () => {
    const { renderMarkdown } = await import('./chat-markdown.js');
    const doc = new JSDOM('').window.document;
    html = (text, options = {}) => {
        const box = doc.createElement('div');
        box.append(renderMarkdown(text, { doc, ...options }));
        return box.innerHTML;
    };
});

test('headings, paragraphs and emphasis', () => {
    assert.equal(html('# One\ntext **bold *both*** and *em* and `a*b`'), '<h3>One</h3><p>text <strong>bold <em>both</em></strong> and <em>em</em> and <code>a*b</code></p>');
    assert.equal(html('a\nb\n\nc'), '<p>a b</p><p>c</p>');
    assert.equal(html('2 * 3 * 4 and snake_case_name'), '<p>2 * 3 * 4 and snake_case_name</p>');
});

test('lists, nested and loose', () => {
    assert.equal(html('- a\n- b\n  - c\n- d'), '<ul><li>a</li><li>b<ul><li>c</li></ul></li><li>d</li></ul>');
    assert.equal(html('1. a\n\n2. b\n   more\n\nafter'), '<ol><li>a</li><li>b more</li></ol><p>after</p>');
    assert.equal(html('3. c'), '<ol start="3"><li>c</li></ol>');
    assert.equal(html('1. a\n   - b\n\n   ```\n   x\n   ```\n2. c'), '<ol><li>a<ul><li>b</li></ul><pre><code>x</code></pre></li><li>c</li></ol>');
});

test('code blocks and tables', () => {
    assert.equal(html('```html\n<b>*x*</b>\n```'), '<pre><code>&lt;b&gt;*x*&lt;/b&gt;</code></pre>');
    assert.equal(html('| A | B |\n|---|:-:|\n| 1 | `2` |'),
        '<div class="chat-table"><table><thead><tr><th scope="col">A</th><th scope="col">B</th></tr></thead><tbody><tr><td>1</td><td><code>2</code></td></tr></tbody></table></div>');
});

test('HTML and pictures stay as text, and nothing is loaded', () => {
    assert.equal(html('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
    assert.equal(html('![a](https://example.com/a.png)'), '<p>![a](https://example.com/a.png)</p>');
});

test('a link is what linkFor gives, or its words and address', () => {
    assert.equal(html('[a](javascript:alert) [b](https://example.com)'), '<p><span>a (javascript:alert)</span> <span>b (https://example.com)</span></p>');
    assert.equal(html('[a](#occ_none)'), '<p><span>a</span></p>');
    assert.equal(html('see [it](#occ_1).', { linkFor: (address) => (address === '#occ_1' ? 'LINK' : null) }), '<p>see LINK.</p>');
});

test('an answer still being written draws as far as it goes', () => {
    for (const text of ['', '**bol', '```\nx', '- ', '| a |\n|', '[a](#occ', '1.']) assert.equal(typeof html(text), 'string');
});
