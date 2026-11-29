'use strict';

// Phase 2 (raise.js): which criteria a step asks for, a place's status from
// the AI's answer, and the pass keeping every place asked, apart from the
// findings.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { raiseCriteriaOf, statusOf } = require('./raise');
const { answerCantTells } = require('./index');

test('a step asks for built criteria only; "reading" is the first group', () => {
    assert.deepEqual(raiseCriteriaOf(undefined), []);
    assert.deepEqual(raiseCriteriaOf(['3.1.2', '9.9.9', '3.1.2']), ['3.1.2']);
    assert.deepEqual(raiseCriteriaOf('reading'), ['3.1.2', '1.3.3', '3.3.2', '1.3.1']);
    assert.deepEqual(raiseCriteriaOf('3.1.2, 1.3.3, 3.3.2, 1.3.1, 9.9.9'), ['3.1.2', '1.3.3', '3.3.2', '1.3.1']);
});

test('raised only for a sure fail whose quote is in the text', () => {
    const text = 'Our motto: la vie est belle, every day.';
    assert.equal(statusOf({ provenance: 'ai-supported', verdict: 'fail', quote: 'La vie  est belle' }, text), 'raised');
    assert.equal(statusOf({ provenance: 'ai-supported', verdict: 'fail', quote: 'carpe diem' }, text), 'quote-not-found');
    assert.equal(statusOf({ provenance: 'ai-supported', verdict: 'fail', quote: 'Our motto: la vie…' }, text), 'raised', 'a shortened quote');
    assert.equal(statusOf({ provenance: 'ai-supported', verdict: 'fail' }, text), 'quote-not-found');
    assert.equal(statusOf({ provenance: 'ai-supported', verdict: 'pass' }, text), 'not-raised');
    assert.equal(statusOf({ provenance: 'unresolved', verdict: 'fail', quote: 'la vie' }, text), 'unresolved');
});

test('images of text: words read from the picture raise only when the picture was sent', () => {
    const entry = { quoteFromPicture: true };
    assert.equal(statusOf({ provenance: 'ai-supported', verdict: 'fail', quote: 'Spring sale', pictureSent: true }, 'banner', entry), 'raised');
    assert.equal(statusOf({ provenance: 'ai-supported', verdict: 'fail', quote: 'Spring sale' }, 'banner', entry), 'unresolved');
    assert.equal(statusOf({ provenance: 'ai-supported', verdict: 'fail', pictureSent: true }, 'banner', entry), 'unresolved');
    assert.equal(statusOf({ provenance: 'ai-supported', verdict: 'pass', pictureSent: true }, 'banner', entry), 'not-raised');
});

test('the pass asks about each place the finder picks, keeps them apart from the findings, and never passes a criterion', async () => {
    const places = [
        { selector: '#a', html: '<p id="a">Nous livrons partout en France et en Belgique.</p>', text: 'Nous livrons partout en France et en Belgique.', facts: { lang: 'en', pageLang: 'en', guess: { by: 'words', language: 'fr' } } },
        { selector: '#b', html: '<p id="b">Café Rouge is our partner.</p>', text: 'Café Rouge is our partner.', facts: { lang: 'en', pageLang: 'en', guess: { by: 'words', language: 'fr' } } },
    ];
    // A page whose evaluate returns the places for the finder, and nothing else.
    const page = { url: () => 'https://shop.example/p', evaluate: async (fn) => (fn.name === 'languageOfPartsInPage' ? places : null) };
    const prompts = [];
    const provider = { name: 't', model: 't', ask: async (p) => { prompts.push(p); return /Nous livrons/.test(p) ? '{"verdict":"fail","confidence":0.9,"rationale":"French","quote":"Nous livrons partout en France"}' : '{"verdict":"pass","confidence":0.9,"rationale":"a name"}'; } };
    const canonical = { findings: [] };
    const s = await answerCantTells({ page, canonical, provider, options: { raise: ['3.1.2'] }, env: {} });
    assert.deepEqual(s.raised, { criteria: ['3.1.2'], places: 2, asked: 2, raised: 1, quoteNotFound: 0 });
    assert.deepEqual(canonical.aiRaised.map((r) => [r.selector, r.status, r.sc]), [['#a', 'raised', '3.1.2'], ['#b', 'not-raised', '3.1.2']]);
    assert.equal(canonical.aiRaised[0].ai.quote, 'Nous livrons partout en France');
    assert.deepEqual(canonical.findings, [], 'nothing joins the findings');
    assert.match(prompts[0], /"quote"/);
});

