'use strict';

/**
 * Packages the extension for the stores: builds it (build:extension), then
 * zips each browser's build into dist/, ready to upload.
 *
 *   npm run package:extension
 *
 *   dist/surea11y-extension-<version>-chrome.zip    Chrome Web Store, Edge Add-ons
 *   dist/surea11y-extension-<version>-firefox.zip   Firefox Add-ons (AMO)
 *
 * The version is the manifests' own, which must agree: a store refuses an
 * upload whose version it has seen, so raise it in all three before
 * packaging a release.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
// archiver is ESM-only from v8; require() of ESM needs Node 22.12+, the
// project's minimum already.
const { ZipArchive } = require('archiver');

const ROOT = path.join(__dirname, '..', '..');
const SOURCE = path.join(ROOT, 'extension');
const DIST = path.join(ROOT, 'dist');
const BROWSERS = ['chrome', 'firefox'];

function manifestVersions() {
    return ['manifest.json', 'manifest.chrome.json', 'manifest.firefox.json']
        .map((f) => [f, JSON.parse(fs.readFileSync(path.join(SOURCE, f), 'utf8')).version]);
}

function zipDir(dir, file) {
    return new Promise((resolve, reject) => {
        const out = fs.createWriteStream(file);
        const zip = new ZipArchive({ zlib: { level: 9 } });
        out.on('close', () => resolve(zip.pointer()));
        zip.on('error', reject);
        zip.pipe(out);
        // The manifest at the archive's root, as the stores require.
        zip.directory(dir, false, (entry) => (path.basename(entry.name).startsWith('.') ? false : entry));
        zip.finalize();
    });
}

async function main() {
    const versions = manifestVersions();
    const version = versions[0][1];
    const mismatch = versions.filter(([, v]) => v !== version);
    if (mismatch.length) {
        throw new Error(`The manifests disagree on the version: ${versions.map(([f, v]) => `${f} ${v}`).join(', ')}`);
    }

    execFileSync(process.execPath, [path.join(__dirname, 'build-extension.cjs.js')], { stdio: 'inherit' });

    for (const browser of BROWSERS) {
        const dir = path.join(DIST, 'extension', browser);
        const file = path.join(DIST, `surea11y-extension-${version}-${browser}.zip`);
        fs.rmSync(file, { force: true });
        const bytes = await zipDir(dir, file);
        console.log(`Packaged ${path.relative(ROOT, file)} (${(bytes / 1024 / 1024).toFixed(1)} MB)`);
    }
}

main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
});
