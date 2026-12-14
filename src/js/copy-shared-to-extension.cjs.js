'use strict';

const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');
const { minify } = require('terser');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

// -------------------- Sources of truth --------------------

// Shared workflow payload builder + deps
const SRC_WORKFLOW_BUILDER = path.join(PROJECT_ROOT, 'src', 'shared', 'workflow-payload-builder.js');
const DEST_WORKFLOW_BUILDER = path.join(PROJECT_ROOT, 'extension', 'workflow-payload-builder.js');

const SRC_METRIC_DEFS = path.join(PROJECT_ROOT, 'src', 'shared', 'a11y-metric-defs.js');
const DEST_METRIC_DEFS = path.join(PROJECT_ROOT, 'extension', 'a11y-metric-defs.js');

const SRC_WORKFLOW_DEPS = path.join(PROJECT_ROOT, 'src', 'shared', 'workflow-payload-deps.js');
const DEST_WORKFLOW_DEPS = path.join(PROJECT_ROOT, 'extension', 'workflow-payload-deps.js');

// Issue dispersion ("Where the failures are"): analysis + view, in that load order
const SRC_DISPERSION = path.join(PROJECT_ROOT, 'src', 'shared', 'issue-dispersion.js');
const DEST_DISPERSION = path.join(PROJECT_ROOT, 'extension', 'issue-dispersion.js');
const SRC_DISPERSION_VIEW = path.join(PROJECT_ROOT, 'src', 'shared', 'issue-dispersion-view.js');
const DEST_DISPERSION_VIEW = path.join(PROJECT_ROOT, 'extension', 'issue-dispersion-view.js');

// Notes, margins and details read from a surea11y result, shared with the server adapter
// A scan at a glance (the ring, the count tiles, failures by impact) and its looks
const SRC_OVERVIEW_VIEW = path.join(PROJECT_ROOT, 'src', 'shared', 'overview-view.js');
const DEST_OVERVIEW_VIEW = path.join(PROJECT_ROOT, 'extension', 'overview-view.js');
const SRC_OVERVIEW_CSS = path.join(PROJECT_ROOT, 'src', 'shared', 'overview.css');
const DEST_OVERVIEW_CSS = path.join(PROJECT_ROOT, 'extension', 'overview.css');

// A finding's elements, the parts each is shown with, and their looks
const SRC_OCCURRENCE_VIEW = path.join(PROJECT_ROOT, 'src', 'shared', 'occurrence-view.js');
const DEST_OCCURRENCE_VIEW = path.join(PROJECT_ROOT, 'extension', 'occurrence-view.js');
const SRC_OCCURRENCE_CSS = path.join(PROJECT_ROOT, 'src', 'shared', 'occurrence.css');
const DEST_OCCURRENCE_CSS = path.join(PROJECT_ROOT, 'extension', 'occurrence.css');

const SRC_SCAN_NOTES = path.join(PROJECT_ROOT, 'src', 'shared', 'scan-notes.js');
const DEST_SCAN_NOTES = path.join(PROJECT_ROOT, 'extension', 'scan-notes.js');

// The conformance targets (WCAG levels and standards) a scan can check against
const SRC_CONFORMANCE_TARGETS = path.join(PROJECT_ROOT, 'src', 'shared', 'conformance-targets.js');
// What a report's scan checked against, read alike from old and new reports
const SRC_REPORT_SCAN = path.join(PROJECT_ROOT, 'src', 'shared', 'report-scan.js');
// Boxes that scroll, reachable by keyboard while they do
const SRC_SCROLL_REACH = path.join(PROJECT_ROOT, 'src', 'shared', 'scroll-reach.js');
const DEST_SCROLL_REACH = path.join(PROJECT_ROOT, 'extension', 'scroll-reach.js');
const DEST_REPORT_SCAN = path.join(PROJECT_ROOT, 'extension', 'report-scan.js');
const SRC_REPORT_FORMAT = path.join(PROJECT_ROOT, 'src', 'shared', 'report-format.js');
const SRC_UI_I18N = path.join(PROJECT_ROOT, 'src', 'shared', 'ui-i18n.js');
const DEST_UI_I18N = path.join(PROJECT_ROOT, 'extension', 'ui-i18n.js');
const DEST_REPORT_FORMAT = path.join(PROJECT_ROOT, 'extension', 'report-format.js');
const DEST_CONFORMANCE_TARGETS = path.join(PROJECT_ROOT, 'extension', 'conformance-targets.js');

