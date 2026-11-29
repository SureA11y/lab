'use strict';

// Real-Chrome check of the AI pass: it reads the page around an element, and
// drops its answers if it changed the page. Needs Chrome (via Puppeteer).

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

const { answerCantTells } = require('./index');

let browser;
before(async () => { browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] }); });
after(async () => { if (browser) await browser.close().catch(() => {}); });

const HTML = '<title>Cart - Shop</title><h1>Cart</h1><ul><li><a href="/p"><img id="i" src="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27/%3E" alt="Shoes"></a></li></ul>';

function canonical() {
    return { findings: [{ outcome: 'cantTell', occurrences: [{
        atomicCheckId: 'img-alt-quality', occurrenceOutcome: 'cantTell', target: ['#i'], html: '<img id="i" alt="Shoes">', failureSummary: 'check alt',
    }] }] };
}

test('the model is given the page around the element, and its answer is attached', async () => {
    const page = await browser.newPage();
    await page.setContent(HTML);
    let prompt = '';
    const c = canonical();
    await answerCantTells({ page, canonical: c, provider: { ask: async (p) => { prompt = p; return '{"verdict":"pass","confidence":0.9,"rationale":"ok"}'; } } });
    assert.match(prompt, /<li><a href=/);
    assert.equal(c.findings[0].occurrences[0].ai.provenance, 'ai-supported');
    await page.close();
});

test('a pass that changes the page keeps no answers and says so', async () => {
    const page = await browser.newPage();
    await page.setContent(HTML);
    const c = canonical();
    const provider = { ask: async () => { await page.evaluate(() => { document.body.append(document.createElement('p')); }); return '{"verdict":"pass","confidence":0.9,"rationale":"ok"}'; } };
    const s = await answerCantTells({ page, canonical: c, provider });
    assert.equal(s.stateDrift, 'detected');
    assert.equal(c.findings[0].occurrences[0].ai, undefined);
    await page.close();
});

test('the facts a person would read off the element are read from the page', async () => {
    const { readFacts } = require('./evidence');
    const page = await browser.newPage();
    await page.setContent('<h2>Shoes</h2><a href="/p"><img id="i" src="data:," alt="Canvas shoes"></a><a href="/q">More</a><a href="/r">More</a><button id="b"><svg aria-hidden="true" width="8" height="8"></svg></button>');
    const img = await readFacts(page, '#i');
    assert.equal(img.alt, 'Canvas shoes');
    assert.equal(img.control.href, '/p');
    assert.deepEqual(img.accessibleName, { role: 'image', name: 'Canvas shoes' });
    assert.equal(img.nearestHeadingBefore, 'Shoes');
    const button = await readFacts(page, '#b');
    assert.equal(button.accessibleName.name, '');
    const more = await readFacts(page, 'a[href="/q"]');
    assert.deepEqual(more.sameTextLinks, { others: 1, distinctTargets: ['/r'] });
    assert.equal(await readFacts(page, '#nothing'), null);
    await page.close();
});

test("the pass takes a picture of a shown element without moving the page, and keeps it out of the prompt", async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 800, height: 400 });
    await page.setContent('<div style="height:900px">top</div><p id="i" style="font-size:30px">Down below</p><p id="h" style="display:none">hidden</p>');
    await page.evaluate(() => window.scrollTo(0, 0));
    let prompt = "";
    const c = { findings: [{ outcome: "cantTell", occurrences: [
        { atomicCheckId: "p-as-heading", occurrenceOutcome: "cantTell", target: ["#i"], html: '<p id="i">Down below</p>', failureSummary: "x" },
        { atomicCheckId: "p-as-heading", occurrenceOutcome: "cantTell", target: ["#h"], html: '<p id="h">hidden</p>', failureSummary: "x" },
    ] }] };
    const s = await answerCantTells({ page, canonical: c, provider: { ask: async (p) => { prompt += p; return '{"verdict":"pass","confidence":0.9,"rationale":"ok"}'; } } });
    assert.equal(s.stateDrift, "none");
    const [shown, hidden] = c.findings[0].occurrences;
    assert.match(shown.ai.evidence.screenshot, /^data:image\/jpeg;base64,/);
    assert.equal(hidden.ai.evidence.screenshot, undefined);
    assert.doesNotMatch(prompt, /base64/);
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    await page.close();
});

test('with pictures allowed, an image question sends its picture; one showing a typed value never', async () => {
    const page = await browser.newPage();
    await page.setContent(`<title>Sign in</title><p><img id="i" src="${'data:image/svg+xml,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='40' height='20'><rect width='40' height='20' fill='red'/></svg>")}" alt="Red" width="40" height="20"></p>
        <p id="f"><input type="image" id="go" alt="Go" src="${'data:image/svg+xml,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='40' height='20'><text y='15'>Go</text></svg>")}" width="40" height="20"> <input id="pw" type="password" value="secret1"></p>`);
    const got = [];
    const c = { findings: [{ outcome: 'cantTell', occurrences: [
        { atomicCheckId: 'img-alt-quality', occurrenceOutcome: 'cantTell', target: ['#i'], html: '<img id="i" alt="Red">', failureSummary: 'x' },
        { atomicCheckId: 'control-name-title-only', occurrenceOutcome: 'cantTell', target: ['#f'], html: '<p id="f">', failureSummary: 'x' },
    ] }] };
    const provider = { ask: async (prompt, o) => { got.push(o.picture); return '{"verdict":"pass","confidence":0.9,"rationale":"ok"}'; } };
    const s = await answerCantTells({ page, canonical: c, provider, options: { pictures: true }, env: { A11Y_AI_PICTURES: 'on' } });
    assert.equal(s.stateDrift, 'none');
    assert.match(got[0], /^data:image\/jpeg;base64,/);
    assert.equal(got[1], null, 'the paragraph holds a password field');
    const [img, form] = c.findings[0].occurrences;
    assert.equal(img.ai.pictureSent, true);
    assert.match(form.ai.evidence.pictureNotSent, /typed/);
    assert.match(form.ai.evidence.screenshot, /^data:image/, 'kept for the review');
    await page.close();
});

