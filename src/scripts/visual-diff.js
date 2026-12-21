#!/usr/bin/env node
'use strict';

/**
 * What a change does to how the app looks: every view and dialog captured at
 * two versions, on this machine, and compared pixel by pixel.
 *
 *   npm run visual:diff                 the working tree against HEAD
 *   npm run visual:diff -- main         the working tree against main
 *   npm run visual:diff -- main --fail  exit 1 when any view differs (CI)
 *
 * The other version is checked out in a temporary git worktree (sharing this
 * checkout's node_modules), and each version's app is started on a port of
 * its own. Both are captured the same way, in light and dark, at desktop and
 * phone widths, and with forced colours (Windows high contrast): the workflow
 * section, the report views opened from a fixture report, its dialogs, Queue and
 * Compare, and the exported report and comparison in docs/gallery.
 *
 * Into dist/visual-diff/ (A11Y_VISUAL_DIFF_OUT to change it): base/ and
 * head/, a diff image for each view that changed, and index.html, which shows
 * each changed view before, after, and where it changed. Capturing both
 * versions on the same machine keeps fonts and rendering the same, so a
 * difference is the change's own; committed reference images would differ
 * from one machine to the next.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const OUT = process.env.A11Y_VISUAL_DIFF_OUT || path.join(ROOT, 'dist', 'visual-diff');
const FIXTURE = path.join(ROOT, 'src', 'js', 'fixtures', 'standards-wcag.report.json');
const CONFIG = path.join(ROOT, 'examples', 'configs', 'shopping-flow.a11y-config.json');
const BASE_PORT = Number(process.env.A11Y_VISUAL_DIFF_BASE_PORT || 3101);
const HEAD_PORT = Number(process.env.A11Y_VISUAL_DIFF_HEAD_PORT || 3102);
// A pixel counts as changed when a channel moves by more than this: below
// it, antialiasing noise.
const CHANNEL_TOLERANCE = 8;

const args = process.argv.slice(2);
const failOnDiff = args.includes('--fail');
const baseRef = args.find((a) => !a.startsWith('--')) || 'HEAD';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth(port, timeoutMs = 60000) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
        try {
            const res = await fetch(`http://127.0.0.1:${port}/health`);
            if (res.ok) return;
        } catch {
            // Not up yet.
        }
        await sleep(300);
    }
    throw new Error(`The app on port ${port} did not start`);
}

function startApp(dir, port) {
    const child = spawn(process.execPath, ['server.js'], {
        cwd: dir,
        env: { ...process.env, PORT: String(port) },
        stdio: ['ignore', 'ignore', 'pipe']
    });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    // Stopped on purpose (stop()): the app exits as asked, nothing to say.
    child.on('exit', (code) => { if (code && !child.stopping) process.stderr.write(`app in ${dir} exited (${code}): ${err.slice(-500)}\n`); });
    child.stop = () => { child.stopping = true; child.kill(); };
    return child;
}

/**
 * Each view: a name and how to get there from a fresh page with the
 * shopping flow loaded. Each returns false when the version has no such
 * view, which is then left out of both.
 */
function views(page) {
    const at = async (sel, dy = -90) => {
        const found = await page.evaluate(([s, d]) => {
            const el = document.querySelector(s);
            if (!el) return false;
            window.scrollTo(0, el.getBoundingClientRect().top + scrollY + d);
            return true;
        }, [sel, dy]);
        await sleep(300);
        return found;
    };
    const click = async (sel) => {
        const el = await page.$(sel);
        if (!el) return false;
        await el.click();
        await sleep(700);
        return true;
    };
    const openReport = async () => {
        await page.click('#mode-open');
        await sleep(300);
        const input = await page.$('#resultsFiles');
        await input.uploadFile(FIXTURE);
        await page.waitForSelector('#results .results-table', { timeout: 30000 });
        await sleep(800);
        await page.evaluate(() => document.querySelector('.live-totals .live-totals-dismiss')?.click());
    };
    const mode = async (value) => {
        await page.select('#scan-presentation-mode', value);
        await sleep(800);
    };
    return [
        ['config', async () => true],
        ['config-scrolled', async () => { await page.evaluate(() => window.scrollTo(0, 700)); await sleep(400); return true; }],
        ['config-phone', async () => { await page.setViewport({ width: 390, height: 844 }); await sleep(400); return true; }],
        ['run-settings', () => click('#run-settings-button')],
        ['workflow-overview', () => click('.roadmap-toggle')],
        ['open-empty', async () => { await page.click('#mode-open'); await sleep(400); return true; }],
        ['report-top', async () => { await openReport(); return at('.report-meta'); }],
        ['report-findings', async () => { await openReport(); return at('#results .results-tools'); }],
        ['report-scan', async () => { await openReport(); return at('#results .scan-results-wrapper'); }],
        ['report-scan-phone', async () => { await openReport(); await page.setViewport({ width: 390, height: 844 }); await sleep(400); return at('#results .scan-results-wrapper'); }],
        ['report-analysis', async () => { await openReport(); await mode('analysis'); return at('#results .a11y-banner'); }],
        ['report-gauges', async () => { await openReport(); await mode('analysis'); return at('#results .a11y-scoregrid'); }],
        ['report-evidence', async () => { await openReport(); await mode('evidence'); return at('#results .scan-results-wrapper'); }],
        ['dialog-details-fail', async () => { await openReport(); return click('#results tr.fail .src-dialog-trigger'); }],
        ['dialog-details-review', async () => { await openReport(); return click('#results tr.cantTell .src-dialog-trigger'); }],
        ['dialog-all-scans', async () => { await openReport(); return click('.all-scans-open-btn'); }],
        ['dialog-conformance', async () => { await openReport(); return click('.review-conformance-btn'); }],
        ['menu-download', async () => { await openReport(); return click('.results-tools .split-button__chevron'); }],
        ['dialog-report-name', async () => { await openReport(); return click('.results-tools .split-button__action'); }],
        ['dialog-close-report', async () => { await openReport(); return click('.close-report-btn'); }],
        ['queue', async () => { await page.click('#mode-queue'); await sleep(400); return true; }],
        ['compare', async () => { await page.click('#mode-compare'); await sleep(400); return true; }]
    ];
}