const SRC_CANONICAL = path.join(PROJECT_ROOT, 'src', 'shared', 'canonical-shared.js');
const DEST_CANONICAL = path.join(PROJECT_ROOT, 'extension', 'canonical-shared.js');


// surea11y source of truth
const SRC_A11Y_LABS = path.join(PROJECT_ROOT, 'node_modules', '@surea11y', 'core', 'src', 'core.js');

// Browser-ready minified bundle used by the extension adapter
const DEST_A11Y_LABS_BROWSER = path.join(PROJECT_ROOT, 'extension', 'engines' , 'vendor', 'surea11y.browser.min.js');

// Core's browser-safe how-to-check entry (applyHowToCheck), bundled for the
// extension's own pages, which add a question's steps to a result after the
// scan as the binding does in Node; and the review dictionary it reads, the
// English one, since the extension scans in English.
const SRC_HOW_TO_CHECK = path.join(PROJECT_ROOT, 'node_modules', '@surea11y', 'core', 'src', 'how-to-check-core.js');
const DEST_HOW_TO_CHECK = path.join(PROJECT_ROOT, 'extension', 'engines', 'vendor', 'surea11y-how-to-check.min.js');
// The installed packs, for the extension: a script that registers them in a
// page after the bundle, and their standards, which the panel offers as
// profiles. Built from the packs installed here (server-side/standard-packs.js:
// the lab's dependencies, surea11y's own packs wherever installed, and
// A11Y_PACKS), so they are not kept in git.
const DEST_PACKS_SCRIPT = path.join(PROJECT_ROOT, 'extension', 'engines', 'vendor', 'surea11y-packs.js');
const DEST_STANDARDS = path.join(PROJECT_ROOT, 'extension', 'engines', 'vendor', 'standards.json');
// The binding's pictures of flagged elements (@surea11y/binding-base): what
// to picture, getting an element ready (found, scrolled into view and
// highlighted, its clip worked out) and putting the page back. The extension
// takes the picture itself between the two, as the binding's Cypress driver
// does (background.js). Its step in the page is built with new Function,
// which an extension's pages and worker may not run (their CSP): the build
// builds it here, in Node, and the bundle holds its source as a function.
// binding-base comes with @surea11y/puppeteer, not as a dependency of the
// lab's own: npm puts it beside the lab's packages or inside the binding's,
// as it lays the tree out. It is found as Node finds it for the binding,
// from the binding's own folder, wherever npm put it.
function bindingBaseDir() {
    let fromBinding;
    try {
        fromBinding = path.dirname(require.resolve('@surea11y/puppeteer', { paths: [PROJECT_ROOT] }));
    } catch {
        throw new Error('@surea11y/puppeteer is not installed: run npm install');
    }
    try {
        return path.dirname(require.resolve('@surea11y/binding-base/package.json', { paths: [fromBinding] }));
    } catch {
        throw new Error('@surea11y/binding-base, which @surea11y/puppeteer brings, is not installed: run npm install');
    }
}
const BINDING_BASE_SRC = () => path.join(bindingBaseDir(), 'src');
const DEST_SCREENSHOTS = path.join(PROJECT_ROOT, 'extension', 'engines', 'vendor', 'surea11y-screenshots.min.js');
const SRC_REVIEW_EN = path.join(PROJECT_ROOT, 'node_modules', '@surea11y', 'core', 'src', 'i18n', 'review', 'en.json');
const DEST_REVIEW_EN = path.join(PROJECT_ROOT, 'extension', 'engines', 'vendor', 'review', 'en.json');
// The languages besides English that findings can be written in: core's own
// message file for each (registered in the page only when a scan asks for it;
// the engine bundle keeps English alone), and its review dictionary.
const LANGUAGES = ['de', 'es', 'fr', 'ja'];
const CORE_DIR = path.join(PROJECT_ROOT, 'node_modules', '@surea11y', 'core');
const DEST_VENDOR = path.join(PROJECT_ROOT, 'extension', 'engines', 'vendor');

