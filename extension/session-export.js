'use strict';

/**
 * The session in the formats people take elsewhere: a spreadsheet (CSV, one
 * row per element) and a report that opens in any browser (one HTML file,
 * its styles and pictures inside it). The lab's own format, JSON, is the
 * session payload itself (main.js), and the only one the lab opens again.
 *
 *   A11Y_SESSION_EXPORT.toCsv(payload, { i18n })  -> string
 *   A11Y_SESSION_EXPORT.toHtml(payload, { generatedAt, i18n }) -> string
 *
 * i18n, a translator from ui-i18n.js, writes the file's own words (its
 * headings, labels, the CSV's column names) in a language: the results
 * language, as a report is for whoever reads it. Without one, English.
 *
 * Both read only what a report carries (schemas/report.v4.schema.json):
 * scans, their canonical findings and occurrences.
 */
(function () {
    const OUTCOMES = ['fail', 'cantTell'];
    const msg = (key) => key;
    const OUTCOME_LABEL = { fail: msg('Failure'), cantTell: msg('Needs review'), pass: msg('Pass') };
    const SEVERITY_LABEL = { critical: msg('Critical'), serious: msg('Serious'), moderate: msg('Moderate'), minor: msg('Minor'), info: msg('Info') };
    // The words of the file being written: set by toCsv and toHtml from
    // their i18n option, English without one.
    let t = (key, values) => String(key).replace(/\{(\w+)\}/g, (m, k) => (values && k in values ? String(values[k]) : m));
    function withTranslator(i18n, write) {
        const before = t;
        if (i18n && typeof i18n.t === 'function') t = (key, values) => i18n.t(key, values);
        else if (globalThis.A11Y_UI_I18N && globalThis.A11Y_UI_I18N.fallback) t = (key, values) => globalThis.A11Y_UI_I18N.fallback.t(key, values);
        try { return write(); } finally { t = before; }
    }
    const SEVERITY_ORDER = ['critical', 'serious', 'moderate', 'minor', 'info'];
    // An element's impact and why, as the panel shows them
    // (occurrence-view.js, from src/shared, loaded before this file).
    const occurrenceView = () => globalThis.A11Y_OCCURRENCE_VIEW || (typeof require === 'function' ? require('./occurrence-view.js') : null);

    const scansOf = (payload) => (Array.isArray(payload?.scans) ? payload.scans.filter(Boolean) : []);
    const findingsOf = (scan) => (Array.isArray(scan?.canonical?.findings) ? scan.canonical.findings.filter(Boolean) : []);
    const occurrencesOf = (f) => (Array.isArray(f?.occurrences) ? f.occurrences.filter(Boolean) : []);
    const wcagOf = (f) => (Array.isArray(f?.wcag?.sc) ? f.wcag.sc.map((sc) => (sc && sc.ref) || sc).filter(Boolean).map(String) : []);
    const selectorOf = (o) => (Array.isArray(o?.target) ? o.target.map(String).join(', ') : '');
    const scanTitle = (scan, i) => String(scan?.label || scan?.pageTitle || scan?.url || t('Scan {n}', { n: i + 1 }));
    const profileOf = (scan) => {
        const label = globalThis.A11Y_REPORT_SCAN?.scanProfilesLabel?.(scan);
        if (label) return String(label);
        const list = Array.isArray(scan?.profiles) && scan.profiles.length ? scan.profiles : (scan?.profile ? [scan.profile] : []);
        return list.map((p) => (p && (p.label || p.id)) || '').filter(Boolean).join(' + ');
    };
    const severityRank = (s) => {
        const i = SEVERITY_ORDER.indexOf(String(s || '').toLowerCase());
        return i < 0 ? SEVERITY_ORDER.length : i;
    };

    // ---- CSV -------------------------------------------------------------

    const CSV_COLUMNS = ['scan', 'page', 'profile', 'outcome', 'severity', 'severityWhy', 'rule', 'title', 'wcag', 'element', 'html', 'summary', 'howToFix'];
    // Each column's name in the header row, for the person who opens it.
    const CSV_HEADINGS = {
        scan: msg('Scan'), page: msg('Page'), profile: msg('Checked against'), outcome: msg('Outcome'),
        severity: msg('Impact'), severityWhy: msg('Why this impact'), rule: msg('Rule'), title: msg('Title'), wcag: msg('WCAG'), element: msg('Element'),
        html: msg('HTML'), summary: msg('What is wrong'), howToFix: msg('How to fix')
    };

    const severityLabel = (s) => (SEVERITY_LABEL[String(s || '').toLowerCase()] ? t(SEVERITY_LABEL[String(s).toLowerCase()]) : (s || ''));

    // A cell a spreadsheet would read as a formula (=, +, -, @, tab, CR) is
    // kept as text, and quoted when it holds a comma, quote or line break.
    function csvCell(value) {
        let text = value == null ? '' : String(value);
        if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }

    function csvRows(payload) {
        const rows = [];
        scansOf(payload).forEach((scan, i) => {
            for (const f of findingsOf(scan)) {
                if (!OUTCOMES.includes(f.outcome)) continue;
                const base = {
                    scan: scanTitle(scan, i),
                    profile: profileOf(scan),
                    outcome: OUTCOME_LABEL[f.outcome] ? t(OUTCOME_LABEL[f.outcome]) : f.outcome,
                    severity: severityLabel(f.severity),
                    severityWhy: '',
                    rule: f.ruleId || f.id || '',
                    title: f.title || f.help || '',
                    wcag: wcagOf(f).join(' ')
                };
                const occ = occurrencesOf(f);
                if (!occ.length) rows.push({ ...base, page: scan.url || '' });
                for (const o of occ) {
                    rows.push({
                        ...base,
                        page: o.pageUrl || scan.url || '',
                        element: selectorOf(o),
                        html: String(o.html || '').replace(/\s+/g, ' ').trim(),
                        summary: o.failureSummary || o.summary || '',
                        howToFix: o.hint || '',
                        // The element's own where its rule grades what it finds, and
                        // why, unless a profile's severity replaced the one it explains.
                        ...(o.severity ? {
                            severity: severityLabel(o.severity),
                            severityWhy: !o.ruleSeverity && o.severityBasis ? o.severityBasis.why || '' : ''
                        } : {})
                    });
                }
            }
        });
        return rows;
    }

    function toCsv(payload, { i18n } = {}) {
        return withTranslator(i18n, () => {
            const lines = [CSV_COLUMNS.map((c) => csvCell(t(CSV_HEADINGS[c]))).join(',')];
            for (const row of csvRows(payload)) lines.push(CSV_COLUMNS.map((c) => csvCell(row[c])).join(','));
            // A byte-order mark, so a spreadsheet reads it as UTF-8.
            return '﻿' + lines.join('\r\n') + '\r\n';
        });
    }

    // ---- HTML ------------------------------------------------------------

    const esc = (s) => String(s ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const safeHref = (u) => (/^https?:\/\//i.test(String(u || '')) ? esc(u) : '');
    const safeImg = (u) => (/^data:image\/(png|jpeg|webp);base64,/i.test(String(u || '')) ? u : '');

    const GLYPH = { fail: '✕', cantTell: '?', pass: '✓' };

    function counts(scan) {
        const c = { fail: 0, cantTell: 0, pass: 0 };
        for (const f of findingsOf(scan)) if (f.outcome in c) c[f.outcome] += 1;
        return c;
    }

    function findingHtml(f) {
        const occ = occurrencesOf(f);
        const sev = String(f.severity || '').toLowerCase();
        const wcag = wcagOf(f);
        const help = safeHref(f.helpUrl);
        const view = occurrenceView();
        // The elements of most impact first, as the panel lists them.
        const ordered = view ? view.orderNodes(occ, f.outcome) : occ;
        const items = ordered.map((o, i) => {
            const shot = safeImg(o.elementScreenshot && o.elementScreenshot.dataUrl);
            const own = view ? view.severityOf(o) : null;
            return '<li class="occ">' +
                '<div class="occ-head"><span class="occ-n">' + (i + 1) + '</span>' +
                (selectorOf(o) ? '<code class="sel">' + esc(selectorOf(o)) + '</code>' : '<span class="muted">' + esc(t('No selector')) + '</span>') +
                (own ? view.severityChipHtml(o, { t, className: 'pill sev-' + own.severity }) : '') + '</div>' +
                (o.html ? '<pre class="snippet">' + esc(String(o.html).replace(/\s+/g, ' ').trim().slice(0, 600)) + '</pre>' : '') +
                (o.failureSummary || o.summary ? '<p class="summary">' + esc(o.failureSummary || o.summary) + '</p>' : '') +
                (own ? view.buildSeverityHtml(o, { t }) : '') +
                (o.hint ? '<p class="fix"><strong>' + esc(t('How to fix:')) + '</strong> ' + esc(o.hint) + '</p>' : '') +
                (shot ? '<img class="el-shot" alt="' + esc(t('The element as it looked when scanned')) + '" src="' + shot + '">' : '') +
                '</li>';
        }).join('');
        return '<article class="finding ' + esc(f.outcome) + '">' +
            '<header class="finding-head">' +
            '<span class="glyph ' + esc(f.outcome) + '" aria-hidden="true">' + (GLYPH[f.outcome] || '') + '</span>' +
            '<h4>' + esc(f.title || f.help || f.ruleId || t('Finding')) + '</h4>' +
            (sev ? '<span class="pill sev-' + esc(sev) + '">' + esc(SEVERITY_LABEL[sev] ? t(SEVERITY_LABEL[sev]) : sev[0].toUpperCase() + sev.slice(1)) + '</span>' : '') +
            '</header>' +
            '<p class="meta">' +
            '<span class="visually-hidden">' + esc(OUTCOME_LABEL[f.outcome] ? t(OUTCOME_LABEL[f.outcome]) : '') + '. </span>' +
            (wcag.length ? '<span>WCAG ' + wcag.map(esc).join(', ') + '</span>' : '') +
            '<span>' + esc(t('Rule')) + ' <code>' + esc(f.ruleId || f.id || '') + '</code></span>' +
            (help ? '<a href="' + help + '" target="_blank" rel="noreferrer">' + esc(t('Learn more')) + '</a>' : '') +
            '<span>' + esc(t('{count, plural, one {# element} other {# elements}}', { count: occ.length })) + '</span>' +
            '</p>' +
            (occ.length ? '<details><summary>' + esc(t('Elements')) + '</summary><ol class="occs">' + items + '</ol></details>' : '') +
            '</article>';
    }

    function scanHtml(scan, i) {
        const c = counts(scan);
        const findings = findingsOf(scan)
            .filter((f) => OUTCOMES.includes(f.outcome))
            .sort((a, b) => OUTCOMES.indexOf(a.outcome) - OUTCOMES.indexOf(b.outcome) || severityRank(a.severity) - severityRank(b.severity));
        const shot = safeImg((scan.screenshots && scan.screenshots[0] && scan.screenshots[0].dataUrl) || (scan.screenshot && scan.screenshot.dataUrl));
        const fails = findings.filter((f) => f.outcome === 'fail');
        const review = findings.filter((f) => f.outcome === 'cantTell');
        const url = safeHref(scan.url);
        return '<section class="scan" aria-labelledby="scan-' + i + '">' +
            '<div class="scan-head">' +
            (shot ? '<img class="page-shot" alt="' + esc(t('The page when it was scanned')) + '" src="' + shot + '">' : '') +
            '<div class="scan-id"><h2 id="scan-' + i + '">' + esc(scanTitle(scan, i)) + '</h2>' +
            (url && scanTitle(scan, i) !== String(scan.url) ? '<a class="url" href="' + url + '">' + esc(scan.url) + '</a>' : '') +
            (profileOf(scan) ? '<span class="profile">' + esc(profileOf(scan)) + '</span>' : '') +
            '</div></div>' +
            '<div class="tiles">' +
            '<div class="tile fail"><span>' + esc(t('Failures')) + '</span><strong>' + c.fail + '</strong></div>' +
            '<div class="tile cantTell"><span>' + esc(t('Needs review')) + '</span><strong>' + c.cantTell + '</strong></div>' +
            '<div class="tile pass"><span>' + esc(t('Passed')) + '</span><strong>' + c.pass + '</strong></div>' +
            '</div>' +
            (fails.length ? '<h3>' + esc(t('Failures')) + '</h3>' + fails.map(findingHtml).join('') : '') +
            (review.length ? '<h3>' + esc(t('Needs review')) + '</h3>' + review.map(findingHtml).join('') : '') +
            (!findings.length ? '<p class="clean">' + esc(t('No failures and nothing to review. Automated checks cover only part of WCAG: check the rest by hand.')) + '</p>' : '') +
            '</section>';
    }

    const REPORT_CSS = `
:root{color-scheme:light dark;--bg:#eef1ed;--card:#fff;--line:rgba(91,57,196,.14);--text:#31352f;--muted:#5a615c;
--ok:#0b6e4c;--ok-soft:#e1f3ea;--danger:#b3271a;--danger-soft:#fbe4e1;--warn:#7a5a08;--warn-soft:#fbf3dc;--accent:#5b39c4;--accent-soft:#ede6fa;--code:#f1f3f0}
@media (prefers-color-scheme:dark){:root{--bg:#0e1211;--card:#181d1a;--line:#262d29;--text:#c7d2cb;--muted:#9aa49e;
--ok:#3bc98f;--ok-soft:rgba(59,201,143,.16);--danger:#ff8a7a;--danger-soft:rgba(255,138,122,.14);--warn:#e8c15c;--warn-soft:rgba(232,193,92,.16);--accent:#c4a6ff;--accent-soft:rgba(196,166,255,.14);--code:#131715}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:960px;margin:0 auto;padding:24px 16px 64px}
.top{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin-bottom:24px}
.brand{font-weight:700;font-size:20px;letter-spacing:-.02em}.brand b{color:var(--ok)}
.top p{margin:0;color:var(--muted);font-size:13px}
.note{padding:12px 16px;border-radius:10px;background:var(--accent-soft);color:var(--text);font-size:13px;margin-bottom:24px}
.scan{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:20px;margin-bottom:20px;box-shadow:0 1px 2px rgba(0,0,0,.05)}
.scan-head{display:flex;gap:16px;align-items:flex-start;margin-bottom:16px}
.page-shot{width:200px;height:120px;object-fit:cover;object-position:top;border-radius:8px;border:1px solid var(--line);flex:none}
.scan-id{min-width:0;display:grid;gap:4px}.scan h2{margin:0;font-size:20px;letter-spacing:-.01em}
.url{color:var(--accent);font-size:13px;overflow-wrap:anywhere}
.profile{justify-self:start;padding:1px 8px;border-radius:999px;background:var(--accent-soft);color:var(--accent);font-size:12px;font-weight:600}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:8px}
.tile{padding:10px 12px;border-radius:10px;background:var(--code)}.tile span{display:block;font-size:12px;font-weight:600;color:var(--muted)}
.tile strong{font-size:28px;line-height:1.1}.tile.fail{background:var(--danger-soft)}.tile.fail strong{color:var(--danger)}
.tile.cantTell{background:var(--warn-soft)}.tile.cantTell strong{color:var(--warn)}.tile.pass{background:var(--ok-soft)}.tile.pass strong{color:var(--ok)}
.tile.fail,.tile.cantTell,.tile.pass{border:1px solid transparent}.tile.fail{border-color:color-mix(in srgb,var(--danger) 22%,transparent)}.tile.cantTell{border-color:color-mix(in srgb,var(--warn) 22%,transparent)}.tile.pass{border-color:color-mix(in srgb,var(--ok) 22%,transparent)}
h3{margin:20px 0 8px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.finding{border:1px solid var(--line);border-left:3px solid var(--warn);border-radius:10px;padding:12px 14px;margin-bottom:8px}
.finding.fail{border-left-color:var(--danger);background:linear-gradient(90deg,color-mix(in srgb,var(--danger-soft) 65%,transparent),transparent 45%)}
.finding-head{display:flex;align-items:center;gap:10px}.finding h4{margin:0;font-size:15px;flex:1}
.glyph{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:5px;font:700 12px ui-monospace,monospace;color:#fff;background:var(--warn)}
.glyph.fail{background:var(--danger)}
.pill{padding:0 8px;border-radius:999px;font-size:11px;font-weight:600;line-height:20px;background:var(--code);color:var(--muted)}
.sev-critical{background:var(--danger);color:#fff}.sev-serious{background:var(--danger-soft);color:var(--danger)}.sev-moderate{background:var(--warn-soft);color:var(--warn)}
.meta{display:flex;flex-wrap:wrap;gap:4px 16px;margin:6px 0 0 30px;font-size:12px;color:var(--muted)}
.meta a{color:var(--accent);font-weight:600}
code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
details{margin:8px 0 0 30px}summary{cursor:pointer;font-weight:600;font-size:13px}
.occs{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:8px}
.occ{padding:10px 12px;border-radius:8px;background:var(--code)}
.occ-head{display:flex;gap:8px;align-items:baseline}.occ-n{font-weight:700;font-size:12px;color:var(--muted)}
.sel{overflow-wrap:anywhere}.snippet{margin:6px 0 0;padding:8px;border-radius:6px;background:var(--card);white-space:pre-wrap;overflow-wrap:anywhere}
.summary,.fix,.node-severity{margin:6px 0 0;font-size:13px}.occ-head .pill{margin-left:auto}.fix{padding:6px 10px;border-left:3px solid var(--accent);background:var(--accent-soft);border-radius:4px}
.el-shot{display:block;max-width:100%;max-height:160px;margin-top:8px;border-radius:6px;border:1px solid var(--line)}
.clean{padding:12px 16px;border-radius:10px;background:var(--ok-soft)}
.muted{color:var(--muted)}footer{color:var(--muted);font-size:12px;text-align:center}
.visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
a:focus-visible,summary:focus-visible{outline:2px solid var(--ok);outline-offset:2px}
@media (max-width:600px){.scan-head{flex-direction:column}.page-shot{width:100%}.tiles strong{font-size:22px}}
@media print{body{background:#fff}.scan{box-shadow:none;break-inside:avoid-page}details{display:block}}
`;

    function toHtml(payload, { generatedAt = new Date(), i18n } = {}) {
        return withTranslator(i18n, () => {
            const scans = scansOf(payload);
            const when = generatedAt instanceof Date ? generatedAt : new Date(generatedAt);
            const total = scans.reduce((n, s) => n + counts(s).fail, 0);
            const lang = (i18n && i18n.lang) || 'en';
            let whenText;
            try { whenText = when.toLocaleString(lang); } catch { whenText = when.toLocaleString(); }
            return '<!doctype html>\n<html lang="' + esc(lang) + '"><head><meta charset="utf-8">' +
                '<meta name="viewport" content="width=device-width,initial-scale=1">' +
                '<title>' + esc(t('Accessibility report, {date}', { date: when.toISOString().slice(0, 10) })) + '</title>' +
                '<style>' + REPORT_CSS + '</style></head><body><main>' +
                '<div class="top"><span class="brand" translate="no">sure<b>a11y</b></span>' +
                '<h1 class="visually-hidden">' + esc(t('Accessibility report')) + '</h1>' +
                '<p>' + esc(t('{count, plural, one {# page scanned} other {# pages scanned}}', { count: scans.length })) + ' · ' +
                esc(t('{count, plural, one {# failure} other {# failures}}', { count: total })) + ' · ' + esc(whenText) + '</p></div>' +
                '<p class="note">' + esc(t('Automated checks cover only part of WCAG. A page with no failures here is not a claim that it conforms: review the findings marked “Needs review”, and check the rest by hand.')) + '</p>' +
                scans.map(scanHtml).join('') +
                '<footer>' + esc(t('Made with the surea11y extension.')) + '</footer>' +
                '</main></body></html>\n';
        });
    }

    const api = { toCsv, toHtml, csvCell, csvRows, CSV_COLUMNS };
    globalThis.A11Y_SESSION_EXPORT = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