test('with forms allowed, a paste is tried and the page put back; the field\'s texts are read', async () => {
    const page = await browser.newPage();
    await page.setContent(`<title>Sign in</title><form>
        <p><label for="pw">Password</label> <input id="pw" type="password" autocomplete="current-password" onpaste="return false"></p>
        <p><label for="pw2">Password again</label> <input id="pw2" type="password" autocomplete="new-password" onpaste="checkPaste(event)"></p>
        <p id="otp">Code <input class="d" maxlength="1" autocomplete="one-time-code" onpaste="spread(event)"><input class="d" maxlength="1"><input class="d" maxlength="1"><input class="d" maxlength="1"></p>
        <p><label for="mail">Email</label> <input id="mail" aria-invalid="true" aria-describedby="mail-hint"> <span id="mail-hint">We never share it.</span> <span style="color:#b00">Enter an email address like name@example.com</span></p>
      </form>
      <script>
        function checkPaste(e) { console.log('pasted'); }
        function spread(e) { e.preventDefault(); const t = e.clipboardData.getData('text'); [...document.querySelectorAll('.d')].forEach((b, i) => { b.value = t[i] || ''; }); }
      </script>`);
    const got = {};
    const provider = { name: 't', model: 't', answer: async (q) => { got[q.element.selector] = q.evidence; return { verdict: 'unsure', confidence: 0 }; } };
    const occ = (check, sel) => ({ atomicCheckId: check, occurrenceOutcome: 'cantTell', target: [sel], html: '<input>', failureSummary: 'x' });
    const c = { findings: [{ outcome: 'cantTell', occurrences: [occ('password-paste-enabled', '#pw'), occ('password-paste-enabled', '#pw2'), occ('password-paste-enabled', '#otp > input:nth-of-type(1)'), occ('invalid-field-error-message', '#mail')] }] };
    const s = await answerCantTells({ page, canonical: c, provider, options: { forms: true }, env: { A11Y_AI_FORM_HOSTS: 'not-this.test' } });
    assert.deepEqual(s.forms, { allowed: false, probed: 0 }, 'about:blank is no listed host');
    assert.equal(got['#pw'].paste, undefined);
    assert.equal(got['#pw'].field.onpaste, 'return false', 'the handler is read without trying');
    // The page's address is not on a host, so the probe itself is tried directly.
    const { collectEvidence } = require('./evidence');
    const ev = async (sel) => (await collectEvidence(page, { target: [sel], html: '' }, ['paste', 'field'], { forms: true }));
    assert.deepEqual((await ev('#pw')).paste, { tried: true, cancelled: true, filledByPage: false, boxes: 4, alerted: false });
    assert.equal((await ev('#pw2')).paste.cancelled, false);
    const otp = (await ev('#otp > input:nth-of-type(1)')).paste;
    assert.equal(otp.cancelled, true);
    assert.equal(otp.filledByPage, true);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.d')].map((b) => b.value)), ['', '', '', ''], 'put back');
    const mail = got['#mail'].field;
    assert.deepEqual(mail.describedBy, [{ id: 'mail-hint', text: 'We never share it.', shown: true, heard: true }]);
    assert.match(mail.groupText, /Enter an email address/);
    assert.equal(mail.hasValue, false);
    await page.close();
});

test('a media question gets the media\'s facts, its section\'s links and where they lead, and the page\'s pause controls', async () => {
    const page = await browser.newPage();
    await page.setContent(`<title>Radio</title><main><p><button onclick="x()">Stop the music</button> <button>Buy</button></p>
        <section><h2>Podcast</h2><audio id="a" controls loop></audio><p><a href="#t">Episode text</a></p></section>
        <section id="t"><p>Anna: Hello. Ben: Hi.</p></section></main>`);
    const { collectEvidence } = require('./evidence');
    const { media } = await collectEvidence(page, { target: ['#a'], html: '' }, ['media']);
    assert.equal(media.tag, 'audio');
    assert.equal(media.loop, true);
    assert.equal(media.controls, true);
    assert.deepEqual(media.sectionLinks, [{ name: 'Episode text', href: '#t', leadsTo: 'Anna: Hello. Ben: Hi.' }]);
    assert.deepEqual(media.pageControls, [{ name: 'Stop the music', nearby: false, onclick: 'x()' }]);
    await page.close();
});