// Self-hosted brand webfonts (SureA11y design system)
const SRC_FONTS_DIR = path.join(PROJECT_ROOT, 'src', 'fonts');
const DEST_FONTS_DIR = path.join(PROJECT_ROOT, 'extension', 'fonts');

function ensureDirForFile(filePath) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

function copyFile(src, dest) {
    if (!fs.existsSync(src)) {
        throw new Error(`Source file does not exist: ${src}`);
    }
    ensureDirForFile(dest);
    fs.copyFileSync(src, dest);
    console.log(`✔ Copied: ${path.relative(PROJECT_ROOT, src)} -> ${path.relative(PROJECT_ROOT, dest)}`);
}

function copyDirRecursive(src, dest) {
    if (!fs.existsSync(src)) {
        throw new Error(`Source directory does not exist: ${src}`);
    }
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const srcPath = path.join(src, entry.name);
        const destPath = path.join(dest, entry.name);
        if (entry.isDirectory()) {
            copyDirRecursive(srcPath, destPath);
        } else {
            fs.copyFileSync(srcPath, destPath);
        }
    }
    console.log(`✔ Copied dir: ${path.relative(PROJECT_ROOT, src)} -> ${path.relative(PROJECT_ROOT, dest)}`);
}

/**
 * The extension reports in English only (main.js: RESULTS_LANGUAGE), so it
 * leaves out core's built-in message tables for the other languages: they
 * were 2.5 MB of a bundle Firefox's add-on store refuses to read past 5 MB.
 * Core tells a table it was built without from a language it does not know
 * (its knownLocales), and shows such a language in English, so nothing else
 * changes. Every "i18n" object of core.js keeps its "en" entry; a core whose
 * layout this no longer recognises stops the build rather than shipping
 * tables half removed.
 */
