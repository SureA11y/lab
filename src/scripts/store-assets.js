#!/usr/bin/env node
'use strict';

/**
 * The images a store listing needs, made from the extension itself: it is
 * built, loaded into Chrome, run on the demo shop, and each view captured,
 * then set on a stage with a line saying what it shows.
 *
 *   npm run build:store-assets
 *   PUPPETEER_EXECUTABLE_PATH=/path/to/chrome npm run build:store-assets
 *
 * Into docs/store/images/:
 *   screenshot-1..5.png   1280 x 800, the store screenshots
 *   promo-small.png       440 x 280, the small promotional tile
 *   promo-marquee.png     1400 x 560, the marquee
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const EXT = path.join(ROOT, 'dist', 'extension', 'chrome');
const OUT = path.join(ROOT, 'docs', 'store', 'images');
const FONTS = path.join(ROOT, 'extension', 'fonts');
const PORT = 8790;
const PAGE = `http://localhost:${PORT}/products.html`;

const fileUrl = (p) => 'file://' + p.split(path.sep).join('/');

async function main() {
    execFileSync(process.execPath, [path.join(ROOT, 'src', 'js', 'build-extension.cjs.js')], { stdio: 'inherit' });

    process.env.PORT = String(PORT);
    const { release1, release2 } = require(path.join(ROOT, 'examples', 'serve-demo-site.js'));
    const puppeteer = require('puppeteer');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'surea11y-store-'));
    fs.mkdirSync(OUT, { recursive: true });

    const browser = await puppeteer.launch({
        headless: true,
        pipe: true,
        enableExtensions: [EXT],
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
        args: ['--no-sandbox', '--hide-scrollbars']
    });

    try {
        const swTarget = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
        const extId = new URL(swTarget.url()).host;
        const worker = await swTarget.worker();

        const site = await browser.newPage();
        await site.setViewport({ width: 1100, height: 720, deviceScaleFactor: 2 });
        await site.goto(PAGE, { waitUntil: 'load' });
        const tabId = await worker.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url.startsWith(u)).id, PAGE);

        // One view of the extension: popup or panel, light or dark, after a scan.
        async function openUi(kind, { width, height, dark = false }) {
            const ui = await browser.newPage();
            await ui.setViewport({ width, height, deviceScaleFactor: 2 });
            await ui.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }]);
            await ui.evaluateOnNewDocument((t) => { globalThis.__A11Y_TARGET_TAB_ID = t; }, tabId);
            await ui.goto(`chrome-extension://${extId}/${kind}.html`);
            await ui.waitForSelector('#run');
            await ui.click('#run');
            await ui.waitForFunction(() => !document.getElementById('run').disabled && document.querySelector('.scan-overview'), { timeout: 120000 });
            await new Promise((r) => setTimeout(r, 1200));
            return ui;
        }
        const shot = async (page, name, opts = {}) => {
            const file = path.join(tmp, name + '.png');
            await page.screenshot({ path: file, ...opts });
            return file;
        };

        // 1. The popup over the page, its findings highlighted there.
        const popup = await openUi('popup', { width: 600, height: 760 });
        await popup.click('.hl-all');
        await new Promise((r) => setTimeout(r, 700));
        const pageShot = await shot(site, 'page');
        await popup.evaluate(() => document.querySelector('.scan-overview').scrollIntoView({ block: 'start' }));
        await popup.evaluate(() => window.scrollBy(0, -104));
        const popupShot = await shot(popup, 'popup');

        // 3. An element's details.
        await popup.click('.src-dialog-trigger');
        await new Promise((r) => setTimeout(r, 500));
        const dialogShot = await shot(popup, 'dialog');
        await popup.keyboard.press('Escape');

        // 4. The session, and its Export menu.
        await popup.evaluate(() => window.scrollTo(0, 0));
        await popup.click('#run');
        await popup.waitForFunction(() => !document.getElementById('run').disabled, { timeout: 120000 });
        await popup.click('#tab-session');
        await popup.click('#download');
        await new Promise((r) => setTimeout(r, 400));
        const sessionShot = await shot(popup, 'session', { clip: { x: 0, y: 0, width: 600, height: 560 } });
        await popup.keyboard.press('Escape');

        // 5. What a scan checks against.
        await popup.click('#tab-settings');
        await popup.evaluate(() => window.scrollTo(0, 0));
        await new Promise((r) => setTimeout(r, 300));
        const settingsShot = await shot(popup, 'settings', { clip: { x: 0, y: 0, width: 600, height: 760 } });
        await popup.click('#tab-results');
        await popup.click('.hl-all');
        await popup.close();

        // 2. The DevTools panel, dark.
        const panel = await openUi('panel', { width: 1000, height: 700, dark: true });
        const panelShot = await shot(panel, 'panel');
        await panel.close();

        const stage = await browser.newPage();
        async function render(name, width, height, body, { dark = false } = {}) {
            const html = path.join(tmp, name + '.html');
            fs.writeFileSync(html, stageHtml(body, { dark }));
            await stage.setViewport({ width, height, deviceScaleFactor: 1 });
            await stage.goto(fileUrl(html), { waitUntil: 'load' });
            await stage.evaluate(() => document.fonts.ready);
            await stage.screenshot({ path: path.join(OUT, name + '.png') });
            console.log('Wrote', path.relative(ROOT, path.join(OUT, name + '.png')));
        }
        const img = (file, cls) => `<img class="${cls}" src="${fileUrl(file)}" alt="">`;

        await render('screenshot-1', 1280, 800, `
            <div class="copy hero"><h1>Find accessibility problems where they are</h1>
            <p>Scan the page you are on against WCAG 2.2. Each finding is highlighted on the page, and kept there while you fix it.</p></div>
            <div class="window">${img(pageShot, 'page')}</div>
            ${img(popupShot, 'popup')}`);
        await render('screenshot-2', 1280, 800, `
            <div class="copy narrow"><h1>Work in DevTools, light or dark</h1>
            <p>The same results beside the Elements panel: inspect an element in one click.</p></div>
            ${img(panelShot, 'panel')}`, { dark: true });
        await render('screenshot-3', 1280, 800, `
            <div class="copy"><h1>Every element, and how to fix it</h1>
            <p>Its selector and markup, a picture of it, what failed, and the fix, with the steps to check what a machine cannot decide.</p></div>
            ${img(dialogShot, 'popup')}`);
        await render('screenshot-4', 1280, 800, `
            <div class="copy"><h1>Scan a whole journey</h1>
            <p>Each page or state you scan joins the session. Export it as a report anyone can open, a spreadsheet, or a file for the surea11y lab.</p></div>
            ${img(sessionShot, 'popup')}`);
        await render('screenshot-5', 1280, 800, `
            <div class="copy"><h1>WCAG 2.2, EN 301 549 and more</h1>
            <p>Choose the level and the standards, scan part of a page, leave parts out. Nothing leaves your browser.</p></div>
            ${img(settingsShot, 'popup')}`);
        await render('promo-small', 440, 280, `
            <div class="tile"><div class="brand">${mark(44)}<span>sure<b>a11y</b></span></div>
            <p>Accessibility checker for WCAG 2.2</p></div>`);
        await render('promo-marquee', 1400, 560, `
            <div class="copy marquee"><div class="brand">${mark(48)}<span>sure<b>a11y</b></span></div>
            <h1>Find accessibility problems where they are</h1></div>
            ${img(popupShot, 'popup marquee-shot')}`);
    } finally {
        await browser.close();
        release1.close();
        release2.close();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

function mark(size) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#3BC98F"/>` +
        '<path d="M17 33.5 L27.5 44 L48 18" fill="none" stroke="#04150E" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

function stageHtml(body, { dark }) {
    const font = (family, file, weight) => `@font-face{font-family:"${family}";src:url("${fileUrl(path.join(FONTS, file))}") format("woff2");font-weight:${weight}}`;
    return `<!doctype html><html><head><meta charset="utf-8"><style>
${font('Space Grotesk', 'space-grotesk/SpaceGrotesk-Bold.woff2', 700)}
${font('Space Grotesk', 'space-grotesk/SpaceGrotesk-Medium.woff2', 500)}
${font('Public Sans', 'public-sans/PublicSans-Regular.woff2', 400)}
*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden}
body{position:relative;font-family:"Public Sans",sans-serif;color:${dark ? '#e6ece8' : '#16201b'};
background:${dark
        ? 'radial-gradient(900px 500px at 15% 10%,rgba(59,201,143,.22),transparent 60%),radial-gradient(800px 600px at 95% 100%,rgba(196,166,255,.22),transparent 60%),#0b0f0d'
        : 'radial-gradient(900px 500px at 10% 0%,rgba(59,201,143,.28),transparent 60%),radial-gradient(900px 600px at 100% 100%,rgba(91,57,196,.18),transparent 60%),#eef3ef'}}
.copy{position:absolute;left:72px;top:96px;width:430px}
.copy.narrow{width:1100px;top:52px}
.copy.hero{width:360px}.copy.hero h1{font-size:42px}
h1{margin:0 0 18px;font:700 46px/1.08 "Space Grotesk",sans-serif;letter-spacing:-.03em}
.narrow h1{font-size:40px;margin-bottom:8px}
p{margin:0;font-size:20px;line-height:1.5;color:${dark ? '#b7c3bc' : '#3d4842'}}
.window{position:absolute;left:470px;top:70px;width:760px;height:500px;border-radius:14px;overflow:hidden;
box-shadow:0 30px 70px -20px rgba(10,30,20,.45),0 0 0 1px rgba(0,0,0,.06);background:#fff;padding-top:28px}
.window::before{content:"";position:absolute;top:0;left:0;right:0;height:28px;background:#e7ebe8;
background-image:radial-gradient(circle at 16px 14px,#ff6159 5px,transparent 6px),radial-gradient(circle at 34px 14px,#ffbd2e 5px,transparent 6px),radial-gradient(circle at 52px 14px,#28c941 5px,transparent 6px)}
.window .page{width:100%;display:block}
img.popup{position:absolute;right:72px;top:150px;width:470px;border-radius:14px;
box-shadow:0 40px 80px -24px rgba(10,30,20,.55),0 0 0 1px rgba(0,0,0,.08)}
.window + img.popup{right:56px;top:250px;width:420px}
img.panel{position:absolute;left:90px;top:200px;width:1100px;border-radius:12px;box-shadow:0 40px 90px -20px rgba(0,0,0,.7),0 0 0 1px rgba(255,255,255,.06)}
.tile{height:100%;display:flex;flex-direction:column;justify-content:center;padding:0 40px}
.brand{display:flex;align-items:center;gap:14px;font:500 40px "Space Grotesk",sans-serif;letter-spacing:-.02em}
.brand b{color:#0b6e4c;font-weight:700}
.tile p{margin-top:14px;font-size:21px}
.copy.marquee{top:150px;width:560px}.marquee .brand{margin-bottom:26px}.marquee h1{font-size:54px}
img.marquee-shot{top:60px;right:110px;width:520px}
</style></head><body>${body}</body></html>`;
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