test('the language-of-parts finder picks text in another language or script, not the page\'s own or text with its own lang', async () => {
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><title>Shop</title><main>
        <p id="en">Our garden tools are made to last, and we deliver them to your door.</p>
        <p id="fr">Nous livrons partout en France et en Belgique, avec le sourire.</p>
        <p id="fr-marked" lang="fr">Nous livrons partout en France et en Belgique, avec le sourire.</p>
        <p id="mix">Our motto is <i id="it">la vie est belle et la terre est douce</i> for every gardener.</p>
        <p><a id="ru" href="/ru">Русский язык</a> <a id="name" href="/fr">Café Rouge</a></p>
      </main></html>`);
    const { findCandidates } = require('./raise');
    const found = await findCandidates(page, '3.1.2');
    const sel = found.map((f) => f.selector);
    assert.ok(sel.includes('#fr'), sel.join(' '));
    assert.ok(sel.includes('#it'), 'the inline passage, not its paragraph');
    assert.ok(!sel.includes('#mix'));
    assert.ok(sel.includes('#ru'), 'another script');
    for (const s of ['#en', '#name']) assert.ok(!sel.includes(s), s);
    assert.equal(found.find((f) => f.selector === '#fr-marked').facts.guess.by, 'declared', 'a part with its own lang is asked whether it is right');
    assert.equal(found.find((f) => f.selector === '#fr').facts.guess.language, 'fr');
    assert.equal(found.find((f) => f.selector === '#ru').facts.guess.script, 'Cyrillic');
    await page.close();
});

test('the language-of-parts finder leaves page-level language problems to 3.1.1, and one-letter words out', async () => {
    const page = await browser.newPage();
    const run = async (html) => { await page.setContent(html); const { findCandidates } = require('./raise'); return (await findCandidates(page, '3.1.2')).map((f) => f.selector); };
    const english = '<p id="a">Our garden tools are made to last, and we deliver them to your door with care.</p><p id="b">The shop is open every day of the week, and you can call us at any time.</p>';
    assert.deepEqual(await run(`<html><title>x</title><body>${english}</body></html>`), [], 'no lang: English text compared with the page\'s evident language');
    assert.deepEqual(await run(`<html><title>x</title><body>${english}<p id="es2">Accesible Universidad es una universidad ficticia, y esta es su página de ficción para la gente.</p></body></html>`), ['#es2'], 'no lang: a Spanish passage still stands out');
    assert.deepEqual(await run(`<html lang="fr"><title>x</title><body>${english}</body></html>`), [], 'the whole page in English under lang="fr"');
    assert.deepEqual(await run('<html lang="en"><title>x</title><body><p id="c">Call the hotline: C-H-O-K-E or 269 24653 for advice.</p></body></html>'), []);
    assert.deepEqual(await run(`<html lang="en"><title>x</title><body>${english}<p>As they say, <span id="bad" lang="french">la vie est belle et la terre est douce pour nous</span>.</p></body></html>`), ['#bad'], 'an invalid lang declares nothing');
        const gov = (span) => `<html lang="en"><title>x</title><body><main><p id="p">Mother, he's asking you to go. He's saying, ${span}</p></main></body></html>`;
    assert.deepEqual(await run(gov('"Allons, Madame plaisante!"')), ['#p'], 'a quoted phrase with no English words');
    assert.deepEqual(await run(gov('<span id="s" lang="frrr">"Allons, Madame plaisante!"</span>')), ['#s'], 'an invalid lang');
    assert.deepEqual(await run(gov('<span id="s" lang="es">"Allons, Madame plaisante!"</span>')), ['#s'], 'a declared lang, to check');
    assert.deepEqual(await run(gov('"Come on, he is joking"')), [], 'an English quotation');
        const mixed = await run(`<html lang="en"><title>x</title><body>${english}<p id="es">Accesible Universidad es una universidad ficticia, y esta es su página de ficción para la gente.</p></body></html>`);
    assert.deepEqual(mixed, ['#es']);
    await page.close();
});

test('the sensory-characteristics finder picks instructions that point by colour, shape or position, not a product\'s colours', async () => {
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><title>Basket</title><main><form>
        <p id="a">When your basket is ready, click the green button to continue.</p>
        <p id="b">The times are in the box on the right.</p>
        <p id="c">Choose the red or the green watering can: both hold ten litres.</p>
        <p id="d">Our shop opened in 1998 and sells garden tools.</p>
        <p><button type="button">Continue</button></p></form></main></html>`);
    const { findCandidates } = require('./raise');
    const found = await findCandidates(page, '1.3.3');
    assert.deepEqual(found.map((f) => f.selector), ['#a', '#b']);
    assert.deepEqual(found[0].facts.words, { colour: ['green'] });
    assert.deepEqual(found[0].facts.controls, [{ tag: 'button', name: 'Continue' }]);
    await page.close();
});

test('the format-instructions finder picks fields that expect a format with none shown in their label or description', async () => {
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><title>Details</title><main><form>
        <p><label for="dob">Date of birth</label> <input id="dob" pattern="\\d{2}/\\d{2}/\\d{4}"></p>
        <fieldset><legend>Start</legend><p>For example, 27 3 2026</p><p><label for="start">Start date</label> <input id="start"></p></fieldset>
        <p><label for="ref">Order reference, for example 12345678</label> <input id="ref" pattern="\\d{8}"></p>
        <p><label for="addr">Billing address postcode</label> <input id="addr" autocomplete="postal-code" value="SW1A 1AA"></p>
        <p><label for="mail">Email address</label> <input id="mail" type="email"></p>
        <p><label for="name">Your name</label> <input id="name"></p></form></main></html>`);
    const { findCandidates } = require('./raise');
    const found = await findCandidates(page, '3.3.2');
    assert.deepEqual(found.map((f) => f.selector), ['#dob', '#start', '#addr']);
    assert.match(found[1].facts.rowText, /For example, 27 3 2026/, 'the group\'s hint is read');
    assert.doesNotMatch(JSON.stringify(found), /SW1A/, 'never the value');
    await page.close();
});

test('the visual-structure finder picks lists made of text and grids of boxes, not real lists, tables or navigation', async () => {
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><title>x</title><style>.g > div { display: flex } .g > div > div { width: 100px }</style><main>
        <p id="br">* apple<br>* orange<br>* pear</p>
        <div id="ps"><p>1. Fill the tray.</p><p>2. Sow the seeds.</p></div>
        <ul><li>- real</li><li>- list</li></ul>
        <nav><p>• Home</p><p>• Shop</p></nav>
        <p>- A sentence that starts with a dash, alone.</p>
        <div class="g" id="grid"><div><div>Tray</div><div>Price</div></div><div><div>Small</div><div>4 €</div></div></div>
        <table><tr><td>a</td><td>b</td></tr></table>
        <div class="g" id="radios"><div><input type="radio" id="r1"><label for="r1">England</label></div><div><input type="radio" id="r2"><label for="r2">Wales</label></div></div></main></html>`);
    const { findCandidates } = require('./raise');
    const found = await findCandidates(page, '1.3.1');
    assert.deepEqual(found.map((f) => [f.selector, f.facts.kind]).sort(), [['#br', 'text-list'], ['#grid', 'grid'], ['#ps', 'text-list']]);
    assert.deepEqual(found.find((f) => f.selector === '#grid').facts.rows, [['Tray', 'Price'], ['Small', '4 €']]);
    await page.close();
});

test('a page\'s facts for group 2: its navigation\'s links in order, and its header and footer links by where they go and their kind', async () => {
    const page = await browser.newPage();
    // Full addresses: a page set with setContent is at about:blank.
    const u = 'https://shop.test';
    await page.setContent(`<html lang="en"><title>x</title><header><a href="${u}/"><img src="data:," alt="Shop home" width="10" height="10"></a> <a href="${u}/delivery">Delivery</a></header>
        <nav aria-label="Main"><a href="${u}/">Home</a> <a href="${u}/tips">Tips</a> <a href="javascript:void(0)">Menu</a></nav><main><a href="${u}/x">In the text</a></main>
        <footer><a href="${u}/contact-form">Contact us</a></footer></html>`);
    const { readPageFacts } = require('./raise');
    const f = await readPageFacts(page);
    assert.deepEqual(f.navs.map((n) => [n.label, n.links.map((l) => l.name)]), [['Main', ['Home', 'Tips']]]);
    assert.deepEqual(f.components.map((c) => [c.name, c.kind]), [['Shop home', 'image link'], ['Delivery', 'text link'], ['Home', 'text link'], ['Tips', 'text link'], ['Contact us', 'text link']]);
    assert.deepEqual(f.help.map((h) => [h.kind, h.name, h.region]), [['contact', 'Contact us', 'footer']]);
    await page.close();
});