const KEEP_LOCALES = new Set(['en']);
function stripLocaleTables(source) {
    let removed = 0;
    let objects = 0;
    let out = '';
    let at = 0;
    const head = /^(\s*)"i18n": \{\n/gm;
    let m;
    while ((m = head.exec(source))) {
        objects += 1;
        const entryIndent = m[1] + '  ';
        const bodyStart = m.index + m[0].length;
        const close = source.indexOf('\n' + m[1] + '}', bodyStart);
        if (close < 0) throw new Error('core.js: an "i18n" object has no end where it was expected; update stripLocaleTables');
        const body = source.slice(bodyStart, close);
        const entry = new RegExp('^' + entryIndent + '"([A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*)": \\{\\n', 'gm');
        const kept = [];
        const seen = [];
        let e;
        while ((e = entry.exec(body))) {
            const end = body.indexOf('\n' + entryIndent + '}', e.index);
            if (end < 0) throw new Error(`core.js: the "${e[1]}" message table has no end; update stripLocaleTables`);
            seen.push(e[1]);
            const text = body.slice(e.index, end + 1 + entryIndent.length + 1);
            if (KEEP_LOCALES.has(e[1])) kept.push(text);
            else removed += 1;
            entry.lastIndex = end;
        }
        head.lastIndex = close;
        // A rule's own "i18n" (its message keys) holds no tables: left as it is.
        if (!seen.length) { objects -= 1; continue; }
        if (!seen.includes('en')) throw new Error('core.js: a set of message tables without "en"; update stripLocaleTables');
        out += source.slice(at, bodyStart) + kept.join(',\n') + '\n';
        at = close;
        head.lastIndex = close;
    }
    if (!objects) throw new Error('core.js: no built-in message tables found; update stripLocaleTables');
    return { code: out + source.slice(at), removed, objects };
}

// esbuild loads a linked core (npm link, a file: dependency) from where it
// really is, outside node_modules: core.js is known by its real path, not by
// a path under @surea11y/core. A build that never met it stops, so a bundle
// is never written with every language in it.
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const stripLocalesPlugin = {
    name: 'core-english-only',
    setup(build) {
        const coreJs = fs.realpathSync(path.join(CORE_DIR, 'src', 'core.js'));
        let stripped = false;
        build.onStart(() => { stripped = false; });
        build.onLoad({ filter: /[\\/]core\.js$/ }, (args) => {
            if (!samePath(fs.realpathSync(args.path), coreJs)) return undefined;
            const { code, removed, objects } = stripLocaleTables(fs.readFileSync(args.path, 'utf8'));
            console.log(`  core.js: left out ${removed} message tables other than English, in ${objects} catalogs`);
            stripped = true;
            return { contents: code, loader: 'js' };
        });
        build.onEnd((result) => {
            if (!stripped && !result.errors.length) {
                result.errors.push({ text: `core.js (${coreJs}) was not bundled, so its message tables were not left out; update stripLocalesPlugin` });
            }
        });
    }
};

function buildRequireEntrySource(relImport, wrapperSource) {
    return `'use strict';\nconst api = require(${JSON.stringify(relImport)});\n\n${wrapperSource}`;
}

/**
 * The binding's screenshot steps as a browser script that sets
 * globalThis.SUREA11Y_SCREENSHOTS. Its in-page step is taken from the
 * module run here, as source, in place of the module that builds it at
 * run time with new Function.
 */
async function buildScreenshotsBundle() {
    const SRC_SCREENSHOTS = path.join(BINDING_BASE_SRC(), 'screenshots.js');
    const SRC_SCREENSHOTS_IN_PAGE = path.join(BINDING_BASE_SRC(), 'screenshotsInPage.js');
    for (const f of [SRC_SCREENSHOTS, SRC_SCREENSHOTS_IN_PAGE]) {
        if (!fs.existsSync(f)) throw new Error(`@surea11y/binding-base file does not exist: ${f}`);
    }
    const { screenshotInPage, HIGHLIGHT_SPACE } = require(SRC_SCREENSHOTS_IN_PAGE);
    if (typeof screenshotInPage !== 'function' || !Number.isFinite(HIGHLIGHT_SPACE)) {
        throw new Error('@surea11y/binding-base screenshotsInPage.js no longer exports screenshotInPage and HIGHLIGHT_SPACE');
    }
    const inPageModule = `module.exports = { screenshotInPage: (${screenshotInPage.toString()}), HIGHLIGHT_SPACE: ${HIGHLIGHT_SPACE} };`;
    const inPagePlugin = {
        name: 'screenshots-in-page-as-source',
        setup(build) {
            build.onResolve({ filter: /^\.\/screenshotsInPage$/ }, () => ({ path: 'screenshots-in-page', namespace: 'in-page' }));
            build.onLoad({ filter: /.*/, namespace: 'in-page' }, () => ({ contents: inPageModule, loader: 'js' }));
        }
    };
    // Built from binding-base's own folder, so the paths esbuild writes into
    // the bundle ("src/screenshots.js") are the same wherever npm put it: the
    // bundle, kept in git, comes out the same on every machine.
    const BASE = bindingBaseDir();
    const relImport = './' + path.relative(BASE, SRC_SCREENSHOTS).replace(/\\/g, '/');
    const buildResult = await esbuild.build({
        absWorkingDir: BASE,
        bundle: true,
        platform: 'browser',
        format: 'iife',
        target: ['firefox115', 'chrome115'],
        write: false,
        logLevel: 'silent',
        plugins: [inPagePlugin],
        stdin: {
            resolveDir: BASE,
            sourcefile: 'surea11y-screenshots-entry.js',
            contents: `'use strict';\nconst s = require(${JSON.stringify(relImport)});\n` +
                'globalThis.SUREA11Y_SCREENSHOTS = { planScreenshots: s.planScreenshots, prepareElementScreenshot: s.prepareElementScreenshot, ' +
                'releaseElementScreenshot: s.releaseElementScreenshot, screenshotToken: s.screenshotToken, normalizeScreenshotOptions: s.normalizeScreenshotOptions, ' +
                'SCREENSHOT_SKIPS: s.SCREENSHOT_SKIPS };\n'
        }
    });
    const minified = await minify(buildResult.outputFiles[0].text, { compress: true, mangle: true, format: { comments: false } });
    if (!minified || !minified.code) throw new Error('Terser did not return minified code for the screenshots bundle');
    if (/new Function|\beval\(/.test(minified.code)) throw new Error('the screenshots bundle would build code at run time, which an extension may not run');
    ensureDirForFile(DEST_SCREENSHOTS);
    fs.writeFileSync(DEST_SCREENSHOTS, minified.code, 'utf8');
    console.log(`✔ Built and minified browser bundle: ${path.relative(PROJECT_ROOT, DEST_SCREENSHOTS)}`);
}

async function buildBrowserBundle({
                                      src,
                                      dest,
                                      entrySourcefile,
                                      wrapperSource,
                                      missingSourceLabel,
                                      bundleLabel,
                                      plugins = []
                                  }) {
    if (!fs.existsSync(src)) {
        throw new Error(`${missingSourceLabel || 'Source'} file does not exist: ${src}`);
    }

    ensureDirForFile(dest);

    const relImport = './' + path.relative(PROJECT_ROOT, src).replace(/\\/g, '/');
    const entryContents = buildRequireEntrySource(relImport, wrapperSource);

    const buildResult = await esbuild.build({
        absWorkingDir: PROJECT_ROOT,
        bundle: true,
        platform: 'browser',
        format: 'iife',
        target: ['firefox115', 'chrome115'],
        write: false,
        logLevel: 'silent',
        plugins,
        stdin: {
            resolveDir: PROJECT_ROOT,
            sourcefile: entrySourcefile || 'browser-entry.js',
            contents: entryContents
        }
    });

    const bundledCode = buildResult.outputFiles[0].text;

    const minified = await minify(bundledCode, {
        compress: true,
        mangle: true,
        format: {
            comments: false
        }
    });

    if (!minified || !minified.code) {
        throw new Error(`Terser did not return minified code for ${bundleLabel || 'browser'} bundle`);
    }

    fs.writeFileSync(dest, minified.code, 'utf8');

    console.log(`✔ Built and minified browser bundle: ${path.relative(PROJECT_ROOT, dest)}`);
}

// The @surea11y/core release the bundle is built from. Core keeps it off
// its exports and puts it on each result (engine.version), so the panel
// would otherwise only know it once a scan has run.
function readCoreVersionSafe() {
    try {
        const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'node_modules', '@surea11y', 'core', 'package.json'), 'utf8'));
        return typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : null;
    } catch {
        return null;
    }
}