async function capture(browser, port, dir, gallery) {
    fs.mkdirSync(dir, { recursive: true });
    const taken = new Set();
    const themes = [['light', 'light'], ['dark', 'dark'], ['forced', 'light']];
    for (const [theme, scheme] of themes) {
        const names = views(null).map(([n]) => n);
        for (const name of names) {
            // Forced colours: the views where colour carries the most.
            if (theme === 'forced' && !['config', 'report-scan', 'report-gauges', 'dialog-details-fail'].includes(name)) continue;
            // A context of its own: the app keeps the section last open, and
            // more, in storage, which would carry from one view to the next.
            const context = await browser.createBrowserContext();
            const page = await context.newPage();
            try {
                await page.setViewport({ width: 1280, height: 900 });
                await page.emulateMediaFeatures([
                    { name: 'prefers-color-scheme', value: scheme },
                    { name: 'prefers-reduced-motion', value: 'reduce' },
                    { name: 'forced-colors', value: theme === 'forced' ? 'active' : 'none' }
                ]);
                await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle0' });
                // No caret or focus ring to differ between captures.
                await page.addStyleTag({ content: '*{caret-color:transparent!important} :focus{outline:none!important}' });
                const input = await page.$('#config-file');
                await input.uploadFile(CONFIG);
                await page.waitForFunction(() => document.querySelector('#url-input')?.value);
                await sleep(500);
                const go = views(page).find(([n]) => n === name)[1];
                const shown = await go().catch(() => false);
                if (!shown) continue;
                await page.evaluate(() => document.activeElement?.blur());
                await sleep(200);
                const file = `${theme}-${name}.png`;
                await page.screenshot({ path: path.join(dir, file) });
                taken.add(file);
            } finally {
                await context.close();
            }
        }
    }
    // The exported report and comparison, as built in this version.
    for (const [file, name] of [['release-1.html', 'export-report'], ['comparison.html', 'export-comparison']]) {
        const src = path.join(gallery, file);
        if (!fs.existsSync(src)) continue;
        const page = await browser.newPage();
        await page.setViewport({ width: 1280, height: 900 });
        await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
        await page.goto('file://' + src, { waitUntil: 'load' });
        // Its pictures load lazily, at times that differ between captures.
        await page.addStyleTag({ content: 'img{visibility:hidden!important}' });
        await sleep(800);
        await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
        taken.add(`${name}.png`);
        await page.close();
    }
    return taken;
}