test('the multiple-ways finder asks only about a page with fewer than two ways to other pages', async () => {
    const page = await browser.newPage();
    const { findCandidates } = require('./raise');
    const nav = '<nav aria-label="Main"><a href="/a">A</a> <a href="/b">B</a> <a href="/c">C</a></nav>';
    await page.setContent(`<html lang="en"><title>Tips</title>${nav}<main><h1>Tips</h1></main></html>`);
    const one = await findCandidates(page, '2.4.5');
    assert.deepEqual([one.length, one[0].facts.ways, one[0].facts.h1], [1, ['navigation (1)'], 'Tips']);
    await page.setContent(`<html lang="en"><title>Tips</title>${nav}<form role="search"><input type="search"></form><main><h1>Tips</h1></main></html>`);
    assert.deepEqual(await findCandidates(page, '2.4.5'), [], 'navigation and search');
    await page.close();
});

test('the hover walk sees a tooltip component whose trigger is slotted and whose popup is in its shadow root', async () => {
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><body><main><p>Before</p>
        <x-tip content="Saved to your basket"><x-button>Save</x-button></x-tip>
        <script>
        customElements.define('x-button', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open', delegatesFocus: true }).innerHTML = '<button><slot></slot></button>'; } });
        customElements.define('x-tip', class extends HTMLElement {
            constructor() { super(); const r = this.attachShadow({ mode: 'open' }); r.innerHTML = '<style>[part=body]{display:none;position:absolute;background:#333;color:#fff;padding:4px}:host([open]) [part=body]{display:block}</style><slot></slot><div part="body"></div>'; r.querySelector('[part=body]').textContent = this.getAttribute('content');
                this.addEventListener('mouseover', () => this.setAttribute('open', '')); this.addEventListener('mouseout', () => this.removeAttribute('open')); this.addEventListener('focusin', () => this.setAttribute('open', '')); this.addEventListener('focusout', () => this.removeAttribute('open')); }
        });
        </script></main></body></html>`);
    const { hoverWalk } = require('./hover-walk');
    const walk = await hoverWalk(page, { settleMs: 150, persistMs: 300 });
    const t = walk.triggers.find((x) => /x-button/.test(x.selector));
    assert.ok(t, 'the slotted trigger is tried');
    assert.equal(t.content[0].text, 'Saved to your basket');
    assert.equal(t.escapeHides, false, 'nothing hides it on Escape');
    await page.close();
});

test('the submit walk presses submit with fields wrong, stops the request, records the messages and puts the values back', async () => {
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><body><main>
        <form id="a" novalidate action="https://example.invalid/post" method="post"><label for="e">Email</label><input id="e" type="email" aria-describedby="m"><p id="m" hidden></p><button>Go</button></form>
        <form id="b" action="https://example.invalid/post" method="post"><label for="n">Name</label><input id="n" required value="Kim"><button>Go</button></form>
        <form id="c" action="https://example.invalid/post" method="post"><label for="q">Anything</label><input id="q"><button>Go</button></form>
        <script>document.getElementById('a').addEventListener('submit', (e) => { e.preventDefault(); const m = document.getElementById('m'); m.textContent = 'Enter an email address like name@example.com'; m.hidden = false; });</script>
        </main></body></html>`);
    const { submitWalk } = require('./submit-walk');
    const walk = await submitWalk(page, { settleMs: 200 });
    assert.equal(walk.tried, 3);
    const a = walk.forms.find((f) => f.selector === '#a');
    assert.equal(a.fields[0].tried, 'name.example.com');
    assert.match(a.fields[0].describedBy, /name@example.com/);
    const b = walk.forms.find((f) => f.selector === '#b');
    assert.match(b.fields[0].browserMessage, /./);
    assert.ok(b.pictureNotSent, 'a form that held a value sends no picture');
    assert.equal(walk.silent, 1, 'a form that shows nothing (its errors would come from a server) is counted, not asked');
    assert.equal(await page.$eval('#n', (el) => el.value), 'Kim', 'the value is put back');
    assert.match(await page.url(), /^about:blank/, 'nothing left the page');
    await page.close();
});

test('the hover walk measures content on hover: dismissable, hoverable, persistent, and puts the page back', async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 900, height: 700 });
    await page.setContent(`<html lang="en"><title>x</title><style>
        .bad .tooltip { display: none; position: absolute; left: 0; top: 60px; width: 200px; background: #222; color: #fff; }
        .bad:hover .tooltip { display: block; } .bad { position: relative; }
        .gw { position: relative; display: inline-block; } .gt { position: absolute; left: 0; top: 100%; background: #222; color: #fff; width: 200px; }
      </style><main><p class="bad"><button id="bad">Costs<span class="tooltip">Free over 50 €</span></button></p><p>Text under the tooltip, long enough to be covered.</p>
      <p style="margin-top:80px"><span class="gw" id="gw"><button id="good" aria-describedby="gt">Returns</button><span class="gt" id="gt" role="tooltip" hidden>30 days</span></span></p></main>
      <script>const w=document.getElementById('gw'),t=document.getElementById('gt');w.onmouseenter=()=>{t.hidden=false};w.onmouseleave=()=>{t.hidden=true};document.addEventListener('keydown',(e)=>{if(e.key==='Escape')t.hidden=true});</script></html>`);
    const { hoverWalk } = require('./hover-walk');
    const { fingerprint, viewChanges } = require('./evidence');
    const before = await fingerprint(page);
    const w = await hoverWalk(page, { persistMs: 300 });
    const by = Object.fromEntries(w.triggers.map((t) => [t.selector, t]));
    assert.deepEqual([by['#bad'].escapeHides, by['#bad'].hoverable, by['#bad'].persistent], [false, false, true]);
    assert.deepEqual([by['#good'].escapeHides, by['#good'].hoverable, by['#good'].persistent], [true, true, true]);
    assert.deepEqual(viewChanges(before, await fingerprint(page)) || [], [], 'put back');
    await page.close();
});