const HOW_TO_CHECK_WRAPPER_SOURCE = `
globalThis.A11Y_HOW_TO_CHECK = {
    applyHowToCheck: api.applyHowToCheck,
    reviewGroupOf: api.reviewGroupOf,
    occurrenceOutcome: api.occurrenceOutcome
};
`;

const A11Y_LABS_WRAPPER_SOURCE = `
function getCompositeRulesCatalog() {
    if (typeof api.getCompositeRulesCatalog === 'function') {
        return api.getCompositeRulesCatalog();
    }
    if (api.COMPOSITE_RULES && typeof api.COMPOSITE_RULES === 'object') {
        return Object.values(api.COMPOSITE_RULES);
    }
    return [];
}

globalThis.A11Y_LABS_BROWSER = {
    // The core release, not SCHEMA_VERSION: that is the result format's
    // version, which stays the same across releases.
    version: ${JSON.stringify(readCoreVersionSafe())},
    VERSION: ${JSON.stringify(readCoreVersionSafe())},
    SCHEMA_VERSION: api.SCHEMA_VERSION || null,
    ENGINE_TAG: api.ENGINE_TAG || '@surea11y',

    runa11yCoreInPage:
        api.runa11yCoreInPage ||
        api.runA11yCoreInPage ||
        api.runInPage,

    runA11yCoreInPage:
        api.runA11yCoreInPage ||
        api.runa11yCoreInPage ||
        api.runInPage,

    runInPage:
        api.runInPage ||
        api.runa11yCoreInPage ||
        api.runA11yCoreInPage,

    getChecksCatalog:
        api.getChecksCatalog ||
        api.getRulesCatalog,

    getRulesCatalog:
        api.getRulesCatalog ||
        api.getChecksCatalog,

    getCompositeRulesCatalog,

    COMPOSITE_RULES: api.COMPOSITE_RULES || {},

    raw: api
};
`;

/**
 * The packs' script and standards, from the packs installed here, with the
 * core the bundle is built from: a page running another core refuses a pack
 * script. Without packs, neither file, and the extension offers core's own
 * profiles.
 */