async function compare(sharp, a, b, diffFile) {
    const [ia, ib] = await Promise.all([a, b].map((f) => sharp(f).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
    if (ia.info.width !== ib.info.width || ia.info.height !== ib.info.height) {
        return { changed: true, pixels: null, size: [`${ia.info.width}×${ia.info.height}`, `${ib.info.width}×${ib.info.height}`] };
    }
    const { width, height } = ia.info;
    const out = Buffer.alloc(width * height * 4);
    let pixels = 0;
    for (let i = 0; i < out.length; i += 4) {
        const d = Math.max(Math.abs(ia.data[i] - ib.data[i]), Math.abs(ia.data[i + 1] - ib.data[i + 1]), Math.abs(ia.data[i + 2] - ib.data[i + 2]));
        if (d > CHANNEL_TOLERANCE) {
            pixels += 1;
            out[i] = 230; out[i + 1] = 30; out[i + 2] = 90; out[i + 3] = 255;
        } else {
            // The unchanged picture, faded, for where the change is.
            const g = Math.round((ib.data[i] + ib.data[i + 1] + ib.data[i + 2]) / 3);
            out[i] = out[i + 1] = out[i + 2] = 255 - Math.round((255 - g) * 0.25);
            out[i + 3] = 255;
        }
    }
    if (pixels) await sharp(out, { raw: { width, height, channels: 4 } }).png().toFile(diffFile);
    return { changed: pixels > 0, pixels };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function writeIndex(results, baseLabel) {
    const changed = results.filter((r) => r.changed);
    const rows = changed.map((r) => `
<section>
  <h2>${esc(r.file.replace(/\.png$/, ''))} <small>${r.pixels == null ? `size ${esc(r.size.join(' → '))}` : `${r.pixels.toLocaleString('en')} pixels`}</small></h2>
  <div class="trio">
    <figure><figcaption>Before (${esc(baseLabel)})</figcaption><img src="base/${esc(r.file)}" alt="${esc(r.file)} before"></figure>
    <figure><figcaption>After (working tree)</figcaption><img src="head/${esc(r.file)}" alt="${esc(r.file)} after"></figure>
    ${r.pixels ? `<figure><figcaption>Changed pixels</figcaption><img src="diff/${esc(r.file)}" alt="Where ${esc(r.file)} changed"></figure>` : ''}
  </div>
</section>`).join('\n');
    const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Visual diff</title>
<style>
:root { color-scheme: light dark; --bg: #f6f7f5; --card: #fff; --line: #dde2dc; --text: #1c2420; --muted: #5d6a63; }
@media (prefers-color-scheme: dark) { :root { --bg: #111613; --card: #1a201c; --line: #2c352f; --text: #e7ece9; --muted: #9aa8a0; } }
body { margin: 0; padding: 24px 16px 48px; background: var(--bg); color: var(--text); font: 15px/1.45 system-ui, sans-serif; }
h1 { margin: 0 0 4px; font-size: 22px; } p { margin: 0 0 24px; color: var(--muted); }
section { margin: 0 0 24px; padding: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
h2 { margin: 0 0 12px; font-size: 16px; } small { font-weight: 400; color: var(--muted); }
.trio { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
figure { margin: 0; } figcaption { font-size: 13px; color: var(--muted); margin-bottom: 4px; }
img { display: block; width: 100%; height: auto; border: 1px solid var(--line); border-radius: 6px; }
</style></head><body>
<h1>Visual diff</h1>
<p>${changed.length} of ${results.length} views changed, against ${esc(baseLabel)}.</p>
${rows || '<p>Every view is identical.</p>'}
</body></html>`;
    fs.writeFileSync(path.join(OUT, 'index.html'), html);
}

async function main() {
    const puppeteer = require('puppeteer');
    const sharp = require('sharp');
    const sha = execFileSync('git', ['rev-parse', '--short', baseRef], { cwd: ROOT, encoding: 'utf8' }).trim();
    const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'surea11y-visual-'));
    const children = [];
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(path.join(OUT, 'diff'), { recursive: true });
    let browser;
    try {
        console.log(`Checking out ${baseRef} (${sha})`);
        execFileSync('git', ['worktree', 'add', '--detach', tree, baseRef], { cwd: ROOT, stdio: 'ignore' });
        fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(tree, 'node_modules'), 'dir');
        children.push(startApp(tree, BASE_PORT), startApp(ROOT, HEAD_PORT));
        await Promise.all([waitForHealth(BASE_PORT), waitForHealth(HEAD_PORT)]);

        browser = await puppeteer.launch({
            headless: true,
            // A whole exported report is a tall picture, slow to take while
            // the other version is captured too.
            protocolTimeout: 600000,
            args: ['--hide-scrollbars', '--font-render-hinting=none', ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : [])]
        });
        console.log('Capturing both versions');
        const [base, head] = await Promise.all([
            capture(browser, BASE_PORT, path.join(OUT, 'base'), path.join(tree, 'docs', 'gallery')),
            capture(browser, HEAD_PORT, path.join(OUT, 'head'), path.join(ROOT, 'docs', 'gallery'))
        ]);

        const results = [];
        for (const file of [...head].sort()) {
            if (!base.has(file)) { results.push({ file, changed: true, pixels: null, size: ['none', 'new view'] }); continue; }
            const r = await compare(sharp, path.join(OUT, 'base', file), path.join(OUT, 'head', file), path.join(OUT, 'diff', file));
            results.push({ file, ...r });
        }
        for (const file of base) if (!head.has(file)) results.push({ file, changed: true, pixels: null, size: ['view', 'gone'] });
        writeIndex(results, `${baseRef} (${sha})`);

        const changed = results.filter((r) => r.changed);
        for (const r of results) console.log(`${r.changed ? 'CHANGED  ' : 'same     '}${r.file}${r.changed ? (r.pixels == null ? `  (${r.size.join(' → ')})` : `  (${r.pixels} pixels)`) : ''}`);
        console.log(`\n${changed.length} of ${results.length} views changed. See ${path.relative(process.cwd(), path.join(OUT, 'index.html'))}`);
        if (failOnDiff && changed.length) process.exitCode = 1;
    } finally {
        if (browser) await browser.close();
        for (const c of children) c.stop();
        // The link to this checkout's node_modules goes first, on its own, so
        // nothing that removes the worktree can reach what it points to.
        try { fs.unlinkSync(path.join(tree, 'node_modules')); } catch { /* not made */ }
        try { execFileSync('git', ['worktree', 'remove', '--force', tree], { cwd: ROOT, stdio: 'ignore' }); } catch { /* removed already */ }
        fs.rmSync(tree, { recursive: true, force: true });
    }
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