test('the context walk sees a change of context on focus and on input, stops navigation, and opens no window', async () => {
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><title>x</title><main>
        <a id="w" href="https://shop.test/chat" onfocus="window.open('https://shop.test/chat')">Chat</a>
        <input id="a" aria-label="A" onfocus="document.getElementById('b').focus()"><input id="b" aria-label="B">
        <select id="s" aria-label="Language" onchange="location.href='https://shop.test/de'"><option>en</option><option>de</option></select>
        <input type="checkbox" id="c" aria-label="Quiet"></main></html>`);
    const { contextWalk } = require('./context-walk');
    const focus = await contextWalk(page, { mode: 'focus', settleMs: 150 });
    assert.deepEqual(focus.events.map((e) => [e.selector, e.changes[0].split(' ').slice(0, 2).join(' ')]), [['#w', 'opened a'], ['#a', 'focus moved']]);
    const input = await contextWalk(page, { mode: 'input', settleMs: 150 });
    assert.deepEqual(input.events.map((e) => [e.selector, e.wouldLeave]), [['#s', ['https://shop.test/de']]]);
    assert.equal(await page.$eval('#s', (el) => el.selectedIndex), 0, 'its value put back');
    assert.equal((await browser.pages()).length >= 1 && page.url(), 'about:blank', 'the page stayed');
    await page.close();
});

test('the watch finds what a script moves or updates, with the controls inside it; CSS animations are left out', async () => {
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><title>x</title><style>@keyframes s { to { transform: rotate(360deg) } } .spin { display: inline-block; animation: s 2s linear infinite }</style><main>
        <section id="a" aria-label="Promotions"><p id="t">One</p></section>
        <section id="b" aria-label="News"><p id="u">First</p><button>Pause news</button></section>
        <p>Still <span class="spin">*</span></p></main>
        <script>let i = 0; setInterval(() => { i++; document.getElementById('t').textContent = 'Offer ' + i; document.getElementById('u').textContent = 'News ' + i; }, 200);</script></html>`);
    const { watchPage } = require('./watch');
    const w = await watchPage(page, { gapMs: 500 });
    assert.deepEqual(w.changed.map((c) => [c.selector, c.controls]), [['#a', []], ['#b', ['Pause news']]]);
    await page.close();
});

test('the use-of-colour finder picks items told apart by text colour alone, with the page\'s sentences about colours', async () => {
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><title>x</title><style>.g{color:#1b7a2b}.r{color:#c0161e}.b{color:#c0161e;font-weight:bold}</style><main>
        <p>Green: in stock. Red: sold out.</p>
        <ul id="a"><li class="g">Tray</li><li class="r">Trowel</li></ul>
        <ul id="b"><li class="b">Bold red</li><li>Plain</li></ul>
        <ul id="c"><li>One</li><li>Two</li></ul>
        <nav><ul><li class="g">Home</li><li class="r">Shop</li></ul></nav></main></html>`);
    const { findCandidates } = require('./raise');
    const found = await findCandidates(page, '1.4.1');
    assert.deepEqual(found.map((f) => f.selector), ['#a'], 'not one also bold, not plain items, not navigation');
    assert.deepEqual(found[0].facts.legend, ['Green: in stock. Red: sold out.']);
    // Form fields told apart by border and background; not table stripes.
    await page.setContent(`<html lang="en"><title>x</title><style>input{border:2px solid #767676;background:#fff}.bad{border-color:#d4351c;background:#fbe4e1}tr:nth-child(odd) td{background:#eee}</style><main>
        <form id="f"><label>A <input class="bad"></label><label>B <input></label></form>
        <table><tr><td>1</td></tr><tr><td>2</td></tr><tr><td>3</td></tr></table></main></html>`);
    const fields = await findCandidates(page, '1.4.1');
    assert.deepEqual(fields.map((f) => f.selector + ' ' + f.facts.by), ['#f border or background of form fields']);
    await page.close();
});

test('the images-of-text finder picks wide or worded images and hidden text over a background image, not logos or icons', async () => {
    const IMG = (w, h) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#2d6a4f"/></svg>`);
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><title>x</title><style>.bg{display:inline-block;width:160px;height:44px;background:url('${IMG(160, 44)}');text-indent:-9999px;overflow:hidden}</style><main>
        <img id="banner" src="${IMG(600, 100)}" width="600" height="100" alt="Spring sale on seeds">
        <img id="photo" src="${IMG(300, 300)}" width="300" height="300" alt="photo">
        <img id="logo" src="${IMG(400, 60)}" width="400" height="60" alt="Demo Shop logo">
        <a href="/x"><img id="icon" src="${IMG(24, 24)}" width="24" height="24" alt="Search"></a>
        <a id="bg" class="bg" href="/s">Shop now</a></main></html>`);
    const { findCandidates } = require('./raise');
    const found = await findCandidates(page, '1.4.5');
    assert.deepEqual(found.map((f) => f.selector).sort(), ['#banner', '#bg'], 'not a photo without words, a logo or an icon');
    assert.equal(found.find((f) => f.selector === '#bg').facts.kind, 'background');
    assert.equal(found.find((f) => f.selector === '#bg').text, 'Shop now');
    await page.close();
});

test('the narrow walk sees content lost at 320 pixels and text drawn over text, and puts the window back', async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.setContent(`<html lang="en"><title>x</title><style>.card{position:relative}.desc{max-width:480px;margin:0}.price{position:absolute;right:0;top:0;margin:0}
        @media (max-width:600px){#lost{display:none}#menu{display:none}}</style><main>
        <p id="lost">Orders under 50 pounds cost 4.95 pounds to deliver.</p>
        <button aria-expanded="false" aria-controls="menu">Menu</button><ul id="menu"><li>A menu item that collapses behind its button</li></ul>
        <div class="card"><p class="desc">A waxy salad potato with a creamy yellow flesh, ready in about twelve weeks.</p><p class="price">2.99 a kilo</p></div></main></html>`);
    const { narrowWalk } = require('./narrow');
    const walk = await narrowWalk(page);
    assert.deepEqual(walk.places.map((p) => p.kind + ' ' + p.selector), ['hidden #lost', 'overlap body > main > div > p:nth-of-type(2)'], 'not what a button shows');
    assert.match(walk.places[1].picture, /^data:image\/jpeg;base64,/);
    assert.deepEqual(page.viewport(), { width: 1280, height: 800 });
    await page.close();
});

test('the abbreviations finder picks capitals the page expands nowhere, not expanded, titled, spelled, shouted or coded ones', async () => {
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><body><main>
        <p id="a">The World Wide Web Consortium (W3C) writes standards.</p>
        <p id="b">Send your form to the DVLA by post.</p>
        <p id="c">Our <abbr title="Value Added Tax">VAT</abbr> rules; VAT is charged.</p>
        <p id="d">Read the frequently asked questions in our FAQ section.</p>
        <p id="e">BIG SALE NOW ON TODAY</p>
        <p id="f">Chapter IV covers grant CNS-0540615 and GOV.UK pages.</p>
        <p id="h">GDS (Government Digital Service) runs it.</p></main></body></html>`);
    const { findCandidates } = require('./raise');
    const found = await findCandidates(page, '3.1.4');
    assert.deepEqual(found.map((f) => f.selector + ' ' + f.facts.abbr), ['#b DVLA']);
    await page.close();
});

test('the unusual-words finder picks idioms and figurative jargon with no definition, not plain senses or defined ones', async () => {
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><body><main>
        <p id="b">We will touch base with you next week.</p>
        <p id="d">Red tape means the rules and forms that slow things down.</p>
        <p id="e">Our key priorities this year.</p>
        <p id="f">Keep your key in a safe place. Drive slowly near the school.</p></main></body></html>`);
    const { findCandidates } = require('./raise');
    const found = await findCandidates(page, '3.1.3');
    assert.deepEqual(found.map((f) => f.selector + ' ' + f.facts.phrase), ['#b touch base', '#e key priorities']);
    await page.close();
});

test('the section-headings finder picks long runs of text with no heading, a list counting as one block', async () => {
    const page = await browser.newPage();
    const para = (n) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${i} has enough words in it to count as a block of running text here, and it goes on for a while longer so that the whole run is long enough.</p>`).join('');
    await page.setContent(`<html lang="en"><body><main><h1>A</h1><div id="long">${para(7)}</div><h2>B</h2><div id="short">${para(3)}</div>
        <h2>C</h2><div id="list"><p>Some words that open the list below, enough to count as a block.</p><ul>${'<li>An item with enough words to count as text on its own line.</li>'.repeat(12)}</ul></div></main></body></html>`);
    const { findCandidates } = require('./raise');
    const found = await findCandidates(page, '2.4.10');
    assert.deepEqual(found.map((f) => f.selector + ' ' + f.facts.blocks), ['#long 7']);
    assert.equal(found[0].facts.headingBefore, 'A');
    await page.close();
});

