#!/usr/bin/env node
'use strict';

/**
 * What a change does to what the lab produces: the same workflows run with two
 * versions, on this machine, and everything they give compared.
 *
 *   npm run output:diff                 the working tree against HEAD
 *   npm run output:diff -- main         the working tree against main
 *   npm run output:diff -- main --fail  exit 1 when anything differs
 *
 * The other version is checked out in a temporary git worktree that shares
 * this checkout's node_modules, so both scan with the same engine and browser.
 * Compared are each run's payload, exports, conformance report, comparison,
 * summary, log, console output and exit code, and what the server says of the
 * engine, the steps and the standards.
 *
 * Into dist/output-diff/ (A11Y_OUTPUT_DIFF_OUT to change it): base/ and
 * head/, with what changes from one run to the next (times, ids, paths,
 * what pictures show) left out, and changes.diff, the difference between them.
 */

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.resolve(process.env.A11Y_OUTPUT_DIFF_OUT || path.join(ROOT, 'dist', 'output-diff'));
const FIXTURES = path.join(ROOT, 'test-fixtures', 'output-diff');
const EXAMPLES = path.join(ROOT, 'examples', 'specs');
// The demo shop's two releases, the fixture page, and the two versions' servers.
const PORT = Number(process.env.A11Y_OUTPUT_DIFF_PORT || 8880);
// For each version: two browsers on a small machine, three on a larger one.
const RUNS_AT_ONCE = os.availableParallelism() >= 8 ? 3 : 2;

const FORMATS = ['--format', 'sarif,junit,earl,acr'];

/**
 * The runs, the longest first: a spec and the runner's options. `after` names the run whose
 * payload is the baseline; `baselineOf: 'base'` takes it from the other
 * version, as a baseline saved before the change is.
 */
const CASES = [
    { name: 'scan-options', spec: path.join(FIXTURES, 'scan-options.spec.json'), args: FORMATS },
    { name: 'flow', spec: path.join(EXAMPLES, 'shopping-flow.spec.json'), args: FORMATS },
    { name: 'flow-release-2', spec: path.join(EXAMPLES, 'shopping-flow.spec.json'), release: 2, after: 'flow', args: ['--fail-on-lean', ...FORMATS] },
    { name: 'flow-saved-baseline', spec: path.join(EXAMPLES, 'shopping-flow.spec.json'), release: 2, after: 'flow', baselineOf: 'base', args: FORMATS },
    { name: 'standards', spec: path.join(EXAMPLES, 'standards.spec.json'), args: FORMATS },
    { name: 'every-product', spec: path.join(EXAMPLES, 'every-product.spec.json') },
    { name: 'login', spec: path.join(EXAMPLES, 'login.spec.json'), args: ['--fail-on-failures'] },
    { name: 'batch', spec: path.join(EXAMPLES, 'all-pages.batch.json'), args: FORMATS },
    { name: 'failing-step', spec: path.join(FIXTURES, 'failing-step.spec.json') },
    { name: 'unknown-profile', spec: path.join(FIXTURES, 'unknown-profile.spec.json') },
    { name: 'other-engine', spec: path.join(FIXTURES, 'other-engine.spec.json') },
    { name: 'check', spec: path.join(FIXTURES, 'scan-options.spec.json'), args: ['--check'] },
    { name: 'dry-run', spec: path.join(EXAMPLES, 'shopping-flow.spec.json'), args: ['--dry-run'], noOut: true },
];

const ENDPOINTS = [
    '/workflows/actions', '/api/engine/capabilities', '/api/engine/rules', '/api/engine/rule-ids',
    '/api/standards', '/api/procedures/index',
];