function writePacks() {
    const { loadPacks, describeStandard } = require('../server-side/standard-packs.js');
    const { names, packs } = loadPacks();
    for (const file of [DEST_PACKS_SCRIPT, DEST_STANDARDS]) fs.rmSync(file, { force: true });
    if (!packs.length) {
        console.log('✔ No packs installed: the extension offers core\'s own profiles');
        return;
    }
    const { packScript } = require('@surea11y/core/pack');
    fs.mkdirSync(path.dirname(DEST_PACKS_SCRIPT), { recursive: true });
    fs.writeFileSync(DEST_PACKS_SCRIPT, packScript(packs), 'utf8');
    // The names a scan gives core (engineOptions.packs): each pack's name
    // and version, as the script registers them.
    const packNames = packs
        .filter((p) => p && typeof p.name === 'string' && p.name)
        .map((p) => (p.version ? `${p.name}@${p.version}` : p.name));
    const standards = packs.map(describeStandard).filter(Boolean)
        .map((s) => ({ key: s.key, name: s.name, package: s.package, versions: s.versions, profiles: s.profiles }));
    fs.writeFileSync(DEST_STANDARDS, JSON.stringify({ packs: packNames, standards }, null, 1) + '\n', 'utf8');
    console.log(`✔ Wrote the packs for the extension: ${names.join(', ')}`);
}

(async () => {
    try {
        copyFile(SRC_CANONICAL, DEST_CANONICAL);
        copyFile(SRC_WORKFLOW_BUILDER, DEST_WORKFLOW_BUILDER);
        copyFile(SRC_METRIC_DEFS, DEST_METRIC_DEFS);
        copyFile(SRC_WORKFLOW_DEPS, DEST_WORKFLOW_DEPS);
        copyFile(SRC_DISPERSION, DEST_DISPERSION);
        copyFile(SRC_DISPERSION_VIEW, DEST_DISPERSION_VIEW);
        copyFile(SRC_OVERVIEW_VIEW, DEST_OVERVIEW_VIEW);
        copyFile(SRC_OVERVIEW_CSS, DEST_OVERVIEW_CSS);
        copyFile(SRC_OCCURRENCE_VIEW, DEST_OCCURRENCE_VIEW);
        copyFile(SRC_OCCURRENCE_CSS, DEST_OCCURRENCE_CSS);
        copyFile(SRC_SCAN_NOTES, DEST_SCAN_NOTES);
        copyFile(SRC_CONFORMANCE_TARGETS, DEST_CONFORMANCE_TARGETS);
        copyFile(SRC_REPORT_SCAN, DEST_REPORT_SCAN);
        copyFile(SRC_SCROLL_REACH, DEST_SCROLL_REACH);
        copyFile(SRC_REPORT_FORMAT, DEST_REPORT_FORMAT);
        copyFile(SRC_UI_I18N, DEST_UI_I18N);


        copyDirRecursive(SRC_FONTS_DIR, DEST_FONTS_DIR);

        // Browser-ready minified bundle for the extension runtime
        await buildBrowserBundle({
            src: SRC_A11Y_LABS,
            dest: DEST_A11Y_LABS_BROWSER,
            entrySourcefile: 'surea11y-browser-entry.js',
            wrapperSource: A11Y_LABS_WRAPPER_SOURCE,
            missingSourceLabel: 'surea11y source',
            bundleLabel: 'surea11y browser',
            plugins: [stripLocalesPlugin]
        });

        await buildBrowserBundle({
            src: SRC_HOW_TO_CHECK,
            dest: DEST_HOW_TO_CHECK,
            entrySourcefile: 'surea11y-how-to-check-entry.js',
            wrapperSource: HOW_TO_CHECK_WRAPPER_SOURCE,
            missingSourceLabel: 'surea11y how-to-check source',
            bundleLabel: 'surea11y how-to-check'
        });
        copyFile(SRC_REVIEW_EN, DEST_REVIEW_EN);
        for (const lang of LANGUAGES) {
            copyFile(path.join(CORE_DIR, `surea11y.i18n.${lang}.js`), path.join(DEST_VENDOR, 'i18n', `${lang}.js`));
            copyFile(path.join(CORE_DIR, 'src', 'i18n', 'review', `${lang}.json`), path.join(DEST_VENDOR, 'review', `${lang}.json`));
        }

        await buildScreenshotsBundle();

        writePacks();

    } catch (err) {
        console.error('✖ Failed to sync files to extension');
        console.error(err);
        process.exit(1);
    }
})();