test('the reading-level finder measures the main text and picks it only when hard to read', async () => {
    const page = await browser.newPage();
    const hard = '<p>Notwithstanding any provision to the contrary contained herein, the purchaser acknowledges that horticultural specimens constitute perishable consignments whose viability is contingent upon environmental circumstances subsequent to delivery.</p>'.repeat(5);
    const easy = '<p>We send your plants in a box. They come the next day. Water them when they come. Keep them in the light and they will grow well.</p>'.repeat(6);
    const { findCandidates } = require('./raise');
    await page.setContent(`<html lang="en"><body><main>${hard}</main></body></html>`);
    const found = await findCandidates(page, '3.1.5');
    assert.equal(found.length, 1);
    assert.ok(found[0].facts.grade >= 12);
    await page.setContent(`<html lang="en"><body><main>${easy}</main></body></html>`);
    assert.deepEqual(await findCandidates(page, '3.1.5'), []);
    await page.close();
});

test('the pronunciation finder picks listed heteronyms, not ones with their pronunciation beside them', async () => {
    const page = await browser.newPage();
    await page.setContent(`<html lang="en"><body><main><p id="a">Our sewer is out of action.</p><p id="b">Tie it with a bow (said like "go").</p><p id="c">The number of polish tins.</p></main></body></html>`);
    const { findCandidates } = require('./raise');
    const found = await findCandidates(page, '3.1.6');
    assert.deepEqual(found.map((f) => f.selector + ' ' + f.facts.word), ['#a sewer']);
    await page.close();
});

test('the narrow walk also serves 200% zoom (half the width) and text spacing (a style, removed after)', async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.setContent(`<html lang="en"><title>x</title><style>@media (max-width:700px){#lost{display:none}} main{font:16px/1.2 monospace}.box{height:1.2em}.tag{width:470px;margin:0}#next{margin-top:0}</style><main>
        <p id="lost">Collect your order from the nursery with your number.</p>
        <div class="box"><p class="tag">Free delivery on every seed order over 50 pounds</p></div><p id="next">Orders are packed by hand in our nursery and leave soon.</p></main></html>`);
    const { narrowWalk, SPACING_CSS } = require('./narrow');
    const zoom = await narrowWalk(page, { zoom: 2 });
    assert.equal(zoom.width, 640);
    assert.deepEqual(zoom.places.map((p) => p.kind + ' ' + p.selector), ['hidden #lost']);
    const spacing = await narrowWalk(page, { css: SPACING_CSS });
    assert.equal(spacing.view, 'text spacing applied');
    assert.deepEqual(spacing.places.map((p) => p.kind + ' ' + p.selector), ['overlap #next']);
    assert.equal(await page.evaluate(() => !!document.getElementById('__a11yNarrowWalkStyle')), false, 'the style is removed');
    assert.deepEqual(page.viewport(), { width: 1280, height: 800 });
    await page.close();
});

