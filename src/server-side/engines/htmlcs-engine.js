'use strict';

/**
 * Engine adapter for HTML_CodeSniffer (Squiz). It reports errors and warnings
 * only: no passes, no severity, and no list of its rules.
 */

const fs = require('fs');
const { finding, canonicalOf, scopeUnmatchedNotice } = require('./adapter-support');

const ENGINE = { id: 'htmlcs', name: 'HTML_CodeSniffer', version: require('html_codesniffer/package.json').version };
const SOURCE = fs.readFileSync(require.resolve('html_codesniffer/build/HTMLCS.js'), 'utf8');

/** Runs in the page: HTML_CodeSniffer's messages, each with its element's selector. */
function sniff(standard, include, exclude) {
    const selectorOf = (el) => {
        const parts = [];
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
            if (n.id) { parts.unshift('#' + CSS.escape(n.id)); break; }
            const same = n.parentElement ? [...n.parentElement.children].filter((s) => s.localName === n.localName) : [];
            parts.unshift(n.localName + (same.length > 1 ? `:nth-of-type(${same.indexOf(n) + 1})` : ''));
        }
        return parts.join(' > ');
    };
    return new Promise((resolve, reject) => {
        const root = include ? document.querySelector(include) : document;
        if (!root) { resolve(null); return; }
        window.HTMLCS.process(standard, root, () => resolve(window.HTMLCS.getMessages().map((m) => {
            const el = m.element && m.element.nodeType === 1 ? m.element : null;
            return {
                type: m.type,
                code: m.code,
                msg: m.msg,
                selector: el ? selectorOf(el) : null,
                html: el ? el.outerHTML.slice(0, 300) : '',
                excluded: !!el && exclude.some((s) => el.closest(s)),
            };
        })), () => reject(new Error(`HTML_CodeSniffer could not load ${standard}`)));
    });
}

async function runOnPage(page, { selection, contextSelector, excludeSelectors } = {}) {
    const pageUrl = page.url();
    const pageTitle = await page.title().catch(() => null);
    const notices = [];
    await page.evaluate(SOURCE);
    const messages = await page.evaluate(sniff, `WCAG2${(selection && selection.level) || 'AA'}`, contextSelector || null, excludeSelectors || []);
    if (!messages) notices.push(scopeUnmatchedNotice(ENGINE, contextSelector));

    const { ERROR, WARNING } = { ERROR: 1, WARNING: 2 };
    const byRule = new Map();
    for (const m of messages || []) {
        if (m.excluded || (m.type !== ERROR && m.type !== WARNING)) continue;
        const outcome = m.type === ERROR ? 'fail' : 'cantTell';
        // WCAG2AA.Principle1.Guideline1_1.1_1_1.H37 -> 1.1.1, H37
        const [, , , criterion, ...technique] = m.code.split('.');
        const sc = criterion.split('_').slice(0, 3).join('.');
        const ruleId = `${sc}-${technique.join('.')}`;
        const key = `${outcome}:${ruleId}`;
        if (!byRule.has(key)) {
            byRule.set(key, finding({
                engine: ENGINE, ruleId, outcome, title: m.msg, tags: [`wcag${sc.replace(/\./g, '')}`], criteria: [sc], occurrences: [],
            }));
        }
        byRule.get(key).occurrences.push({
            pageUrl, target: m.selector ? [m.selector] : [], html: m.html, failureSummary: m.msg, summary: m.msg, occurrenceOutcome: outcome,
        });
    }

    return {
        native: { engineId: ENGINE.id, url: pageUrl, messages },
        canonical: canonicalOf({ pageUrl, pageTitle, contextSelector, excludeSelectors, selection, findings: [...byRule.values()], notices }),
    };
}

module.exports = {
    engineId: ENGINE.id,
    engineName: ENGINE.name,
    engineVersion: ENGINE.version,
    runOnPage,
    capabilities: {
        selectsBy: 'level',
        actions: { a11yScan: { label: true, context: true, exclude: true, wcagLevel: true, timeout: true } },
    },
};