const args = process.argv.slice(2);
const failOnDiff = args.includes('--fail');
const baseRef = args.find((a) => !a.startsWith('--')) || 'HEAD';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A spec with the addresses this script serves, release 2's where asked. */
function writeSpec(testCase, dir) {
    const text = fs.readFileSync(testCase.spec, 'utf8')
        .replaceAll('localhost:8780', `localhost:${testCase.release === 2 ? PORT + 1 : PORT}`)
        .replaceAll('localhost:8782', `localhost:${PORT + 2}`);
    const file = path.join(dir, `${testCase.name}.json`);
    fs.writeFileSync(file, text);
    return file;
}

function serveFixtures() {
    return http.createServer((req, res) => {
        const name = path.basename(new URL(req.url, 'http://localhost').pathname) || 'index.html';
        const file = path.join(FIXTURES, name);
        const found = name.endsWith('.html') && fs.existsSync(file);
        res.writeHead(found ? 200 : 404, { 'Content-Type': found ? 'text/html; charset=utf-8' : 'text/plain' });
        res.end(found ? fs.readFileSync(file) : 'Not found');
    }).listen(PORT + 2);
}

function run(side, testCase, sides) {
    const out = path.join(side.raw, testCase.name);
    const baseline = testCase.after
        ? ['--baseline', path.join((testCase.baselineOf ? sides[testCase.baselineOf] : side).raw, testCase.after, 'payload.json')]
        : [];
    const child = spawn(process.execPath, [
        path.join(side.dir, 'src', 'cli', 'run-workflow.js'), writeSpec(testCase, side.specs), ...(testCase.noOut ? [] : ['--out', out]), ...(testCase.args || []), ...baseline,
    ], {
        cwd: side.dir,
        env: { ...process.env, DEMO_SHOP_PASSWORD: 'demo', A11Y_REPORTS_ROOT: path.join(side.raw, 'reports') },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let text = '';
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { text += d; });
    return new Promise((resolve, reject) => {
        child.on('error', reject);
        child.on('close', (code) => {
            fs.mkdirSync(out, { recursive: true });
            fs.writeFileSync(path.join(out, 'console.txt'), `${text}\nexit code ${code}\n`);
            resolve();
        });
    });
}

/** Every run of a version, a few at once, each after the one it is compared with. */
async function runAll(side, sides) {
    const waiting = [...CASES];
    const worker = async () => {
        for (let next = waiting.shift(); next; next = waiting.shift()) {
            const testCase = next;
            if (testCase.after) await (testCase.baselineOf ? sides[testCase.baselineOf] : side).done.get(testCase.after).promise;
            await run(side, testCase, sides);
            side.done.get(testCase.name).resolve();
        }
    };
    await Promise.all(Array.from({ length: RUNS_AT_ONCE }, worker));
}

async function readEndpoints(side, port) {
    const child = spawn(process.execPath, ['server.js'], {
        cwd: side.dir,
        env: {
            ...process.env,
            PORT: String(port),
            A11Y_REPORTS_ROOT: path.join(side.raw, 'reports'),
            A11Y_SAVED_DIR: path.join(side.raw, 'saved'),
        },
        stdio: 'ignore',
    });
    try {
        const url = `http://127.0.0.1:${port}`;
        const until = Date.now() + 60000;
        while (!(await fetch(`${url}/health`).then((r) => r.ok, () => false))) {
            if (Date.now() > until || child.exitCode !== null) throw new Error(`The app in ${side.dir} did not start`);
            await sleep(300);
        }
        const dir = path.join(side.raw, 'server');
        fs.mkdirSync(dir, { recursive: true });
        for (const endpoint of ENDPOINTS) {
            const res = await fetch(url + endpoint);
            if (!res.ok) throw new Error(`${endpoint} answered ${res.status}`);
            fs.writeFileSync(path.join(dir, `${endpoint.slice(1).replaceAll('/', '-')}.json`), JSON.stringify(await res.json()));
        }
    } finally {
        child.kill();
    }
}

function filesIn(dir) {
    return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => path.relative(dir, path.join(e.parentPath, e.name)))
        .sort();
}