test('an image question says what the picture shows: blank, one colour, or not readable', async () => {
    const SPACER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    const RED = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="#ff0000"/></svg>');
    const page = await browser.newPage();
    await page.setContent(`<title>Images</title><p><img id="s" src="${SPACER}" alt="" width="10" height="25"> None</p><p><img id="r" src="${RED}" alt="" width="20" height="10"> Bar</p>`);
    const c = { findings: [{ outcome: 'cantTell', occurrences: ['s', 'r'].map((id) => ({ atomicCheckId: 'img-alt-decorative', occurrenceOutcome: 'cantTell', target: ['#' + id], html: `<img id="${id}" alt="">` })) }] };
    const prompts = [];
    await answerCantTells({ page, canonical: c, env: {}, provider: { ask: async (p) => { prompts.push(p); return '{"verdict":"pass","confidence":0.9,"rationale":"ok"}'; } } });
    const [spacer, red] = c.findings[0].occurrences.map((o) => o.ai.evidence.image.look);
    assert.deepEqual([spacer.readable, spacer.blank], [true, true]);
    assert.deepEqual([red.readable, red.blank, red.colours, red.mainColour], [true, false, 1, '#ff0000']);
    assert.match(prompts[0], /"blank":true/);
    assert.equal(await page.evaluate(() => document.querySelectorAll('canvas').length), 0, 'no canvas left in the page');
    await page.close();

    // An image from another site: its pixels are kept from the page.
    const http = require('node:http');
    const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'image/svg+xml' }); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#00f"/></svg>'); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const other = await browser.newPage();
    await other.setContent(`<title>x</title><img id="o" src="http://127.0.0.1:${server.address().port}/a.svg" alt="">`);
    await other.waitForFunction(() => document.getElementById('o').complete);
    const o = { findings: [{ outcome: 'cantTell', occurrences: [{ atomicCheckId: 'img-alt-decorative', occurrenceOutcome: 'cantTell', target: ['#o'], html: '<img id="o" alt="">' }] }] };
    await answerCantTells({ page: other, canonical: o, env: {}, provider: { ask: async () => '{"verdict":"unsure","confidence":0.3,"rationale":"x"}' } });
    const look = o.findings[0].occurrences[0].ai.evidence.image.look;
    assert.equal(look.readable, false);
    assert.match(look.why, /another site/);
    await other.close();
    await new Promise((r) => server.close(r));
});

test('an SVG question gets what the SVG draws, not its path data', async () => {
    const page = await browser.newPage();
    const LONG = 'M' + '10,10 L20,20 '.repeat(40);
    await page.setContent(`<title>Icons</title><svg style="display:none"><symbol id="icon-search"><path d="${LONG}"/></symbol></svg>
<p><a href="/s"><svg id="s" class="icon-search" role="img" aria-label="Search"><use href="#icon-search"/></svg></a></p>
<p><button type="button"><svg id="l" role="img" width="20" height="20"><title>Layer 1</title><desc>Exported</desc><path d="${LONG}"/><text x="2" y="12">Go</text></svg></button></p>`);
    const html = await page.$eval('#l', (e) => e.outerHTML);
    const c = { findings: [{ outcome: 'cantTell', occurrences: [
        { atomicCheckId: 'svg-text-alternative-quality', occurrenceOutcome: 'cantTell', target: ['#s'], html: '<svg id="s" aria-label="Search"></svg>' },
        { atomicCheckId: 'svg-text-alternative-quality', occurrenceOutcome: 'cantTell', target: ['#l'], html },
    ] }] };
    const prompts = [];
    await answerCantTells({ page, canonical: c, env: {}, provider: { ask: async (p) => { prompts.push(p); return '{"verdict":"fail","confidence":0.9,"rationale":"Layer 1 names nothing."}'; } } });
    const [search, layer] = c.findings[0].occurrences.map((o) => o.ai);
    assert.deepEqual(search.evidence.image.svg.uses, ['#icon-search']);
    assert.equal(search.evidence.image.svg.classes, 'icon-search');
    assert.deepEqual([layer.evidence.image.svg.title, layer.evidence.image.svg.desc, layer.evidence.image.svg.texts], ['Layer 1', 'Exported', ['Go']]);
    assert.doesNotMatch(layer.evidence.image.svg.markup, /L20,20 L20/, 'the path data is left out');
    assert.doesNotMatch(prompts[1], /10,10 L20,20 10,10/, 'from the element too');
    assert.equal(layer.provenance, 'ai-supported');
    await page.close();
});

test('an image map area gets the picture it is part of and the other areas; an image button its own picture', async () => {
    const PLAN = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="20" height="20" fill="#0a0"/><rect x="20" width="20" height="20" fill="#a50"/></svg>');
    const page = await browser.newPage();
    await page.setContent(`<title>Garden</title><img id="plan" src="${PLAN}" alt="Plan" usemap="#g" width="40" height="20">
<map name="g"><area id="a1" shape="rect" coords="0,0,20,20" href="#house" alt="Greenhouse"><area id="a2" shape="rect" coords="20,0,40,20" href="#shed" alt="Area 2"></map>
<form><input id="b" type="image" src="${PLAN}" alt="Check delivery"></form>`);
    await page.waitForFunction(() => document.getElementById('plan').complete);
    const c = { findings: [{ outcome: 'cantTell', occurrences: [
        { atomicCheckId: 'area-alt-quality', occurrenceOutcome: 'cantTell', target: ['#a2'], html: '<area id="a2" alt="Area 2">' },
        { atomicCheckId: 'input-image-alt-quality', occurrenceOutcome: 'cantTell', target: ['#b'], html: '<input id="b" type="image" alt="Check delivery">' },
    ] }] };
    await answerCantTells({ page, canonical: c, env: {}, provider: { ask: async () => '{"verdict":"fail","confidence":0.9,"rationale":"x"}' } });
    const [area, button] = c.findings[0].occurrences.map((o) => o.ai.evidence.image);
    assert.equal(area.alt, 'Plan', "the map's picture");
    assert.deepEqual([area.area.coords, area.area.href, area.area.alt], ['20,0,40,20', '#shed', 'Area 2']);
    assert.deepEqual(area.area.otherAreas, [{ name: 'Greenhouse', href: '#house', coords: '0,0,20,20' }]);
    assert.equal(area.look.readable, true);
    assert.equal(button.alt, 'Check delivery');
    assert.deepEqual([button.look.readable, button.look.colours], [true, 2], "the button's own picture, read");
    await page.close();
});

