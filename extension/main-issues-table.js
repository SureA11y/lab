'use strict';

/**
 * main-issues-table.js
 * Minimal issues table renderer for the extension UI.
 *
 * Exposes:
 *   globalThis.A11Y_ISSUES_TABLE.renderInto(outEl, scan, options?)
 *
 * It expects scan.canonical.findings in your canonical format:
 *   finding: { outcome, ruleId/id, severity, title/help/description, helpUrl, wcag:{sc:[]}, provenance:{engine:{name}}, occurrences:[{target, html, failureSummary, pageUrl}] }
 */
(function () {
    if (globalThis.A11Y_ISSUES_TABLE?.__loaded) return;

    // The interface's words in its language (ui-i18n.js), English the key.
    // msg() marks a string kept in a table, translated where it is shown.
    function t(key, values) {
        const i18n = globalThis.A11Y_I18N || (globalThis.A11Y_UI_I18N && globalThis.A11Y_UI_I18N.fallback);
        if (i18n) return i18n.t(key, values);
        return String(key).replace(/\{(\w+)\}/g, (m, k) => (values && k in values ? String(values[k]) : m));
    }
    const msg = (key) => key;

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function escapeAttr(str) {
        // good enough for attributes
        return escapeHtml(str).replace(/`/g, '&#096;');
    }

    const extApi = globalThis.browser || globalThis.chrome;

    // Only the DevTools panel can drive the Elements inspector; this same file
    // also runs in the popup, where the devtools namespace is absent.
    function canInspectElements() {
        return typeof extApi?.devtools?.inspectedWindow?.eval === 'function';
    }

    // Select the occurrence in the Elements panel. Resolves false when the
    // selector matches nothing in the page, which is expected for a report
    // opened against a page that has since changed.
    // An element in a shadow tree is found through its shadow hosts,
    // outermost first: its own selector only holds inside its shadow root.
    function inspectSelector(selector, shadowHosts = []) {
        const hosts = Array.isArray(shadowHosts) ? shadowHosts.map(String) : [];
        const expr =
            '(function(){var root=document,hosts=' + JSON.stringify(hosts) + ';' +
            'for(var i=0;i<hosts.length;i++){var h=root.querySelector(hosts[i]);if(!h||!h.shadowRoot)return false;root=h.shadowRoot;}' +
            'var el=root.querySelector(' + JSON.stringify(String(selector)) + ');' +
            'if(!el)return false;inspect(el);return true;})()';

        return new Promise((resolve) => {
            try {
                extApi.devtools.inspectedWindow.eval(expr, (result, exceptionInfo) => {
                    resolve(!exceptionInfo && result === true);
                });
            } catch {
                resolve(false);
            }
        });
    }

    // The panel is not always a secure context and the clipboard API can be
    // rejected there, so fall back to a throwaway textarea + execCommand.
    async function copyText(text) {
        const value = String(text || '');
        if (!value) return false;

        if (navigator.clipboard?.writeText && globalThis.isSecureContext) {
            try {
                await navigator.clipboard.writeText(value);
                return true;
            } catch {
                // fall through to the textarea path
            }
        }

        const ta = document.createElement('textarea');
        ta.value = value;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch {
            ok = false;
        }
        ta.remove();
        return ok;
    }

    // Confirm the outcome on the button itself: the dialog is modal, so it
    // covers whatever status line the panel would otherwise use.
    function flashButtonResult(btn, ok, okLabel, failLabel) {
        // A button with an icon keeps it: only its words change.
        const label = btn.querySelector('span') || btn;
        if (btn.dataset.restoreLabel == null) btn.dataset.restoreLabel = label.textContent;
        label.textContent = ok ? okLabel : failLabel;
        btn.classList.toggle('is-ok', ok);
        btn.classList.toggle('is-failed', !ok);

        clearTimeout(Number(btn.dataset.restoreTimer));
        btn.dataset.restoreTimer = String(setTimeout(() => {
            label.textContent = btn.dataset.restoreLabel;
            btn.classList.remove('is-ok', 'is-failed');
        }, 1400));
    }

    // Result-state glyph tiles — SureA11y design system "five outcomes".
    // A filled tile with the glyph knocked out (styling in ui.css,
    // .result-glyph*); colour + glyph + word, never colour alone. The
    // app's outcome keys map to the design system's state keys:
    // cantTell → "unknown", notApplicable → "na".
    const RESULT_GLYPHS = {
        fail:          { cls: 'fail',     glyph: '✕' },
        cantTell:      { cls: 'unknown',  glyph: '?' },
        pass:          { cls: 'pass',     glyph: '✓' },
        notApplicable: { cls: 'na',       glyph: '–' },
        advisory:      { cls: 'advisory', glyph: '!' },
    };

    function resultGlyphHtml(outcome, size) {
        const g = RESULT_GLYPHS[outcome];
        if (!g) return '';
        const sm = size === 'sm' ? ' result-glyph--sm' : '';
        return '<span class="result-glyph result-glyph--' + g.cls + sm + '" aria-hidden="true">' + g.glyph + '</span>';
    }

    // A finding's impact as a pill: the word, in the impact's colour, never
    // the colour alone. Unknown impacts get no pill.
    const IMPACT_LABELS = { critical: msg('Critical'), serious: msg('Serious'), moderate: msg('Moderate'), minor: msg('Minor'), info: msg('Info') };
    // The severity legend's counts: "3 serious".
    const SEVERITY_COUNTS = {
        critical: msg('{count} critical'), serious: msg('{count} serious'), moderate: msg('{count} moderate'),
        minor: msg('{count} minor'), info: msg('{count} info'), other: msg('{count} other')
    };
    // An impact as a word in the sentence it is in: 'serious', or 'unknown'.
    const impactWord = (impact) => (IMPACT_LABELS[impact] ? t(IMPACT_LABELS[impact]).toLowerCase() : t('unknown'));
    function impactPillHtml(impact) {
        const key = String(impact || '').toLowerCase();
        if (!IMPACT_LABELS[key]) return '';
        return '<span class="impact-pill impact-pill--' + key + '">' + escapeHtml(t(IMPACT_LABELS[key])) + '</span>';
    }

    function getFindings(scan) {
        return Array.isArray(scan?.canonical?.findings) ? scan.canonical.findings : [];
    }

    function getFindingsByOutcome(scan, outcome) {
        const out = [];
        for (const finding of getFindings(scan)) {
            const expanded = splitFindingByOccurrenceOutcome(finding);
            for (const f of expanded) {
                if (f && f.outcome === outcome) out.push(f);
            }
        }
        return out;
    }

    let bestPracticesSections = 0;

    // As the app's scan view: the best practices a scan included
    // (canonical.bestPractices), in a section of their own below the
    // requirements. They count toward no criterion, score or rate.
    function buildBestPracticesSectionHtml(scan, { url, label, enableDialogs }) {
        const list = Array.isArray(scan?.canonical?.bestPractices) ? scan.canonical.bestPractices : [];
        const rowsFor = (outcome) => mergeCompositeIssueRows(list
            .flatMap((finding) => splitFindingByOccurrenceOutcome(finding))
            .filter((f) => f && f.outcome === outcome)
            .map((f) => findingToIssueRow(f, url, (globalThis.A11Y_REPORT_SCAN?.scanListingStandardId(scan) ?? null))));
        const fail = rowsFor('fail');
        const cantTell = rowsFor('cantTell');
        if (!fail.length && !cantTell.length) return '';
        const counts = [
            fail.length ? t('{count} failing', { count: fail.length }) : '',
            cantTell.length ? t('{count} to review', { count: cantTell.length }) : ''
        ].filter(Boolean).join(', ');
        // Several scans render into one panel, so each section names its own.
        bestPracticesSections += 1;
        const headingId = `bp-heading-${bestPracticesSections}`;
        return (
            '<section class="best-practices" aria-labelledby="' + headingId + '">' +
            '<h2 class="best-practices-title" id="' + headingId + '">' + escapeHtml(t('Best practices')) + '</h2>' +
            '<p class="best-practices-note">' + escapeHtml(t('{counts}. Good practice beyond the conformance target: these count toward no criterion, score or compliance rate.', { counts })) + '</p>' +
            buildIssuesTableHtml({ fail, cantTell }, { index: `bp${bestPracticesSections}`, label: t('{name}: best practices', { name: label }) }, { enableDialogs }) +
            '</section>'
        );
    }

    function getOccurrenceOutcome(occ, fallbackOutcome) {
        const occOutcome = String(occ?.occurrenceOutcome || occ?.outcome || '').trim();
        if (occOutcome === 'fail' || occOutcome === 'cantTell') return occOutcome;
        if (fallbackOutcome === 'fail' || fallbackOutcome === 'cantTell') return fallbackOutcome;
        return null;
    }

    function splitFindingByOccurrenceOutcome(finding) {
        const occs = Array.isArray(finding?.occurrences) ? finding.occurrences : [];
        if (!occs.length) return [finding];

        const failOccs = [];
        const cantTellOccs = [];
        for (const occ of occs) {
            const tier = getOccurrenceOutcome(occ, finding?.outcome);
            if (tier === 'fail') failOccs.push(occ);
            else if (tier === 'cantTell') cantTellOccs.push(occ);
        }

        const out = [];
        if (failOccs.length) out.push({ ...finding, outcome: 'fail', occurrences: failOccs });
        if (cantTellOccs.length) out.push({ ...finding, outcome: 'cantTell', occurrences: cantTellOccs });
        if (!out.length) out.push(finding);
        return out;
    }

    function normalizeStringListUnique(list) {
        if (!Array.isArray(list)) return [];
        const out = [];
        const seen = new Set();
        for (const v of list) {
            const s = String(v || '').trim();
            if (!s) continue;
            const k = s.toLowerCase();
            if (seen.has(k)) continue;
            seen.add(k);
            out.push(s);
        }
        return out;
    }

    function normalizeContributorsList(list) {
        if (!Array.isArray(list)) return [];
        const out = [];
        const seen = new Set();
        for (const item of list) {
            const testId = String(item?.testId || '').trim();
            if (!testId) continue;
            const outcome = String(item?.outcome || '').trim();
            const key = `${testId.toLowerCase()}|${outcome.toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({testId, outcome});
        }
        return out;
    }

    function getCompositeMergeKey(issue) {
        const engine = issue?.engine && typeof issue.engine === 'object' ? issue.engine : {};
        return JSON.stringify({
            id: String(issue?.id || '').trim(),
            impact: String(issue?.impact || '').trim(),
            engineName: String(engine?.name || '').trim(),
            engineId: String(engine?.id || '').trim(),
            engineVersion: String(engine?.version || '').trim()
        });
    }

    function mergeCompositeIssueRows(rows) {
        const map = new Map();
        const out = [];
        for (const issue of Array.isArray(rows) ? rows : []) {
            const hints = issue?.reviewHints && typeof issue.reviewHints === 'object' ? issue.reviewHints : null;
            const key = getCompositeMergeKey(issue);
            const existing = map.get(key);
            if (!existing) {
                const clone = {
                    ...issue,
                    SC: Array.isArray(issue?.SC) ? issue.SC.slice() : [],
                    nodes: Array.isArray(issue?.nodes) ? issue.nodes.slice() : [],
                    reviewHints: {
                        ...(hints || {}),
                        isComposite: !!(hints?.isComposite),
                        checksIds: normalizeStringListUnique(hints?.checksIds),
                        contributors: normalizeContributorsList(hints?.contributors)
                    }
                };
                map.set(key, clone);
                out.push(clone);
                continue;
            }

            existing.nodes = existing.nodes.concat(Array.isArray(issue?.nodes) ? issue.nodes : []);
            const existingHints = existing.reviewHints && typeof existing.reviewHints === 'object'
                ? existing.reviewHints
                : {};
            existingHints.isComposite = !!(existingHints.isComposite || hints?.isComposite);
            existingHints.checksIds = normalizeStringListUnique([
                ...(existingHints.checksIds || []),
                ...(Array.isArray(hints?.checksIds) ? hints.checksIds : [])
            ]);
            existingHints.contributors = normalizeContributorsList([
                ...(existingHints.contributors || []),
                ...(Array.isArray(hints?.contributors) ? hints.contributors : [])
            ]);
            if (!existingHints.reasonCode && hints?.reasonCode) {
                existingHints.reasonCode = String(hints.reasonCode);
            }
            existing.reviewHints = existingHints;
        }
        return out;
    }

    function inferAtomicRulesForOccurrence({compositeRuleId, summaryText, htmlSnippet}) {
        const ruleId = String(compositeRuleId || '').trim().toLowerCase();
        if (!ruleId) return [];

        const text = `${String(summaryText || '')} ${String(htmlSnippet || '')}`.toLowerCase();
        const out = [];

        if (ruleId === 'wcag-2.4.7-focus-visible') {
            if (text.includes('aria-hidden')) out.push('aria-hidden-focus');

            if (
                text.includes('visually hidden')
                || text.includes('opacityzero')
                || text.includes('clipped')
                || text.includes('css-hidden')
                || text.includes('focus-trap')
            ) {
                out.push('css-hidden-focus');
            }
        }

        return normalizeStringListUnique(out);
    }

    function normalizeScToken(v) {
        const s = (v == null) ? '' : String(v);
        const m = s.match(/\b(\d+\.\d+\.\d+)\b/);
        return m ? m[1] : '';
    }

    // EN 301 549 clauses for a finding: added by the lab server for every
    // engine, or read from surea11y's own normativeMappings when the finding
    // comes straight from the engine (the extension). Grouped by clause, with
    // the versions of the standard that have it.
    function en301549ClausesOf(f) {
        if (Array.isArray(f?.en301549)) return f.en301549;
        const byClause = new Map();
        const mappings = Array.isArray(f?.standards?.normativeMappings) ? f.standards.normativeMappings : [];
        for (const m of mappings) {
            if (!m || m.standard !== 'EN 301 549' || !m.requirement) continue;
            const clause = String(m.requirement);
            const entry = byClause.get(clause) || {clause, title: m.title || '', versions: []};
            if (m.version && !entry.versions.includes(m.version)) entry.versions.push(m.version);
            byClause.set(clause, entry);
        }
        return [...byClause.values()];
    }

    // RGAA "1.1": one pill per RGAA criterion. Findings carry them only when
    // the scan targeted RGAA, the one time core names them.
    function rgaaPills(entries) {
        return (Array.isArray(entries) ? entries : [])
            .filter((e) => e && e.criterion)
            .map((e) => ({standard: 'RGAA', text: String(e.criterion)}));
    }

    // Which EN 301 549 clauses a scan's results should name, given the
    // standard the scan checked against:
    //  - an EN 301 549 version: only the clauses that version has, without
    //    repeating the version on each one;
    //  - Section 508 or WCAG 2.2 AA: none, since neither is written in EN
    //    301 549's terms (Section 508 cites WCAG 2.0 directly);
    //  - no standard, just a WCAG level: all of them, as a cross-reference.
    const EN301549_TARGET_VERSIONS = {'en301549-v4.1.1': 'V4.1.1', 'en301549-v3.2.1': 'V3.2.1'};

    function en301549ForTarget(clauses, targetId) {
        const list = Array.isArray(clauses) ? clauses : [];
        if (!targetId) return list;
        const version = EN301549_TARGET_VERSIONS[targetId];
        if (!version) return [];
        return list
            .filter((c) => Array.isArray(c?.versions) && c.versions.includes(version))
            .map((c) => ({...c, versions: [version], versionImplied: true}));
    }

    // EN 301 549 "9.1.1.1" when both versions of the standard have the
    // clause, and "9.2.5.8 (V4.1.1)" when only one does, since the two restate
    // different WCAG versions. Under an EN 301 549 target the version is
    // already known, so it is left out.
    function en301549Pills(clauses) {
        return (Array.isArray(clauses) ? clauses : [])
            .map((c) => {
                const versions = Array.isArray(c?.versions) ? c.versions : [];
                return {
                    standard: 'EN 301 549',
                    text: c.clause + (versions.length === 1 && !c.versionImplied ? ' (' + versions[0] + ')' : '')
                };
            });
    }

    // A finding's criteria, grouped by standard, as the app lists them: the
    // standard's name once, over pills holding only the numbers, so the pills
    // stay short enough to wrap within the column. Each pill still says its
    // standard to a screen reader ("WCAG 1.4.3", the name visually hidden),
    // and the name over the group is hidden from it, so it is not heard
    // twice. "EN 301 549" is spelled out because "EN" alone reads as English.
    function buildGroupedTagsHtml(issue) {
        const pills = [
            ...(Array.isArray(issue?.SC) ? issue.SC : []).map((t) => ({standard: 'WCAG', text: String(t)})),
            ...en301549Pills(issue?.EN),
            ...rgaaPills(issue?.RGAA)
        ];
        const groups = new Map();
        for (const pill of pills) {
            if (!groups.has(pill.standard)) groups.set(pill.standard, []);
            groups.get(pill.standard).push(pill.text);
        }
        if (!groups.size) return '';
        return '<div class="crit-groups">' +
            [...groups].map(([standard, texts]) =>
                '<div class="crit-group">' +
                '<span class="crit-group__name" aria-hidden="true">' + escapeHtml(standard) + '</span>' +
                '<span class="crit-group__pills">' +
                texts.map((text) => '<span class="tag-pill"><span class="visually-hidden">' + escapeHtml(standard) + ' </span>' + escapeHtml(text) + '</span>').join(' ') +
                '</span>' +
                '</div>'
            ).join('') +
            '</div>';
    }

    function buildHelpLinkHtml(issue) {
        return issue?.helpUrl
            ? '<a class="issue-learn" href="' + escapeAttr(issue.helpUrl) + '" target="_blank" rel="noreferrer">' + escapeHtml(t('Learn more')) +
              '<span class="visually-hidden"> ' + escapeHtml(t('about {rule} (opens in a new tab)', { rule: issue.id || t('this rule') })) + '</span></a>'
            : '';
    }

    function escapeAngleBrackets(str) {
        return String(str ?? '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function convertIndentedBlockToHtml(inputText) {
        const lines = String(inputText ?? '').replace(/\r\n/g, '\n').split('\n');
        const titleLine = (lines[0] || '').trim();
        const items = lines
            .slice(1)
            .filter(line => /^\s+/.test(line))
            .map(line => line.trim());

        if (!items.length) return titleLine;

        let html = `<details class="failure-details"><summary>${escapeHtml(titleLine)}</summary><ul>`;
        for (const item of items) html += `<li>${escapeHtml(item)}</li>`;
        html += `</ul></details>`;
        return html;
    }

    // An element several checks of a rollup flagged (the occurrence's
    // `checks`) is listed once per check, each with what that check said:
    // one instance per element and check.
    function occurrencesByCheck(occ) {
        const list = (Array.isArray(occ?.checks) ? occ.checks : [])
            .filter((c) => c && typeof c === 'object' && String(c.checkId || '').trim());
        if (list.length < 2) return [occ];
        return list.map((c) => {
            const {checks, summary, ...rest} = occ;
            const checkId = String(c.checkId).trim();
            return {
                ...rest,
                failureSummary: typeof c.failureSummary === 'string' ? c.failureSummary : '',
                hint: typeof c.hint === 'string' ? c.hint : '',
                uncertainty: c.uncertainty && typeof c.uncertainty === 'object' ? c.uncertainty : null,
                lean: c.lean && (c.lean.toward === 'fail' || c.lean.toward === 'pass') ? c.lean : null,
                howToCheck: c.howToCheck && Array.isArray(c.howToCheck.steps) ? c.howToCheck : null,
                details: c.details && typeof c.details === 'object' ? c.details : null,
                atomicCheckId: checkId,
                sourceAtomicRules: [checkId]
            };
        });
    }

    function findingToIssueRow(f, fallbackUrl = '', targetId = null) {
        const occurrences = Array.isArray(f?.occurrences) ? f.occurrences : [];
        const rollup = (f?.evidence && typeof f.evidence === 'object' && f.evidence.rollup && typeof f.evidence.rollup === 'object')
            ? f.evidence.rollup
            : null;
        const checksIds = Array.isArray(rollup?.checksIds)
            ? [...new Set(rollup.checksIds.map((x) => String(x || '').trim()).filter(Boolean))]
            : [];
        const contributors = Array.isArray(rollup?.contributors)
            ? rollup.contributors
                .map((c) => ({
                    testId: String(c?.testId || '').trim(),
                    outcome: String(c?.outcome || '').trim()
                }))
                .filter((c) => c.testId)
            : [];
        const contributorTestIds = normalizeStringListUnique(contributors.map((c) => c.testId));

        const nodes = occurrences.flatMap(occurrencesByCheck).map((occ) => {
            const pageUrl = occ?.pageUrl ? String(occ.pageUrl) : (fallbackUrl || '');
            const failureSummary = occ?.failureSummary
                ? String(occ.failureSummary)
                : (occ?.summary ? String(occ.summary) : '');
            const htmlSnippet = occ?.html ? String(occ.html) : '';
            const occChecksIds = normalizeStringListUnique(
                occ && typeof occ === 'object' ? occ.checksIds : null
            );
            const occAtomicRules = normalizeStringListUnique(
                occ && typeof occ === 'object'
                    ? [
                        ...(Array.isArray(occ.sourceAtomicRules) ? occ.sourceAtomicRules : []),
                        ...(occ.atomicCheckId ? [occ.atomicCheckId] : [])
                    ]
                    : null
            );
            const inferredAtomicRules = inferAtomicRulesForOccurrence({
                compositeRuleId: f?.ruleId || f?.id || '',
                summaryText: failureSummary,
                htmlSnippet
            });
            const sourceAtomicRules = normalizeStringListUnique(
                occAtomicRules.length
                    ? occAtomicRules
                    : (occChecksIds.length ? occChecksIds : (checksIds.length ? checksIds : (contributorTestIds.length ? contributorTestIds : inferredAtomicRules)))
            );
            return {
                target: Array.isArray(occ?.target) ? occ.target : [],
                html: htmlSnippet,
                failureSummary,
                urls: pageUrl ? [pageUrl] : [],
                sourceAtomicRules,
                sourceContributors: contributors,
                lang: typeof f?.lang === 'string' ? f.lang : '',
                hint: typeof occ?.hint === 'string' ? occ.hint : '',
                uncertainty: occ?.uncertainty && typeof occ.uncertainty === 'object' ? occ.uncertainty : null,
                // A question's lean and the steps that answer it (core 1.14).
                lean: occ?.lean && (occ.lean.toward === 'fail' || occ.lean.toward === 'pass') ? occ.lean : null,
                howToCheck: occ?.howToCheck && Array.isArray(occ.howToCheck.steps) ? occ.howToCheck : null,
                details: occ?.details && typeof occ.details === 'object' ? occ.details : null,
                shadowHostSelectors: Array.isArray(occ?.shadowHostSelectors) ? occ.shadowHostSelectors : null,
                // Its element's picture, or why there is none.
                elementScreenshot: occ?.elementScreenshot && typeof occ.elementScreenshot === 'object' ? occ.elementScreenshot : null,
            };
        });

        const scRaw = Array.isArray(f?.wcag?.sc) ? f.wcag.sc : [];
        const sc = [...new Set(scRaw.map(normalizeScToken).filter(Boolean))];

        return {
            id: f?.ruleId || f?.id || '',
            impact: f?.severity || 'unknown',
            help: f?.title || f?.help || f?.description || '',
            lang: typeof f?.lang === 'string' ? f.lang : '',
            description: f?.description || '',
            helpUrl: f?.helpUrl || '',
            SC: sc,
            EN: en301549ForTarget(en301549ClausesOf(f), targetId),
            RGAA: Array.isArray(f?.rgaa) ? f.rgaa : [],
            engine: (f?.provenance?.engine) ? f.provenance.engine : {},
            reviewHints: {
                isComposite: (f?.meta?.atomic === false) || checksIds.length > 0 || contributors.length > 0,
                reasonCode: rollup?.reasonCode ? String(rollup.reasonCode) : '',
                checksIds,
                contributors
            },
            nodes
        };
    }

    const impactOrder = ['critical', 'serious', 'moderate', 'minor', 'info'];

    function sortByImpact(items) {
        const orderIndex = new Map(impactOrder.map((v, i) => [v, i]));
        return (items || []).slice().sort((a, b) => {
            const ai = orderIndex.has(a.impact) ? orderIndex.get(a.impact) : Number.POSITIVE_INFINITY;
            const bi = orderIndex.has(b.impact) ? orderIndex.get(b.impact) : Number.POSITIVE_INFINITY;
            return ai - bi;
        });
    }

    function dedupeWithUrlMerge(arr) {
        const map = new Map();
        for (const item of arr || []) {
            const { urls, ...rest } = item;
            const key = JSON.stringify(rest);
            if (!map.has(key)) {
                map.set(key, { ...rest, urls: Array.from(new Set(urls || [])) });
            } else {
                const cur = map.get(key);
                cur.urls = Array.from(new Set([...(cur.urls || []), ...(urls || [])]));
            }
        }
        return Array.from(map.values());
    }

    // Engine text written in another language than the page around it gets
    // its own lang, so a screen reader pronounces it correctly. English, the
    // page's language, needs none.
    function langAttr(lang) {
        const l = typeof lang === 'string' ? lang.trim() : '';
        return l && l.toLowerCase() !== 'en' && /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(l) ? ' lang="' + l + '"' : '';
    }

    function withLang(html, lang) {
        const attr = langAttr(lang);
        return attr ? '<span' + attr + '>' + html + '</span>' : html;
    }

    // Plain wording for the engine's reasons a can't-tell occurrence was left
    // open. An unknown code still shows, just without the explanation.
    const UNCERTAINTY_LABELS = {
        'not-computable': msg('The engine could not read what it needed to measure this here.'),
        'runtime-dependent': msg('Script decides this at runtime, so the markup alone cannot settle it.'),
        'spec-only': msg('The markup breaks the specification, but the name, role and value still come through.'),
        'equivalence-unknown': msg('These may or may not do the same job; the page does not make it clear.'),
        'judgement-required': msg('This needs a person to decide.'),
        'out-of-scope': msg('Real, but outside the WCAG version this scan targets.')
    };

    // The review group of a question, as the app and core's own report group
    // them: its lean points to a failure, to a pass, or nowhere.
    function reviewGroupOfNode(n) {
        const toward = n?.lean?.toward;
        return toward === 'fail' ? 'leanFail' : toward === 'pass' ? 'leanPass' : 'open';
    }

    const REVIEW_GROUP_WORDS = { leanFail: msg('Likely fails'), leanPass: msg('Likely passes'), open: msg('Needs a person') };
    // As a badge, inside a sentence's flow: in lower case where a language has it.
    const LEAN_BADGE_WORDS = { leanFail: msg('likely fails'), leanPass: msg('likely passes') };
    const REVIEW_GROUP_RANK = { leanFail: 0, leanPass: 1, open: 2 };

    function leanBadgeHtml(group) {
        if (group !== 'leanFail' && group !== 'leanPass') return '';
        return '<span class="lean-badge lean-badge-' + (group === 'leanFail' ? 'fail' : 'pass') + '">' +
            escapeHtml(t(LEAN_BADGE_WORDS[group])) + '</span>';
    }

    // A review row's group: likely fails when any of its questions does,
    // likely passes when all of them do, else it needs a person.
    function reviewGroupOfIssue(issue) {
        const counts = { leanFail: 0, leanPass: 0, open: 0 };
        for (const n of Array.isArray(issue?.nodes) ? issue.nodes : []) counts[reviewGroupOfNode(n)] += 1;
        if (counts.leanFail) return 'leanFail';
        if (counts.leanPass && !counts.open) return 'leanPass';
        return 'open';
    }

    // Review rows in the order a review takes them: likely failures first.
    function sortForReview(items) {
        return sortByImpact(items)
            .map((issue, i) => ({ issue, i }))
            .sort((a, b) => (REVIEW_GROUP_RANK[reviewGroupOfIssue(a.issue)] - REVIEW_GROUP_RANK[reviewGroupOfIssue(b.issue)]) || (a.i - b.i))
            .map((x) => x.issue);
    }

    function buildLeanHtml(n) {
        const lean = n?.lean;
        if (!lean) return '';
        const group = reviewGroupOfNode(n);
        const why = typeof lean.why === 'string' ? lean.why.trim() : '';
        const caution = typeof lean.caution === 'string' ? lean.caution.trim() : '';
        const m = lean.measured;
        const measured = m && Number.isInteger(m.agreed) && Number.isInteger(m.cases) && m.cases > 0
            ? t('right in {agreed} of {cases} known cases', { agreed: m.agreed, cases: m.cases })
            : '';
        return '<div class="node-detail node-lean node-lean-' + (group === 'leanFail' ? 'fail' : 'pass') + '">' +
            '<strong>' + escapeHtml(t(REVIEW_GROUP_WORDS[group])) + ':</strong> ' +
            (why ? withLang(escapeHtml(why), n.lang) : '') +
            (measured ? ' <span class="node-lean-measured">(' + escapeHtml(measured) + ')</span>' : '') +
            (caution ? '<br><strong>' + escapeHtml(t('Caution:')) + '</strong> ' + withLang(escapeHtml(caution), n.lang) : '') +
            '</div>';
    }

    // The steps that answer a question, and what a person sees if it passes
    // and if it fails, collapsed behind "How to check (3 steps)", as in the
    // lab's app. `forAll` says they stand for every instance listed.
    function buildHowToCheckHtml(h, { lang = '', forAll = false } = {}) {
        if (!h) return '';
        const steps = (Array.isArray(h.steps) ? h.steps : []).filter((x) => typeof x === 'string' && x.trim());
        const passWhen = typeof h.passWhen === 'string' ? h.passWhen.trim() : '';
        const failWhen = typeof h.failWhen === 'string' ? h.failWhen.trim() : '';
        if (!steps.length && !passWhen && !failWhen) return '';
        const summary = steps.length
            ? (forAll ? t('How to check ({count, plural, one {# step} other {# steps}}), for every instance', { count: steps.length }) : t('How to check ({count, plural, one {# step} other {# steps}})', { count: steps.length }))
            : (forAll ? t('How to check, for every instance') : t('How to check'));
        return '<div class="node-detail node-how-to-check"><details>' +
            '<summary>' + escapeHtml(summary) + '</summary>' +
            '<div' + langAttr(lang) + '>' +
            (steps.length ? '<ol>' + steps.map((x) => '<li>' + escapeHtml(x.trim()) + '</li>').join('') + '</ol>' : '') +
            (passWhen ? '<p><strong>' + escapeHtml(t('Passes when:')) + '</strong> ' + escapeHtml(passWhen) + '</p>' : '') +
            (failWhen ? '<p><strong>' + escapeHtml(t('Fails when:')) + '</strong> ' + escapeHtml(failWhen) + '</p>' : '') +
            '</div></details></div>';
    }

    // The steps every listed question shares, when they all have the same:
    // shown once, above the instances. Null otherwise.
    function sharedHowToCheck(nodes) {
        const list = Array.isArray(nodes) ? nodes : [];
        if (list.length < 2 || !list.every((n) => n?.howToCheck)) return null;
        const key = JSON.stringify(list[0].howToCheck);
        return list.every((n) => JSON.stringify(n.howToCheck) === key) ? list[0].howToCheck : null;
    }

    function buildOccurrenceGuidanceHtml(n, { stepsShown = false } = {}) {
        const hint = typeof n?.hint === 'string' ? n.hint.trim() : '';
        const u = n?.uncertainty && typeof n.uncertainty === 'object' ? n.uncertainty : null;
        const code = u && typeof u.code === 'string' ? u.code.trim() : '';
        const needed = u && typeof u.needed === 'string' ? u.needed.trim() : '';

        let out = buildLeanHtml(n);
        if (code) {
            const why = UNCERTAINTY_LABELS[code] || '';
            out += '<div class="node-detail node-uncertainty"><strong>' + escapeHtml(t('Why it is undecided:')) + '</strong> ' +
                (why ? escapeHtml(t(why)) + ' ' : '') + '<code>' + escapeHtml(code) + '</code>' +
                (needed ? '<br><strong>' + escapeHtml(t('To settle it:')) + '</strong> ' + withLang(escapeHtml(needed), n.lang) : '') +
                '</div>';
        }
        if (!stepsShown) out += buildHowToCheckHtml(n.howToCheck, { lang: n.lang });
        if (hint) {
            out += '<div class="node-detail node-hint"><strong>' + escapeHtml(t('How to fix:')) + '</strong> ' + withLang(escapeHtml(hint), n.lang) + '</div>';
        }
        return out;
    }

    // "contrastRatio" -> "Contrast ratio": the engine's field names, read as words.
    function detailLabel(key) {
        const words = String(key).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
        return words.charAt(0).toUpperCase() + words.slice(1);
    }

    function detailValue(v) {
        if (Array.isArray(v)) return v.map(detailValue).join(', ');
        if (typeof v === 'boolean') return v ? t('yes') : t('no');
        if (typeof v === 'number') return String(Math.round(v * 100) / 100);
        return String(v);
    }

    // What the rule measured or resolved for this element (data.details),
    // and, for an element in a shadow tree, the hosts that lead to it. As in
    // the lab's results view (src/js/a11y-ui.rendering.js).
    function buildOccurrenceDetailsHtml(n) {
        let out = '';
        const hosts = Array.isArray(n?.shadowHostSelectors) ? n.shadowHostSelectors.filter(Boolean) : [];
        if (hosts.length) {
            out += '<div class="node-detail node-shadow"><strong>' + escapeHtml(t('Inside the shadow DOM of:')) + '</strong> ' +
                hosts.map((h) => '<code>' + escapeHtml(String(h)) + '</code>').join(' › ') + '</div>';
        }
        const entries = n?.details && typeof n.details === 'object' ? Object.entries(n.details) : [];
        if (entries.length) {
            out += '<div class="node-detail node-measured"><strong>' + escapeHtml(t('What the engine found:')) + '</strong><dl class="node-details-list">' +
                entries.map(([k, v]) => '<div><dt>' + escapeHtml(detailLabel(k)) + '</dt><dd>' + escapeHtml(detailValue(v)) + '</dd></div>').join('') +
                '</dl></div>';
        }
        return out;
    }

    // Why an element has no picture, as the lab says it
    // (src/js/a11y-ui.rendering.js).
    const SCREENSHOT_SKIP_LABELS = {
        'no-element': msg('the finding names no element, or it is no longer in the page.'),
        'page-level': msg('the finding is about the whole page.'),
        'not-rendered': msg('the element is not rendered (hidden by CSS, for instance).'),
        'zero-size': msg('the element has no width or height.'),
        'off-screen': msg('the element is outside the page.'),
        'max-reached': msg('the scan reached its limit of pictures.'),
        'capture-failed': msg('the picture could not be taken.'),
        'store-failed': msg('the picture was taken but could not be saved.'),
        'time-limit': msg('the scan ran out of time for pictures.'),
        // Pictures the extension takes without scrolling the page.
        'hidden-in-container': msg('the element is scrolled out of sight inside its container.'),
        'outside-view': msg('the element is outside the visible part of the page, which this browser can’t picture without scrolling it.')
    };

    function screenshotSkipText(shot) {
        const why = shot.skipped === 'max-reached' && shot.max
            ? t('the scan reached its limit of {count, plural, one {# picture} other {# pictures}}.', { count: shot.max })
            : (SCREENSHOT_SKIP_LABELS[shot.skipped] ? t(SCREENSHOT_SKIP_LABELS[shot.skipped]) : String(shot.skipped));
        const detail = shot.error ? ' (' + String(shot.error).replace(/\.$/, '') + ')' : '';
        return detail ? why.replace(/\.$/, '') + detail + '.' : why;
    }

    function elementTagOf(html) {
        const m = /^\s*<([a-zA-Z][a-zA-Z0-9-]*)/.exec(String(html || ''));
        return m ? m[1].toLowerCase() : '';
    }

    // A picture's address the dialog shows: a picture's data URL (the
    // extension's own), or a link (a report's, the lab's).
    const PICTURE_SRC = /^(data:image\/|blob:|https?:|\/)/i;

    // The picture of an occurrence's element, as the lab shows it: the
    // element framed with some of the page around it, a box drawn around it;
    // or why there is none. `name` is the occurrence's heading, so the text
    // alternative says whose picture it is.
    function buildElementScreenshotHtml(n, name = '') {
        const shot = n?.elementScreenshot;
        if (!shot) return '';
        const src = typeof shot.url === 'string' && PICTURE_SRC.test(shot.url) ? shot.url : '';
        if (!src) {
            return shot.skipped
                ? '<div class="node-detail node-screenshot-none"><strong>' + escapeHtml(t('No picture:')) + '</strong> ' + escapeHtml(screenshotSkipText(shot)) + '</div>'
                : '';
        }
        const tag = elementTagOf(n.html);
        const alt = name
            ? (tag ? t('{name}: the flagged {tag} element, with a box drawn around it', { name, tag }) : t('{name}: the flagged element, with a box drawn around it', { name }))
            : (tag ? t('The flagged {tag} element, with a box drawn around it', { tag }) : t('The flagged element, with a box drawn around it'));
        return '<figure class="node-screenshot">' +
            '<img src="' + escapeAttr(src) + '" alt="' + escapeAttr(alt) + '" loading="lazy">' +
            (shot.cropped ? '<figcaption>' + escapeHtml(t('Only part of the element fits in the picture.')) + '</figcaption>' : '') +
            '</figure>';
    }

    // An element's markup as shown: an attribute value too long to read (a
    // picture's data: address, a long inline style) cut to its start.
    function shortenAttrValues(html) {
        return String(html).replace(/=(["'])([^"']{60,})\1/g, (m, q, v) => {
            const head = /^data:/i.test(v) && v.indexOf(',') > 0 && v.indexOf(',') < 60 ? v.slice(0, v.indexOf(',') + 1) : v.slice(0, 40);
            return '=' + q + head + '\u2026' + q;
        });
    }

    // A finding's elements in the order its card lists them, and the page
    // numbers them: a review's likely failures first.
    function orderedNodesOf(nodes, type = 'fail') {
        const list = dedupeWithUrlMerge(Array.isArray(nodes) ? nodes : []);
        return type === 'cantTell'
            ? list.map((n, i) => ({ n, i }))
                .sort((a, b) => (REVIEW_GROUP_RANK[reviewGroupOfNode(a.n)] - REVIEW_GROUP_RANK[reviewGroupOfNode(b.n)]) || (a.i - b.i))
                .map((x) => x.n)
            : list;
    }

    // Each element of a finding, as its card shows it: one at a time (the
    // first shown, the pager moving through the rest) or all as a list.
    function buildInstancesListHtml(nodes, type = 'fail', { paged = false } = {}) {
        const instanceLabel = type === 'fail' ? t('Occurrence') : t('Instance');
        const ordered = orderedNodesOf(nodes, type);
        // Steps every question shares are shown once, above them.
        const shared = type === 'cantTell' ? sharedHowToCheck(ordered) : null;

        return (shared ? buildHowToCheckHtml(shared, { lang: ordered[0].lang, forAll: true }) : '') + ordered
            .map((n, nodeIndex) => {
                const name = instanceLabel + ' ' + (nodeIndex + 1);
                const selector = Array.isArray(n.target) ? n.target.join(', ') : '';
                const rawHtml = (n.html || '').replace(/\s+/g, ' ').trim();
                const compactHtml = shortenAttrValues(rawHtml);
                const shortHtml = compactHtml.length > 250 ? compactHtml.slice(0, 247) + '…' : compactHtml;
                const failure = (n.failureSummary || '').trim();
                const tag = elementTagOf(rawHtml);
                const hostsAttr = Array.isArray(n.shadowHostSelectors) && n.shadowHostSelectors.length
                    ? ' data-shadow-hosts="' + escapeAttr(JSON.stringify(n.shadowHostSelectors)) + '"'
                    : '';

                // Which element: its number (the page's badge), its tag, and
                // what can be done with it.
                // The page itself (its title, its language) has no box to draw.
                const onPage = selector && !(globalThis.A11Y_PAGE_HIGHLIGHT && globalThis.A11Y_PAGE_HIGHLIGHT.isPageLevel(selector));
                const actions = selector
                    ? '<div class="el-actions">' +
                      (onPage ? '<button type="button" class="occ-hl-btn el-btn el-btn-primary" aria-pressed="false" data-occ="' + nodeIndex + '" data-selector="' + escapeAttr(selector) + '"' + hostsAttr +
                      ' aria-label="' + escapeAttr(t('Highlight {name} on the page', { name })) + '">' + ICON_TARGET + '<span>' + escapeHtml(t('Highlight')) + '</span></button>' : '') +
                      (canInspectElements()
                          ? '<button type="button" class="inspect-selector-btn el-btn" data-selector="' + escapeAttr(selector) + '"' + hostsAttr +
                            ' title="' + escapeAttr(t('Select it in the Elements panel; its Accessibility tab shows the name and role browsers expose')) + '">' + ICON_INSPECT + '<span>' + escapeHtml(t('Inspect')) + '</span></button>'
                          : '') +
                      '</div>'
                    : '';
                const header = '<div class="example-node-header el-head">' +
                    '<h3 class="el-title"><span class="el-num" aria-hidden="true">' + (nodeIndex + 1) + '</span>' +
                    '<span class="el-name visually-hidden">' + escapeHtml(name) + '</span>' +
                    (tag ? '<code class="el-tag" translate="no">&lt;' + escapeHtml(tag) + '&gt;</code>' : '') +
                    (n.lean ? ' ' + leanBadgeHtml(reviewGroupOfNode(n)) : '') +
                    '</h3>' + actions + '</div>';

                // What is wrong, and what to do about it, first.
                const failurePart = failure
                    ? '<div class="node-detail node-failure el-lead"' + langAttr(n.lang) + '>' + convertIndentedBlockToHtml(escapeAngleBrackets(failure)) + '</div>'
                    : '';

                // Where it is: its selector and markup, beside its picture.
                const selectorRow = selector
                    ? '<div class="node-selector-row">' +
                      '<code class="node-selector" translate="no">' + escapeHtml(selector) + '</code>' +
                      '<span class="node-selector-actions">' +
                      '<button type="button" class="copy-selector-btn el-btn el-btn-quiet" data-selector="' + escapeAttr(selector) + '">' + escapeHtml(t('Copy selector')) + '</button>' +
                      '</span></div>'
                    : '<div class="node-selector-row"><code class="node-selector">' + escapeHtml(t('(no target selector)')) + '</code></div>';
                const htmlPart = shortHtml
                    ? '<div class="example-node-code"><code translate="no">' + escapeHtml(shortHtml) + '</code></div>'
                    : '';
                const picture = buildElementScreenshotHtml(n, name);
                const where = '<div class="el-where' + (picture ? ' has-picture' : '') + '">' +
                    '<div class="el-where-code"><p class="el-label">' + escapeHtml(t('Element')) + '</p>' + selectorRow + htmlPart + '</div>' +
                    picture + '</div>';

                const sourceAtomicRules = normalizeStringListUnique(n?.sourceAtomicRules);
                const sourceAtomicFromContrib = normalizeStringListUnique(
                    (Array.isArray(n?.sourceContributors) ? n.sourceContributors : []).map((c) => c?.testId)
                );
                const resolvedAtomicRules = sourceAtomicRules.length ? sourceAtomicRules : sourceAtomicFromContrib;
                const urls = [...new Set((Array.isArray(n.urls) ? n.urls : []))];
                // The check that flagged it, and the page it is on, last.
                const meta = [
                    resolvedAtomicRules.length
                        ? '<span class="node-check">' + escapeHtml(resolvedAtomicRules.length === 1 ? t('Check:') : t('Checks:')) + ' <code translate="no">' + escapeHtml(resolvedAtomicRules.join(', ')) + '</code></span>'
                        : '',
                    urls.length
                        ? '<span class="node-urls">' + escapeHtml(t('Page:')) + ' ' + urls.map((url) => '<a href="' + escapeAttr(url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(url) + '</a>').join(', ') + '</span>'
                        : ''
                ].filter(Boolean).join('');

                return '<div class="example-node el-view" data-occ="' + nodeIndex + '"' + (paged && nodeIndex > 0 ? ' hidden' : '') + '>' +
                    header + failurePart + buildOccurrenceGuidanceHtml(n, { stepsShown: !!shared }) + where +
                    buildOccurrenceDetailsHtml(n) +
                    (meta ? '<div class="el-meta">' + meta + '</div>' : '') +
                    '</div>';
            })
            .join('');
    }

    // Body of the "details" dialog for a can't-tell rollup that matched no single
    // element (e.g. wcag-4.1.2-name). Lists the contributing atomic checks a human
    // must verify, reusing the same node/detail markup as the occurrence dialog.
    function buildReviewHintsBodyHtml(hints) {
        const checks = Array.isArray(hints.checksIds) ? hints.checksIds : [];
        const contrib = Array.isArray(hints.contributors) ? hints.contributors : [];

        const intro = hints.isComposite
            ? t('This grouped rule matched no single element, so it could not be auto-verified. Review the contributing checks below manually.')
            : t('No direct element match was reported, so this could not be auto-verified. Review the contributing checks below manually.');

        const checksItems = checks
            .map((c) => '<li><code>' + escapeHtml(String(c)) + '</code></li>')
            .join('');
        const checksBlock = checksItems
            ? '<div class="node-detail"><strong>' + escapeHtml(t('Checks to review:')) + '</strong><ul>' + checksItems + '</ul></div>'
            : '';

        const contribItems = contrib
            .map((c) => {
                const id = c && c.testId ? String(c.testId) : '';
                if (!id) return '';
                const outcome = c && c.outcome ? ' (' + String(c.outcome) + ')' : '';
                return '<li><code>' + escapeHtml(id) + '</code>' + escapeHtml(outcome) + '</li>';
            })
            .filter(Boolean)
            .join('');
        const contribBlock = contribItems
            ? '<div class="node-detail"><strong>' + escapeHtml(t('Contributors:')) + '</strong><ul>' + contribItems + '</ul></div>'
            : '';

        const reasonBlock = hints.reasonCode
            ? '<div class="node-detail"><strong>' + escapeHtml(t('Reason:')) + '</strong> <code>' + escapeHtml(String(hints.reasonCode)) + '</code></div>'
            : '';

        return (
            '<div class="example-node">' +
            '<div class="node-detail">' + escapeHtml(intro) + '</div>' +
            checksBlock +
            contribBlock +
            reasonBlock +
            '</div>'
        );
    }

    // The button that opens a card's elements below it, in place of a
    // dialog: the card stays where it was, its elements beside the page.
    const ICON_TARGET = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
    const ICON_INSPECT = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 4h10v4M4 4v14h6"/><path d="M13 13l8 3-3.5 1.5L16 21z"/></svg>';
    const CHEVRON = '<svg class="occ-chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6"/></svg>';
    function occToggleHtml(panelId, ariaLabel) {
        return '<button type="button" class="occ-toggle" aria-expanded="false" aria-controls="' + escapeAttr(panelId) + '" aria-label="' + escapeAttr(ariaLabel) + '" title="' + escapeAttr(t('Details')) + '">' +
            '<span class="visually-hidden">' + escapeHtml(t('Details')) + '</span>' + CHEVRON + '</button>';
    }
    function occPanelId(index, rowIndex, ruleId) {
        const safeRule = String(ruleId || 'rule').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 40);
        return `occ-s${index}-r${rowIndex}-${safeRule}`;
    }

    // A can't-tell rollup that matched no single element: its side shows
    // what to review, its panel the checks to review by hand.
    function buildReviewHintsCellHtml({ hints, index, rowIndex, ruleId, impact, enableDialogs }) {
        const shortLabel = t('Needs review');

        // Minimal mode: keep it to a compact label, nothing to open.
        if (!enableDialogs) {
            return { side: '<span class="instances-meta">' + escapeHtml(shortLabel) + '</span>', panel: '' };
        }

        const panelId = occPanelId(index, rowIndex, ruleId) + '-review';
        const ruleLabel = ruleId || t('rule');
        const toggleLabel = t('View manual-review guidance for {rule}, {impact} impact', { rule: ruleLabel, impact: impactWord(impact) });
        return {
            side: impactPillHtml(impact) +
                '<span class="instances-meta">' + escapeHtml(shortLabel) + '</span>',
            toggle: occToggleHtml(panelId, toggleLabel),
            panel: '<td role="cell" class="issue-occ" id="' + escapeAttr(panelId) + '" hidden>' + buildReviewHintsBodyHtml(hints) + '</td>'
        };
    }

    function buildInstancesCellHtml({ nodes, index, rowIndex, ruleId, impact, type, enableDialogs, reviewHints, title = '' }) {
        const nodeCount = Array.isArray(nodes) ? nodes.length : 0;
        if (!nodeCount) {
            const hints = (reviewHints && typeof reviewHints === 'object') ? reviewHints : null;
            const hasHints = !!hints && (
                (Array.isArray(hints.checksIds) && hints.checksIds.length > 0) ||
                (Array.isArray(hints.contributors) && hints.contributors.length > 0) ||
                !!hints.reasonCode
            );
            // A cantTell rollup (e.g. wcag-4.1.2-name) is emitted only when a
            // contributing check actually ran and came back inconclusive, so it
            // always carries the checks/contributors that need a human. Surface
            // them in the card like its elements would be, instead of a bare,
            // composite-name-only "No instances".
            if (type === 'cantTell' && hasHints) {
                return buildReviewHintsCellHtml({ hints, index, rowIndex, ruleId, impact, enableDialogs });
            }
            return { side: '<span class="instances-meta">' + escapeHtml(t('No instances reported.')) + '</span>', panel: '' };
        }

        const countHtml = impactPillHtml(impact) +
            '<span class="instances-meta">' + escapeHtml(t('{count, plural, one {# element} other {# elements}}', { count: nodeCount })) + '</span>';

        // Minimal mode: just show the count, nothing to open.
        if (!enableDialogs) {
            return { side: countHtml, panel: '' };
        }

        const panelId = occPanelId(index, rowIndex, ruleId);
        const shown = orderedNodesOf(nodes, type).length;
        const instanceCountLabel = type === 'fail' ? t('{count, plural, one {# occurrence} other {# occurrences}}', { count: nodeCount }) : t('{count, plural, one {# instance} other {# instances}}', { count: nodeCount });
        const ruleLabel = ruleId || t('rule');
        const toggleLabel = t('View details for {rule}, {impact} impact, {occurrences}', { rule: ruleLabel, impact: impactWord(impact), occurrences: instanceCountLabel });

        // One element at a time, as a pager moves through them; one
        // element needs none.
        // At the top of the open card, and kept in view while it is read
        // (sticky, ui.css): what the finding is, which of its elements is
        // shown, its Highlight, and closing it.
        const pager = shown > 1
            ? '<div class="occ-pager" role="group" aria-label="' + escapeAttr(t('Elements')) + '">' +
              '<button type="button" class="occ-prev" aria-label="' + escapeAttr(t('Previous element')) + '" title="' + escapeAttr(t('Previous element')) + ' (←)" disabled>' +
              '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 6l-6 6 6 6"/></svg></button>' +
              '<span class="occ-pos" aria-live="polite" data-total="' + shown + '">' + escapeHtml(t('Element {n} of {total}', { n: 1, total: shown })) + '</span>' +
              '<button type="button" class="occ-next" aria-label="' + escapeAttr(t('Next element')) + '" title="' + escapeAttr(t('Next element')) + ' (→)">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"/></svg></button>' +
              '</div>'
            : '';
        const bar = '<div class="occ-bar">' +
            '<span class="occ-bar-glyph" aria-hidden="true">' + resultGlyphHtml(type, 'sm') + '</span>' +
            '<button type="button" class="occ-bar-title" title="' + escapeAttr(t('Back to the top of the finding')) + '">' + escapeHtml(title) + '</button>' +
            pager +
            // The shown element's Highlight, mirrored (main.js).
            '<button type="button" class="occ-bar-hl el-btn" aria-pressed="false" aria-label="' + escapeAttr(t('Highlight the element shown')) + '" title="' + escapeAttr(t('Highlight')) + '">' + ICON_TARGET + '</button>' +
            '<button type="button" class="occ-bar-close" aria-label="' + escapeAttr(t('Close details')) + '" title="' + escapeAttr(t('Close details')) + '">' + CHEVRON + '</button>' +
            '</div>';
        return {
            side: countHtml,
            toggle: occToggleHtml(panelId, toggleLabel),
            panel: '<td role="cell" class="issue-occ" id="' + escapeAttr(panelId) + '" hidden data-occ-at="0">' +
                bar + '<div class="occ-list">' + buildInstancesListHtml(nodes, type, { paged: shown > 1 }) + '</div></td>'
        };
    }

    function buildIssueRowHtml(issue, { index, rowIndex, type, enableDialogs }) {
        const impactClass = issue?.impact ? 'impact-' + issue.impact : '';
        const nodes = Array.isArray(issue?.nodes) ? issue.nodes : [];

        const statusTextMap = { fail: t('Failed'), cantTell: t('Needs review'), pass: t('Passed') };
        const group = type === 'cantTell' ? reviewGroupOfIssue(issue) : 'open';
        const status = resultGlyphHtml(type, 'sm') + (group !== 'open' ? leanBadgeHtml(group) : '');
        const statusText = statusTextMap[type] || '';

        const groupedTagsHtml = buildGroupedTagsHtml(issue);
        const helpLink = buildHelpLinkHtml(issue);

        const cells = buildInstancesCellHtml({
            nodes,
            index,
            rowIndex,
            ruleId: issue.id || '',
            impact: issue.impact || 'unknown',
            type,
            enableDialogs,
            reviewHints: issue.reviewHints,
            title: issue.help || issue.description || issue.id || ''
        });

        // Its elements, for the page to highlight (page-highlight.js), with
        // the page they are on, so a finding of another page is not looked
        // for in this one.
        // Numbered as the card lists them, so the page's badges match.
        const targets = globalThis.A11Y_PAGE_HIGHLIGHT ? globalThis.A11Y_PAGE_HIGHLIGHT.targetsOf(orderedNodesOf(nodes, type)) : [];
        const pageUrl = (nodes.find((n) => Array.isArray(n.urls) && n.urls[0]) || {}).urls?.[0] || '';
        const highlightAttrs = targets.length
            ? ' data-targets="' + escapeAttr(JSON.stringify(targets)) + '"' +
              ' data-tone="' + escapeAttr(type || 'fail') + '"' +
              ' data-label="' + escapeAttr(issue.help || issue.id || '') + '"' +
              (pageUrl ? ' data-page-url="' + escapeAttr(pageUrl) + '"' : '')
            : '';
        // All of its elements highlighted on the page, kept until turned off.
        const locateBtn = targets.length && enableDialogs
            ? '<button type="button" class="card-hl-btn" aria-pressed="false" aria-label="' + escapeAttr(t('Highlight on the page: {name}', { name: issue.help || issue.id || t('this finding') })) + '">' +
              ICON_TARGET + '<span>' + escapeHtml(t('Highlight')) + '</span></button>'
            : '';

        // The roles keep the cells a table to a screen reader while the rows
        // are laid out as cards (see .issues-table in ui.css). What the
        // finding is comes before its elements and actions, as it is read.
        return (
            '<tr role="row" class="' + escapeAttr(type || '') + (group === 'leanFail' ? ' lean-fail' : '') + '"' + highlightAttrs + '>' +
            '<td role="cell" class="issue-status">' + status + '<span class="visually-hidden">' + escapeHtml(statusText) + '</span></td>' +
            '<td role="cell" class="issue-main">' +
            // Its title opens its details, the chevron after it too.
            '<div class="issue-head"><p class="issue-title">' + withLang(escapeHtml(issue.help || issue.description || ''), issue.lang) + '</p>' + (cells.toggle || '') + '</div>' +
            // Its criteria, its rule and where to learn more, on one line.
            (groupedTagsHtml || issue.id || helpLink
                ? '<div class="issue-meta">' + groupedTagsHtml +
                  (issue.id ? '<span class="issue-rule"><span class="visually-hidden">' + escapeHtml(t('Rule:')) + ' </span><code>' + escapeHtml(issue.id) + '</code></span>' : '') +
                  (helpLink ? ' ' + helpLink : '') +
                  '</div>'
                : '') +
            '</td>' +
            '<td role="cell" class="issue-status issue-side ' + escapeAttr(impactClass) + '">' + cells.side +
            (locateBtn ? '<span class="issue-actions">' + locateBtn + '</span>' : '') + '</td>' +
            cells.panel +
            '</tr>'
        );
    }

    function buildIssuesTableShellHtml({ ariaLabel, bodyHtml, failCount, cantTellCount }) {
        return (
            '<div class="table-container">' +
            '<table role="table" class="issues-table" aria-label="' + escapeAttr(t('Accessibility results: {name}', { name: ariaLabel || '' })) + '">' +
            '<colgroup>' +
            '<col style="width: 8%">' +
            '<col style="width: 11%">' +
            '<col style="width: 60%">' +
            '</colgroup>' +
            '<thead role="rowgroup"><tr role="row">' +
            '<th role="columnheader" scope="col" class="issue-status">' + escapeHtml(t('Status')) + '</th>' +
            '<th role="columnheader" scope="col">' + escapeHtml(t('Finding')) + '</th>' +
            '<th role="columnheader" scope="col" class="issue-status">' + escapeHtml(t('Elements')) + '</th>' +
            // The column of a card's details, once opened below it.
            '<th role="columnheader" scope="col">' + escapeHtml(t('Details')) + '</th>' +
            '</tr></thead>' +
            '<tbody role="rowgroup">' + (bodyHtml || '') + '</tbody>' +
            '</table>' +
            '</div>'
        );
    }

    function buildIssuesTableHtml({ fail, cantTell }, { index, label }, options) {
        const hasAny = (fail && fail.length) || (cantTell && cantTell.length);
        if (!hasAny) {
            return '<div class="no-results">' + resultGlyphHtml('pass') +
                '<div><p class="no-results-title">' + escapeHtml(t('No failures and nothing to review')) + '</p>' +
                '<p class="no-results-text">' + escapeHtml(t('Automated checks cover only part of WCAG: check the rest of this page by hand.')) + '</p></div></div>';
        }

        const enableDialogs = !!options?.enableDialogs;

        const rowsFail = sortByImpact(fail).map((issue, idx) =>
            buildIssueRowHtml(issue, { index, rowIndex: idx, type: 'fail', enableDialogs })
        ).join('');

        const rowsCantTell = sortForReview(cantTell).map((issue, idx) =>
            buildIssueRowHtml(issue, { index, rowIndex: idx, type: 'cantTell', enableDialogs })
        ).join('');

        return buildIssuesTableShellHtml({
            ariaLabel: label,
            bodyHtml: rowsFail + rowsCantTell,
            failCount: Array.isArray(fail) ? fail.length : 0,
            cantTellCount: Array.isArray(cantTell) ? cantTell.length : 0
        });
    }

    // The scan at a glance, above its findings: what it checked against,
    // the three counts as tiles, the failures by impact as a bar, and a
    // filter for the findings below. As the summary line, counts come from
    // canonical.findings, else from the scan's own summary.
    let overviewCount = 0;
    function scanCounts(scan) {
        const findings = getFindings(scan);
        const s = scan?.summary || {};
        const count = (o, fallback) => (findings.length ? findings.filter((f) => f?.outcome === o).length : (fallback ?? 0));
        return {
            fail: count('fail', s.failCount),
            cantTell: count('cantTell', s.reviewCount),
            pass: count('pass', s.passesCount)
        };
    }

    // The share of checked criteria that passed, as a ring: a fact about
    // this scan, not a score, and never a claim that the page conforms.
    let ringSeq = 0;
    function ringHtml({ fail, cantTell, pass }) {
        const total = fail + cantTell + pass;
        if (!total) return '';
        const r = 26, c = 2 * Math.PI * r;
        const seg = (n) => (n / total) * c;
        // A thin gap between segments, so each reads as its own without its
        // colour: a real gap, showing the card behind. As the lab's ring.
        const parts = [['pass', seg(pass)], ['cantTell', seg(cantTell)], ['fail', seg(fail)]].filter((p) => p[1] > 0);
        const gap = parts.length > 1 ? 1.3 : 0;
        // Needs review is striped, as in the lab: its pattern in this ring's own id.
        const hatch = 'ring-hatch-' + (++ringSeq);
        let offset = 0;
        const arcs = parts.map(([cls, len]) => {
            const shown = Math.max(len - gap, Math.min(len, 0.8));
            const out = '<circle class="ring-arc ring-arc--' + cls + '" cx="32" cy="32" r="' + r + '" stroke-dasharray="' +
                shown.toFixed(2) + ' ' + (c - shown).toFixed(2) + '" stroke-dashoffset="' + (-(offset + (len - shown) / 2)).toFixed(2) + '"' +
                (cls === 'cantTell' ? ' style="stroke:url(#' + hatch + ')"' : '') + '/>';
            offset += len;
            return out;
        }).join('');
        const defs = cantTell
            ? '<defs><pattern id="' + hatch + '" patternUnits="userSpaceOnUse" width="2.6" height="2.6" patternTransform="rotate(45)">' +
              '<rect class="ring-hatch-bg" width="2.6" height="2.6"/><rect class="ring-hatch-line" width="1" height="2.6"/></pattern></defs>'
            : '';
        const stack = String(pass).length + String(total).length > 6;
        const len = stack
            ? Math.max(String(pass).length, 0.6 * (String(total).length + 1))
            : String(pass).length + 0.7 * (1 + String(total).length);
        return (
            '<div class="ring" role="img" aria-label="' + escapeAttr(t('{pass} of {total} checked criteria passed', { pass, total })) + '">' +
            '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">' + defs +
            '<g transform="rotate(-90 32 32)">' + arcs + '</g></svg>' +
            // Long values stack "/total" under the number; --len is the widest line in em,
            // so big numbers shrink to stay inside the hole, not over the arc.
            '<span class="ring-text" aria-hidden="true"><span class="ring-value' + (stack ? ' ring-value--stack' : '') + '" style="--len:' + len.toFixed(1) + '">' + pass + '<span class="ring-of">/' + total + '</span></span>' +
            '<span class="ring-label">' + escapeHtml(t('passed')) + '</span></span>' +
            '</div>'
        );
    }

    function buildScanOverviewHtml(scan, { fail, cantTell }) {
        const counts = scanCounts(scan);
        overviewCount += 1;
        const id = 'ov' + overviewCount;
        const profilesLabel = globalThis.A11Y_REPORT_SCAN?.scanProfilesLabel(scan);
        const tile = (key, n, label, glyph) =>
            '<div class="stat-tile stat-tile--' + key + (n ? '' : ' is-zero') + '">' +
            '<span class="stat-tile-head">' + resultGlyphHtml(glyph, 'sm') + '<span class="stat-tile-label">' + escapeHtml(t(label)) + '</span></span>' +
            '<span class="stat-tile-value">' + n + '</span>' +
            '</div>';

        // Failures by impact: each impact's share of the failing findings.
        const byImpact = new Map();
        for (const r of fail || []) {
            const k = IMPACT_LABELS[r?.impact] ? r.impact : 'other';
            byImpact.set(k, (byImpact.get(k) || 0) + 1);
        }
        const totalFail = (fail || []).length;
        const order = ['critical', 'serious', 'moderate', 'minor', 'info', 'other'];
        const severityHtml = totalFail
            ? '<div class="severity">' +
              '<div class="severity-bar" aria-hidden="true">' +
              order.filter((k) => byImpact.get(k)).map((k) =>
                  '<span class="severity-seg severity-seg--' + k + '" style="flex-grow:' + byImpact.get(k) + '"></span>').join('') +
              '</div>' +
              '<ul class="severity-legend" aria-label="' + escapeAttr(t('Failures by impact')) + '">' +
              order.filter((k) => byImpact.get(k)).map((k) =>
                  '<li><span class="severity-dot severity-seg--' + k + '" aria-hidden="true"></span>' +
                  escapeHtml(t(SEVERITY_COUNTS[k] || SEVERITY_COUNTS.other, { count: byImpact.get(k) })) + '</li>').join('') +
              '</ul></div>'
            : '';

        const nFail = (fail || []).length;
        const nReview = (cantTell || []).length;
        // Switches that keep every failure, or every finding to review,
        // highlighted on the page; one with nothing to show is disabled.
        const withTargets = (rows) => (rows || []).some((r) => (r.nodes || []).some((n) => Array.isArray(n.target) && n.target.length));
        // Named by their words alone, as seen, in their group "Highlight
        // on the page", so speech input finds them by what is shown.
        const hlSwitch = (tone, word, has) =>
            '<button type="button" class="hl-all" role="switch" aria-checked="false" data-tone="' + tone + '"' + (has ? '' : ' disabled') + '>' +
            '<span class="hl-all-track" aria-hidden="true"><span class="hl-all-thumb"></span></span>' + escapeHtml(word) + '</button>';
        const anyTargets = withTargets(fail) || withTargets(cantTell);
        const switchHtml = anyTargets && globalThis.A11Y_PAGE_HIGHLIGHT
            ? '<div class="hl-switches" role="group" aria-label="' + escapeAttr(t('Highlight on the page')) + '">' +
              // The card's Highlight icon: these do what it does, for a kind.
              '<span class="hl-switches-label" aria-hidden="true">' + ICON_TARGET + escapeHtml(t('Highlight')) + '</span>' +
              hlSwitch('fail', t('Failures'), withTargets(fail)) +
              hlSwitch('cantTell', t('Needs review'), withTargets(cantTell)) +
              '</div>'
            : '';
        const filterHtml = (nFail && nReview)
            ? '<div class="results-filter" role="group" aria-label="' + escapeAttr(t('Show findings')) + '">' +
              '<button type="button" class="seg" data-filter="all" aria-pressed="true">' + escapeHtml(t('All')) + ' <span class="seg-count">' + (nFail + nReview) + '</span></button>' +
              '<button type="button" class="seg" data-filter="fail" aria-pressed="false">' + escapeHtml(t('Failures')) + ' <span class="seg-count">' + nFail + '</span></button>' +
              '<button type="button" class="seg" data-filter="cantTell" aria-pressed="false">' + escapeHtml(t('Needs review')) + ' <span class="seg-count">' + nReview + '</span></button>' +
              '</div>'
            : '';

        return (
            '<section class="scan-overview" aria-labelledby="' + id + '-title">' +
            '<div class="scan-overview-head">' +
            '<h2 class="scan-overview-title" id="' + id + '-title">' + escapeHtml(t('Summary')) + '</h2>' +
            (profilesLabel ? '<span class="scan-overview-profile">' + escapeHtml(String(profilesLabel)) + '</span>' : '') +
            (scan?.context ? '<span class="scan-overview-profile">' + escapeHtml(t('Within {selector}', { selector: scan.context })) + '</span>' : '') +
            '</div>' +
            '<div class="overview-grid">' + ringHtml(counts) +
            '<div class="stat-tiles">' +
            tile('fail', counts.fail, msg('Failures'), 'fail') +
            tile('cantTell', counts.cantTell, msg('Needs review'), 'cantTell') +
            tile('pass', counts.pass, msg('Passed'), 'pass') +
            // The page's picture, small, filled in by the panel (main.js).
            '</div><div class="overview-shot" hidden></div></div>' +
            severityHtml +
            '</section>' +
            (filterHtml || switchHtml ? '<div class="results-toolbar">' + filterHtml + switchHtml + '</div>' : '')
        );
    }

    function applyResultsFilter(btn) {
        const group = btn.closest('.results-filter');
        if (!group) return;
        const value = btn.getAttribute('data-filter') || 'all';
        group.querySelectorAll('button[data-filter]').forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
        // The table it filters is the next one after its toolbar.
        let el = (group.closest('.results-toolbar') || group).nextElementSibling;
        while (el && !el.classList.contains('table-container') && !el.querySelector?.('.table-container')) el = el.nextElementSibling;
        const container = el && (el.classList.contains('table-container') ? el : el.querySelector('.table-container'));
        if (container) container.setAttribute('data-filter', value);
    }

    // Notes on what a scan could not see on the page (a hook the page's own
    // scripts got around, forced colors) qualify some results, not the whole
    // scan: they go below the results, collapsed, as in the lab.
    const SCAN_NOTICES_AFTER = new Set(['listener-hook', 'internals-hook', 'live-region-hook', 'forced-colors', 'language-mismatch']);
    function scanNoticeMessages(scan, after) {
        const notices = Array.isArray(scan?.canonical?.notices) ? scan.canonical.notices : [];
        return [...new Set(notices
            .filter((n) => SCAN_NOTICES_AFTER.has(n?.code) === after)
            .map((n) => noticeText(n).trim())
            .filter(Boolean))];
    }

    // A note in the interface's language, from the values it keeps beside
    // its English message (params); the message as it is for a note this
    // has no wording for, or in English.
    const NOTICE_TEXT = {
        'context-unmatched': msg('surea11y scanned nothing: the scan scope {scope} matched no element on the page.'),
        'context-partly-unmatched': msg('Part of the scan scope matched no element, so surea11y did not scan it: {selectors}.'),
        'page-not-ready': msg('The page was still loading when it was scanned ({pending}, after waiting {ms} ms). Layout and contrast results may differ on a scan taken once it has loaded.'),
        'frames-not-scanned': msg('This page has {count, plural, one {# frame} other {# frames}} (iframe), which the extension does not scan: their content is not in these results. The lab’s scan step scans them.'),
        'profiles-unsupported': msg('This surea11y release scans one profile at a time, so it checked the scan’s WCAG target alone, not {names}. Rebuild the extension with a newer one.')
    };
    const NOT_RUN_TEXT = {
        'unknown-profile': msg('This surea11y release has no {label} profile, so the scan did not check against it.'),
        'pack-skipped': msg('{label}’s pack did not load, so the scan did not check against it.'),
        'overridden-by-selection': msg('The scan’s own rules or tags chose what ran, so it did not check against {label}.'),
        other: msg('The scan did not check against {label}.')
    };
    function listOf(items) {
        const i18n = globalThis.A11Y_I18N;
        try { return new Intl.ListFormat(i18n ? i18n.lang : 'en', { type: 'conjunction' }).format(items); } catch { return items.join(', '); }
    }
    function noticeText(n) {
        const message = String(n?.message || '');
        const i18n = globalThis.A11Y_I18N;
        const p = n && n.params;
        if (!i18n || i18n.lang === 'en' && i18n.locale === 'en' || !p || typeof p !== 'object') return message;
        if (n.code === 'page-not-ready') {
            const pending = [];
            if (p.load) pending.push(t('the page itself'));
            if (p.fonts) pending.push(t('web fonts'));
            if (p.images) pending.push(t('{count, plural, one {# image} other {# images}}', { count: p.images }));
            if (p.domChanging) pending.push(t('changes to the page'));
            return pending.length ? t(NOTICE_TEXT['page-not-ready'], { pending: listOf(pending), ms: p.waitedMs }) : message;
        }
        if (n.code === 'profile-not-run') return t(NOT_RUN_TEXT[p.reason] || NOT_RUN_TEXT.other, { label: p.label });
        if (n.code === 'profile-unavailable') {
            return p.packs
                ? t('{name}’s pack did not load ({packs}), so it checked the standard’s WCAG criteria only: none of the rules or criteria the standard adds were run.', { name: p.name, packs: p.packs })
                : t('This surea11y release has no {name} profile, so it checked the standard’s WCAG criteria only: none of the rules or criteria the standard adds were run.', { name: p.name });
        }
        return NOTICE_TEXT[n.code] ? t(NOTICE_TEXT[n.code], p) : message;
    }

    // Notes on how the scan ran (canonical.notices): a scope that matched
    // nothing, a page still loading. They can explain a scan that looks clean.
    function buildScanNoticesHtml(scan) {
        const messages = scanNoticeMessages(scan, false);
        if (!messages.length) return '';
        return '<div class="hint scan-notices"><p class="scan-notices-title">' +
            escapeHtml(t('{count, plural, one {Note on this scan} other {Notes on this scan}}', { count: messages.length })) + '</p><ul>' +
            messages.map((m) => '<li>' + escapeHtml(m) + '</li>').join('') + '</ul></div>';
    }

    function buildScanNoticesAfterHtml(scan) {
        const messages = scanNoticeMessages(scan, true);
        if (!messages.length) return '';
        return '<details class="a11y-details scan-notices-after"><summary>' + escapeHtml(t('What this scan could not see ({count, plural, one {# note} other {# notes}})', { count: messages.length })) + '</summary>' +
            '<p class="hint">' + escapeHtml(t('Parts of this page surea11y could not fully see, and which results that affects.')) + '</p><ul>' +
            messages.map((m) => '<li>' + escapeHtml(m) + '</li>').join('') + '</ul></details>';
    }

    // Margins, read as the lab's src/js/margins.js reads them: ratios to two
    // decimals, whole pixels, "less than" under the smallest step, and a near
    // miss under a tenth of a ratio or a pixel of room.
    const NEAR_MISS_ROOM = { ratio: 0.1, px: 1 };
    const isRatioMargin = (m) => m && m.unit !== 'px';
    function formatMarginValue(m, n = m.value) {
        return isRatioMargin(m) ? `${Number(n).toFixed(2)}:1` : `${Math.round(n)} px`;
    }
    function formatMarginLimit(m) {
        const threshold = isRatioMargin(m) ? `${m.threshold}:1` : `${m.threshold} px`;
        return `${m.limit === 'max' ? 'at most' : 'at least'} ${threshold}`;
    }
    function formatMarginRoom(m) {
        if (isRatioMargin(m)) {
            return m.headroom < 0.01 ? t('less than 0.01') : (Math.floor(m.headroom * 100) / 100).toFixed(2);
        }
        return m.headroom < 1 ? t('less than 1 px') : `${Math.round(m.headroom)} px`;
    }
    function isNearMiss(m) {
        if (!m || !Number.isFinite(m.headroom)) return false;
        return m.headroom < (isRatioMargin(m) ? NEAR_MISS_ROOM.ratio : NEAR_MISS_ROOM.px);
    }

    // "Closest to the limit": for each measuring rule, the pass with the
    // least room. Starts collapsed; near misses show in the summary count.
    function buildMarginsHtml(scan) {
        const margins = (Array.isArray(scan?.canonical?.margins) ? scan.canonical.margins : [])
            .filter((m) => m && m.ruleId && Number.isFinite(m.value) && Number.isFinite(m.headroom))
            .slice()
            .sort((a, b) => Number(isNearMiss(b)) - Number(isNearMiss(a)) || String(a.ruleId).localeCompare(String(b.ruleId)));
        if (!margins.length) return '';
        const near = margins.filter(isNearMiss).length;
        const rows = margins.map((m) => {
            const nearMiss = isNearMiss(m);
            return '<tr' + (nearMiss ? ' class="a11y-margins-near"' : '') + '>' +
                '<th scope="row">' + escapeHtml(m.title || m.ruleId) +
                (m.title && m.title !== m.ruleId ? ' <code>' + escapeHtml(m.ruleId) + '</code>' : '') + '</th>' +
                '<td>' + escapeHtml(formatMarginValue(m)) + '</td>' +
                '<td>' + escapeHtml(formatMarginLimit(m)) + '</td>' +
                '<td>' + escapeHtml(formatMarginRoom(m)) + (nearMiss ? ' <span class="a11y-margins-badge">' + escapeHtml(t('near miss')) + '</span>' : '') + '</td>' +
                '<td>' + (m.selector ? '<code>' + escapeHtml(m.selector) + '</code>' : '—') + '</td>' +
                '</tr>';
        }).join('');
        return '<details class="a11y-details a11y-margins">' +
            '<summary>' + escapeHtml(near ? t('Closest to the limit ({count, plural, one {# near miss} other {# near misses}})', { count: near }) : t('Closest to the limit')) + '</summary>' +
            '<p class="hint">' + escapeHtml(t('For each rule that measures against a limit, the element that met it with the least room. These are passes; a near miss is one a small change in colour, text or layout would turn into a failure.')) + '</p>' +
            '<div class="a11y-margins-wrap"><table class="a11y-margins-table">' +
            '<thead><tr><th scope="col">' + escapeHtml(t('Rule')) + '</th><th scope="col">' + escapeHtml(t('Closest')) + '</th><th scope="col">' + escapeHtml(t('Limit')) + '</th>' +
            '<th scope="col">' + escapeHtml(t('Room left')) + '</th><th scope="col">' + escapeHtml(t('Element')) + '</th></tr></thead>' +
            '<tbody>' + rows + '</tbody></table></div></details>';
    }

    // A card's elements, opened below it; and which of them it shows.
    function setCardOpen(row, open) {
        const panel = row && row.querySelector('.issue-occ');
        const toggle = row && row.querySelector('.occ-toggle');
        if (!panel || !toggle) return false;
        panel.hidden = !open;
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        row.classList.toggle('is-open', open);
        return true;
    }
    function elementAt(row) {
        const panel = row && row.querySelector('.issue-occ');
        return panel ? Number(panel.getAttribute('data-occ-at') || 0) : 0;
    }
    // Shows the element at i (as the pager does), and says which.
    function showElement(row, i) {
        const panel = row && row.querySelector('.issue-occ');
        const pos = panel && panel.querySelector('.occ-pos');
        if (!pos) return -1;
        const total = Number(pos.getAttribute('data-total')) || 1;
        const at = Math.max(0, Math.min(total - 1, i));
        panel.setAttribute('data-occ-at', String(at));
        panel.querySelectorAll('.occ-list > .example-node').forEach((node) => {
            node.hidden = Number(node.getAttribute('data-occ')) !== at;
        });
        pos.textContent = t('Element {n} of {total}', { n: at + 1, total });
        const prev = panel.querySelector('.occ-prev');
        const next = panel.querySelector('.occ-next');
        if (prev) prev.disabled = at === 0;
        if (next) next.disabled = at === total - 1;
        return at;
    }
    function stepElement(row, step) {
        const panel = row && row.querySelector('.issue-occ');
        if (!panel || panel.hidden || !panel.querySelector('.occ-pos')) return -1;
        const before = elementAt(row);
        const at = showElement(row, before + step);
        if (at !== before && typeof CustomEvent === 'function') {
            try { row.dispatchEvent(new CustomEvent('a11y-element-shown', { bubbles: true, detail: { index: at } })); } catch {}
        }
        return at;
    }
    function renderInto(outEl, scan, options = {}) {
        if (!outEl) return;

        // outEl is the <pre>, used as a container rather than preformatted text.
        outEl.classList.add('out-as-html');
        outEl.textContent = '';

        const url = scan?.url || scan?.canonical?.page?.url || '';
        const label = scan?.label || scan?.id || t('Scan');

        const fail = mergeCompositeIssueRows(getFindingsByOutcome(scan, 'fail').map(f => findingToIssueRow(f, url, (globalThis.A11Y_REPORT_SCAN?.scanListingStandardId(scan) ?? null))));
        const cantTell = mergeCompositeIssueRows(getFindingsByOutcome(scan, 'cantTell').map(f => findingToIssueRow(f, url, (globalThis.A11Y_REPORT_SCAN?.scanListingStandardId(scan) ?? null))));

        const bestPractices = buildBestPracticesSectionHtml(scan, { url, label, enableDialogs: options.enableDialogs !== false });
        const hasRequirements = getFindings(scan).length > 0;

        outEl.innerHTML =
            buildScanOverviewHtml(scan, { fail, cantTell }) +
            buildScanNoticesHtml(scan) +
            (hasRequirements || !bestPractices
                ? buildIssuesTableHtml(
                    { fail, cantTell },
                    { index: 0, label },
                    { enableDialogs: options.enableDialogs !== false } // default true
                )
                : '') +
            bestPractices +
            buildMarginsHtml(scan) +
            buildScanNoticesAfterHtml(scan);

        // Said once drawn, so the highlights' buttons can show the page's state.
        if (typeof CustomEvent === 'function') {
            try { outEl.dispatchEvent(new CustomEvent('a11y-cards-rendered', { bubbles: true })); } catch {}
        }

        // Wire the cards' buttons (delegated)
        if (options.enableDialogs !== false) {
            // prevent duplicate listeners if renderInto is called repeatedly
            if (!outEl.__a11yIssuesDlgBound) {
                outEl.__a11yIssuesDlgBound = true;

                outEl.addEventListener('click', (event) => {
                    // A finding's title opens its details, as its chevron does.
                    const titleHit = event.target.closest('.issue-title');
                    if (titleHit && !event.target.closest('a') && !String(window.getSelection?.() || '')) {
                        const own = titleHit.closest('tr')?.querySelector('.occ-toggle');
                        if (own) { own.click(); return; }
                    }

                    const toggle = event.target.closest('.occ-toggle');
                    if (toggle) {
                        const row = toggle.closest('tr');
                        setCardOpen(row, toggle.getAttribute('aria-expanded') !== 'true');
                        return;
                    }

                    const barTitle = event.target.closest('.occ-bar-title');
                    if (barTitle) {
                        const row = barTitle.closest('tr');
                        row?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
                        row?.querySelector('.occ-toggle')?.focus({ preventScroll: true });
                        return;
                    }
                    const barClose = event.target.closest('.occ-bar-close');
                    if (barClose) {
                        const row = barClose.closest('tr');
                        row?.querySelector('.occ-toggle')?.click();
                        row?.querySelector('.occ-toggle')?.focus({ preventScroll: true });
                        if (row && row.getBoundingClientRect().top < 0) row.scrollIntoView?.({ block: 'nearest' });
                        return;
                    }

                    const step = event.target.closest('.occ-prev, .occ-next');
                    if (step) {
                        stepElement(step.closest('tr'), step.classList.contains('occ-next') ? 1 : -1);
                        return;
                    }

                    const filterBtn = event.target.closest('.results-filter button[data-filter]');
                    if (filterBtn) {
                        applyResultsFilter(filterBtn);
                        return;
                    }

                    const copyBtn = event.target.closest('.copy-selector-btn');
                    if (copyBtn) {
                        copyText(copyBtn.getAttribute('data-selector'))
                            .then((ok) => flashButtonResult(copyBtn, ok, t('Copied'), t('Copy failed')))
                            .catch(() => flashButtonResult(copyBtn, false, t('Copied'), t('Copy failed')));
                        return;
                    }

                    const inspectBtn = event.target.closest('.inspect-selector-btn');
                    if (inspectBtn) {
                        let hosts = [];
                        try { hosts = JSON.parse(inspectBtn.getAttribute('data-shadow-hosts') || '[]'); } catch { hosts = []; }
                        inspectSelector(inspectBtn.getAttribute('data-selector'), hosts)
                            .then((ok) => {
                                flashButtonResult(inspectBtn, ok, t('Inspecting'), t('Not on page'));
                                // Said where the panel can say it: the Accessibility
                                // pane is one no extension can open.
                                if (ok && typeof CustomEvent === 'function') {
                                    try { outEl.dispatchEvent(new CustomEvent('a11y-inspected', { bubbles: true })); } catch {}
                                }
                            })
                            .catch(() => flashButtonResult(inspectBtn, false, t('Inspecting'), t('Not on page')));
                    }
                });
            }
        }
    }

    globalThis.A11Y_ISSUES_TABLE = {
        __loaded: true,
        renderInto,
        // For the keys and the page's highlight (main.js).
        setCardOpen,
        showElement,
        stepElement,
        elementAt,
        // Exposed so a test can hold them to the lab's src/js/margins.js.
        formatMarginValue,
        formatMarginLimit,
        formatMarginRoom,
        isNearMiss
    };
})();