/** Writes each file a version gave as it is compared (output-diff-normalize.js). */
async function writeComparable(side, dirs) {
    const { comparable } = require('./output-diff-normalize');
    for (const file of filesIn(side.raw)) {
        if (/^(reports|saved)\/|\.(png|jpe?g)$/.test(file)) continue;
        const text = await comparable(file, fs.readFileSync(path.join(side.raw, file)), { dirs });
        const to = path.join(side.out, file);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, text);
    }
}

function gitDiff(...options) {
    const { status, stdout, stderr } = spawnSync('git', ['diff', '--no-index', '--no-color', ...options, 'base', 'head'], {
        cwd: OUT, encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024,
    });
    if (status !== 0 && status !== 1) throw new Error(`git diff failed: ${stderr}`);
    return stdout;
}

function sideAt(name, dir, tmp) {
    const side = { name, dir, raw: path.join(tmp, name, 'raw'), specs: path.join(tmp, name, 'specs'), out: path.join(OUT, name) };
    for (const d of [side.raw, side.specs, side.out]) fs.mkdirSync(d, { recursive: true });
    side.done = new Map(CASES.map((c) => [c.name, Promise.withResolvers()]));
    return side;
}

async function main() {
    const sha = execFileSync('git', ['rev-parse', '--short', baseRef], { cwd: ROOT, encoding: 'utf8' }).trim();
    const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'surea11y-output-')));
    const tree = path.join(tmp, 'tree');
    const servers = [];
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    try {
        console.log(`Checking out ${baseRef} (${sha})`);
        execFileSync('git', ['worktree', 'add', '--detach', tree, baseRef], { cwd: ROOT, stdio: 'ignore' });
        fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(tree, 'node_modules'), 'dir');
        const sides = { base: sideAt('base', tree, tmp), head: sideAt('head', ROOT, tmp) };
        // The comparison's styles and script, which are built, not committed.
        for (const side of Object.values(sides)) {
            execFileSync(process.execPath, [path.join('src', 'js', 'build-report-assets.cjs.js')], { cwd: side.dir, stdio: 'ignore' });
        }

        process.env.PORT = String(PORT);
        const shop = require('../../examples/serve-demo-site');
        servers.push(shop.release1, shop.release2, serveFixtures());

        console.log(`Running ${CASES.length} workflows with both versions`);
        await Promise.all([
            runAll(sides.base, sides), runAll(sides.head, sides),
            readEndpoints(sides.base, PORT + 3), readEndpoints(sides.head, PORT + 4),
        ]);
        const dirs = [...Object.values(sides).flatMap((s) => [s.raw, s.specs]), tree, ROOT];
        await Promise.all(Object.values(sides).map((side) => writeComparable(side, dirs)));

        const changed = gitDiff('--name-status').trim().split('\n').filter(Boolean);
        fs.writeFileSync(path.join(OUT, 'changes.diff'), gitDiff());
        const total = new Set([...filesIn(sides.base.out), ...filesIn(sides.head.out)]).size;
        for (const line of changed) console.log(`CHANGED  ${line.replace(/\t(base|head)\//g, '  ')}`);
        console.log(`\n${changed.length} of ${total} files changed, against ${baseRef} (${sha}).`
            + (changed.length ? ` See ${path.relative(process.cwd(), path.join(OUT, 'changes.diff'))}` : ''));
        if (failOnDiff && changed.length) process.exitCode = 1;
    } finally {
        for (const s of servers) { s.close(); s.closeAllConnections(); }
        // The link to this checkout's node_modules goes first, on its own, so
        // nothing that removes the worktree can reach what it points to.
        try { fs.unlinkSync(path.join(tree, 'node_modules')); } catch { /* not made */ }
        try { execFileSync('git', ['worktree', 'remove', '--force', tree], { cwd: ROOT, stdio: 'ignore' }); } catch { /* removed already */ }
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