test('an object, a canvas and a video poster bring what they show; a best practice is asked too', async () => {
    const RED = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="#ff0000"/></svg>');
    const page = await browser.newPage();
    await page.setContent(`<title>Media</title><object id="o" data="${RED}" type="image/svg+xml" width="20" height="10">Red bar</object>
<canvas id="c" width="10" height="10" aria-label="canvas">No canvas support</canvas><script>const x = document.getElementById('c').getContext('2d'); x.fillStyle = '#00f'; x.fillRect(0, 0, 10, 10);</script>
<figure><video id="v" poster="${RED}" controls></video><figcaption>Pruning roses</figcaption></figure>
<a href="/cart"><img id="i" src="${RED}" alt="Cart"> Cart</a>`);
    await page.waitForFunction(() => document.getElementById('i').complete);
    const occ = (check, id) => ({ atomicCheckId: check, occurrenceOutcome: 'cantTell', target: ['#' + id], html: `<x id="${id}">` });
    const c = {
        findings: [{ outcome: 'cantTell', occurrences: [occ('object-text-alternative-quality', 'o'), occ('canvas-text-alternative-quality', 'c'), occ('video-poster-text-alternative-present', 'v')] }],
        // A best practice, and its occurrence names no check: the rule does.
        bestPractices: [{ ruleId: 'image-redundant-alt', outcome: 'cantTell', occurrences: [{ occurrenceOutcome: 'cantTell', target: ['#i'], html: '<img id="i" alt="Cart">' }] }],
    };
    await answerCantTells({ page, canonical: c, env: {}, provider: { ask: async () => '{"verdict":"pass","confidence":0.9,"rationale":"x"}' } });
    const [o, cv, v] = c.findings[0].occurrences.map((x) => x.ai.evidence.image);
    assert.deepEqual([o.embedded.tag, o.embedded.fallbackText, o.look.mainColour], ['object', 'Red bar', '#ff0000']);
    assert.deepEqual([cv.canvas, cv.look.mainColour, cv.embedded.fallbackText], [true, '#0000ff', 'No canvas support']);
    assert.deepEqual([v.embedded.tag, v.embedded.controls, v.look.mainColour], ['video', true, '#ff0000']);
    const bp = c.bestPractices[0].occurrences[0].ai;
    assert.deepEqual([bp.check, bp.provenance], ['image-redundant-alt', 'ai-supported']);
    await page.close();
});

test('a question that asks for it gets what the checker reported, bounded', async () => {
    const page = await browser.newPage();
    await page.setContent('<title>Form</title><p><label for="a">Phone</label> <input id="a"></p><p><label for="b">Phone</label> <input id="b"></p>');
    const details = { label: 'Phone', sharedWith: 1, sharedWithFields: ['#b'], long: 'x'.repeat(500), list: Array.from({ length: 30 }, (_, i) => i) };
    const c = { findings: [{ outcome: 'cantTell', occurrences: [
        { atomicCheckId: 'form-control-label-quality', occurrenceOutcome: 'cantTell', target: ['#a'], html: '<input id="a">', details },
        { atomicCheckId: 'img-alt-quality', occurrenceOutcome: 'cantTell', target: ['#b'], html: '<input id="b">', details },
    ] }] };
    const prompts = [];
    await answerCantTells({ page, canonical: c, env: {}, provider: { ask: async (p) => { prompts.push(p); return '{"verdict":"fail","confidence":0.9,"rationale":"x"}'; } } });
    const [label, alt] = c.findings[0].occurrences.map((o) => o.ai.evidence);
    assert.deepEqual(label.reported.sharedWithFields, ['#b']);
    assert.ok(label.reported.long.length <= 201 && label.reported.list.length === 10, 'long values are cut');
    assert.match(prompts[0], /"sharedWithFields":\["#b"\]/);
    assert.equal(alt.reported, undefined, 'only for a question that asks for it');
    await page.close();
});

test('structure questions get the table, the heading outline and the landmarks', async () => {
    const page = await browser.newPage();
    await page.setContent(`<title>Shop</title><div id="top">Shop · <a href="/">Home</a></div><main><h1>Care</h1><h2>Guides</h2><h4 id="h">Roses</h4>
<table id="t"><tr><th scope="col">Day</th><th scope="col" id="n">Notes</th></tr><tr><td>Sunday</td></tr></table></main>`);
    const occ = (check, sel) => ({ atomicCheckId: check, occurrenceOutcome: 'cantTell', target: [sel], html: '<x>' });
    const c = { findings: [], bestPractices: [{ ruleId: 'x', outcome: 'cantTell', occurrences: [occ('table-th-has-data-cells', '#n'), occ('heading-order', '#h'), occ('region', '#top')] }] };
    await answerCantTells({ page, canonical: c, env: {}, provider: { ask: async () => '{"verdict":"fail","confidence":0.9,"rationale":"x"}' } });
    const [table, outline, region] = c.bestPractices[0].occurrences.map((o) => o.ai.evidence);
    assert.deepEqual(table.table.rows, [['th[col]: Day', 'th[col]: Notes ←'], ['Sunday']]);
    assert.deepEqual(outline.outline, ['h1 Care', 'h2 Guides', 'h4 Roses ←']);
    assert.deepEqual(region.landmarks.list.map((m) => m.role), ['main']);
    assert.match(region.landmarks.outsideLandmarks[0], /^<div#top> Shop/);
    await page.close();
});

test('contrast the checker cannot compute is measured from the picture of the text', async () => {
    const page = await browser.newPage();
    await page.setContent(`<title>Sale</title><style>p { font: 16px sans-serif; padding: 8px; width: 300px; color: #fff; }</style>
<p id="light" style="background: linear-gradient(#fafafa, #e0e0e0)">Spring sale on all seeds</p>
<p id="dark" style="background: linear-gradient(#1b4332, #081c15)">Spring sale on all seeds</p>`);
    const occ = (id) => ({ atomicCheckId: 'contrast-computable', occurrenceOutcome: 'cantTell', target: ['#' + id], html: `<p id="${id}">`, details: { reasonCode: 'BACKGROUND_IMAGE_OR_GRADIENT' } });
    const c = { findings: [{ outcome: 'cantTell', occurrences: [occ('light'), occ('dark')] }] };
    await answerCantTells({ page, canonical: c, env: {}, provider: { ask: async () => '{"verdict":"fail","confidence":0.9,"rationale":"x"}' } });
    const [light, dark] = c.findings[0].occurrences.map((o) => o.ai.evidence.pixels);
    assert.deepEqual([light.method, light.measured], ['exact', true], 'read with the text made transparent for a moment');
    assert.ok(light.shareBelow4_5 > 0.95, 'white on near white: the background under the letters is below 4.5:1: ' + JSON.stringify(light));
    assert.ok(dark.shareBelow4_5 === 0 && dark.ratioMin > 10, 'white on dark green: above it everywhere: ' + JSON.stringify(dark));
    assert.equal(await page.$eval('#light', (e) => e.getAttribute('style')), 'background: linear-gradient(#fafafa, #e0e0e0)', 'its style is put back as it was');
    assert.ok(dark.ratioMedian > 10 && dark.shareBelow4_5 < 0.1, 'white on dark green: ' + JSON.stringify(dark));
    assert.equal(light.textColour, '#ffffff');
    await page.close();
});