test('group 2: a repeated navigation in another order, and the same link named differently, are places; additions and other kinds are not', () => {
    const { comparePages, raiseCriteriaOf } = require('./raise');
    assert.deepEqual(raiseCriteriaOf('pages'), ['3.2.3', '3.2.4', '2.4.5', '3.2.6']);
    const link = (h, n) => ({ href: 'https://s/' + h, name: n });
    const a = { url: 'https://s/a', navs: [{ selector: 'nav', links: [link('', 'Home'), link('shop', 'Shop'), link('blog', 'Blog'), link('help', 'Help')] }],
        components: [{ selector: '#c', href: 'https://s/contact', name: 'Contact us', kind: 'text link' }, { selector: '#l', href: 'https://s/', name: 'Demo Shop home', kind: 'image link' }] };
    const b = { url: 'https://s/b', navs: [{ selector: 'nav', links: [link('', 'Home'), link('blog', 'Blog'), link('shop', 'Shop'), link('help', 'Help')] }],
        components: [{ selector: '#c', href: 'https://s/contact', name: 'Get in touch', kind: 'text link' }, { selector: '#h', href: 'https://s/', name: 'Home', kind: 'text link' }] };
    const c = { url: 'https://s/c', navs: [{ selector: 'nav', links: [link('', 'Home'), link('shop', 'Shop'), link('blog', 'Blog'), link('new', 'New'), link('help', 'Help')] }],
        components: [{ selector: '#c', href: 'https://s/contact', name: 'Contact  us!', kind: 'text link' }] };
    const nav = comparePages('3.2.3', b, [a]);
    assert.equal(nav.length, 1);
    assert.deepEqual([nav[0].facts.shared, nav[0].facts.sharedThere], [['Home', 'Blog', 'Shop', 'Help'], ['Home', 'Shop', 'Blog', 'Help']]);
    assert.deepEqual(comparePages('3.2.3', c, [a]), [], 'a link added, the same order');
    const ids = comparePages('3.2.4', b, [a]);
    assert.deepEqual(ids.map((x) => [x.selector, x.facts.here, x.facts.there]), [['#c', 'Get in touch', 'Contact us']], 'the text "Home" is not compared with the logo image link');
    assert.deepEqual(comparePages('3.2.4', c, [a]), [], 'the same name, up to case and punctuation');
    assert.deepEqual(comparePages('3.2.3', a, []), [], 'the first page has nothing to compare with');
});

test('group 2: help that moves to another region, or changes order, is a place; help in the same place is not', () => {
    const { comparePages } = require('./raise');
    const h = (kind, name, href, region, selector) => ({ kind, name, href, region, selector });
    const a = { url: 'https://s/a', help: [h('help', 'Help', 'https://s/help', 'header', '#h'), h('phone', 'Call 0123', 'tel:0123', 'footer', '#p')] };
    const b = { url: 'https://s/b', help: [h('phone', 'Call 0123', 'tel:0123', 'footer', '#p'), h('help', 'Help', 'https://s/help', 'footer', '#h2')] };
    const c = { url: 'https://s/c', help: [h('help', 'Help', 'https://s/help', 'header', '#h'), h('phone', 'Call 0123', 'tel:0123', 'footer', '#p')] };
    const moved = comparePages('3.2.6', b, [a]);
    assert.ok(moved.some((x) => x.selector === '#h2' && x.facts.there.join() === 'Help (header),Call 0123 (footer)'));
    assert.deepEqual(comparePages('3.2.6', c, [a]), []);
});
