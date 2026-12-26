'use strict';

/**
 * digest-text.js (shared)
 *
 * A digest (report-digest.js, comparison-digest.js) in words: the outline the
 * chat's agent is given with every message, and the findings, on a line each
 * or whole.
 *
 * Browser: available as globalThis.A11Y_DIGEST_TEXT.
 * Node:    module.exports.
 */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./plain-language.js'), require('./wcag-criteria.js'));
    } else {
        root.A11Y_DIGEST_TEXT = factory(root.A11Y_PLAIN_LANGUAGE, root.A11Y_WCAG_CRITERIA);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (plain, criteria) {

    const { isKnown, plainFor } = plain;
    const { understandingUrl } = criteria;

    const MAX_SCANS = 60;
    const MAX_RULES = 60;
    const MAX_PAGES = 30;

    const SPREAD = {
        component: 'in most scans, few elements each: likely a shared component',
        template: 'in most scans, many elements each: likely a template',
        page: 'in few scans, many elements each: likely a page or state of its own',
        oneOff: 'in few scans, few elements each: one-off',
    };
    const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
    const MAX_WHOLE_CHARS = 12_000;
    const MAX_LINES_CHARS = 8_000;

    const oneLine = (s, max = 200) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max)}…` : t; };
    const more = (total, shown, what) => (total > shown ? [`(${total - shown} more ${what} not listed here)`] : []);

    const isComparison = (digest) => digest.kind === 'comparison';

    /** Throws when the page sent something that is not a digest. */
    function checkDigest(digest) {
        const lists = isComparison(digest ?? {}) ? ['columns', 'narrative', 'cautions', 'pages'] : ['scans'];
        const ok = digest && digest.version === 1 && (isComparison(digest) || digest.totals)
            && [...lists, 'rules', 'findings', 'texts'].every((key) => Array.isArray(digest[key]));
        if (!ok) throw new Error('This is not a report the chat can read');
        return digest;
    }

    const CONTEXTS = {
        time: 'one subject scanned over time, oldest first',
        versions: 'versions of one subject, in the order the reader put them',
        variants: 'variants of one build, with no order between them',
    };
    const STATES = { fail: 'fails', review: 'a person has to decide', clear: 'not failing', unscanned: 'page not scanned' };
    const CHANGES = ['new', 'on a new page', 'came back', 'still failing', 'to review', 'not scanned', 'fixed', 'in all', 'in some', 'in one'];

    /** "2 new, 5 fixed", in the order that matters. */
    function changesIn(findings) {
        const counts = new Map();
        for (const f of findings) counts.set(f.change, (counts.get(f.change) || 0) + 1);
        return CHANGES.filter((change) => counts.has(change)).map((change) => `${counts.get(change)} ${change}`).join(', ');
    }

    function comparisonOutline(digest) {
        const { columns, rules, pages, findings } = digest;
        const ofRule = Map.groupBy(findings, (f) => f.rule);
        const numbers = (counts) => counts.map((n) => n ?? 'not scanned').join(' | ');
        return [
            `Comparison: ${oneLine(digest.title) || 'no name'}`,
            ...(digest.note ? [`The reader's note on it: ${oneLine(digest.note, 1000)}`] : []),
            `What the reports are: ${CONTEXTS[digest.context] || digest.context}`,
            '', 'Reports, in order:',
            ...columns.map((c, i) => `${i + 1}. ${oneLine(c.label)}, ${c.date || 'no date'}: ${count(c.scans, 'page')} scanned, ${count(c.failures, 'failure')} on ${count(c.elements, 'element')}, score ${c.score ?? 'none'}`),
            '', `What the app says of it: ${oneLine(digest.headline)}. ${oneLine(digest.lead, 600)}`, ...digest.narrative.map((s) => `- ${oneLine(s, 600)}`),
            ...(digest.cautions.length ? ['', 'Cautions:', ...digest.cautions.map((s) => `- ${oneLine(s, 400)}`)] : []),
            '', `Failures, by what became of them: ${changesIn(findings) || 'none'}`,
            '', 'Failures by page, one number per report:',
            ...pages.slice(0, MAX_PAGES).map((p) => `- ${p.page}: ${numbers(p.counts)}`), ...more(pages.length, MAX_PAGES, 'pages'),
            '', 'Rules, with the failures in each report and what became of the ones listed:',
            ...rules.slice(0, MAX_RULES).map((r) => `- ${r.id} (${r.severity}): ${oneLine(r.title)}. ${numbers(r.counts)}. ${changesIn(ofRule.get(r.id) || []) || 'none listed'}. ${r.standards.join(', ')}`),
            ...more(rules.length, MAX_RULES, 'rules'),
        ].join('\n');
    }

    /** The start the addresses share, to a "/" or "#", when it is long enough to be worth saying once. */
    function commonStart(urls) {
        if (urls.length < 2) return '';
        let start = urls[0];
        for (const url of urls) while (!url.startsWith(start)) start = start.slice(0, -1);
        start = start.slice(0, Math.max(start.lastIndexOf('/'), start.lastIndexOf('#')) + 1);
        return start.length >= 20 ? start : '';
    }

    /** By outcome and rule, its elements' severities, when they are not all one: ", its elements: 1 critical, 24 serious". */
    function severityMixes(findings) {
        const order = ['critical', 'serious', 'moderate', 'minor'];
        const rank = (s) => (order.includes(s) ? order.indexOf(s) : order.length);
        const byRule = new Map();
        for (const f of findings) {
            const key = `${f.outcome}\n${f.rule}`;
            if (!byRule.has(key)) byRule.set(key, new Map());
            const counts = byRule.get(key);
            counts.set(f.severity, (counts.get(f.severity) || 0) + 1);
        }
        const mixes = new Map();
        for (const [key, counts] of byRule) {
            if (counts.size < 2) continue;
            const parts = [...counts].sort((a, b) => rank(a[0]) - rank(b[0])).map(([severity, n]) => `${n} ${severity}`);
            mixes.set(key, `, its elements: ${parts.join(', ')}`);
        }
        return mixes;
    }

    function outlineOf(digest) {
        if (isComparison(digest)) return comparisonOutline(digest);
        const { totals, scans, rules } = digest;
        const mixes = severityMixes(digest.findings);
        const ruleLine = (r) => `- ${r.id} (${r.severity}${mixes.get(`${r.outcome}\n${r.id}`) || ''}): ${oneLine(r.title)}. ${r.count} in ${count(r.scans, 'scan')}${r.spread ? `, ${SPREAD[r.spread] || r.spread}` : ''}. ${r.standards.join(', ')}`;
        const rulesOf = (outcome, title) => {
            const rows = rules.filter((r) => r.outcome === outcome);
            return rows.length ? ['', `${title}:`, ...rows.slice(0, MAX_RULES).map(ruleLine), ...more(rows.length, MAX_RULES, 'rules')] : [];
        };
        // The scans with most to fix first, when not all fit.
        const listed = (scans.length > MAX_SCANS ? [...scans].sort((a, b) => b.failures - a.failures) : scans).slice(0, MAX_SCANS);
        const start = commonStart(listed.map((s) => String(s.url || '')));
        const scanLine = (s) => `- ${s.id}: ${oneLine(s.label) || 'no name'}, ${String(s.url || '').slice(start.length) || '(the address above)'}: ${s.skipped ? 'skipped' : `${count(s.failures, 'failure')}, ${s.cantTell} can't tell`}`;
        const profiles = [...new Set(scans.flatMap((s) => s.profiles || []))];
        return [
            `Report: ${oneLine(digest.title) || 'no name'}`,
            `Address: ${digest.url}`,
            `Date: ${digest.date}`,
            `Checked against: ${profiles.join(', ') || 'not recorded'}`,
            `In view: ${count(totals.scans, 'scan')}, ${count(totals.failures, 'failure')}, ${count(totals.cantTell, "can't-tell result")}`,
            ...(digest.pattern ? [`How the failures are spread: ${digest.pattern}`] : []),
            '', start ? `Scans, each address after ${start}:` : 'Scans:', ...listed.map(scanLine), ...more(scans.length, MAX_SCANS, 'scans'),
            ...rulesOf('fail', 'Failures, by rule'),
            ...rulesOf('cantTell', "Can't tell, by rule: a person has to decide"),
        ].join('\n');
    }

    const textsOf = (digest) => (at) => (Number.isInteger(at) ? digest.texts[at] || '' : '');

    const scanOf = (digest, f) => digest.scans.find((s) => s.id === f.scan);

    // Attributes whose long values say little of the element: drawing data, embedded files, inline styles.
    const SHORT_ATTRIBUTES = /^(d|points|transform|srcset|sizes|path|xlink:href)$/i;
    const KEPT_ATTRIBUTES = /^(alt|title|aria-[\w-]+|role|placeholder|value|lang|for|id|name|type|label|href)$/i;

    const INLINE = /^(span|font|b|i|em|strong|small|mark|u|s|sub|sup)$/i;
    const PLAIN_ATTRIBUTE = /^(class|style|data-[\w.-]+)$/i;

    /** Inline wrappers with nothing but class, style or data attributes, such as a code block's highlighting, taken out; their text stays. */
    function dropPlainWrappers(html) {
        const open = new Map();
        return html.replace(/<(\/?)([a-zA-Z][\w-]*)([^<>]*)>/g, (tag, closing, name, attributes) => {
            if (!INLINE.test(name) || /\/\s*$/.test(attributes)) return tag;
            const key = name.toLowerCase();
            if (!open.has(key)) open.set(key, []);
            const stack = open.get(key);
            if (closing) return stack.length && stack.pop() ? '' : tag;
            const names = [...attributes.matchAll(/([^\s=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/g)].map((m) => m[1]);
            const plain = names.every((n) => PLAIN_ATTRIBUTE.test(n));
            stack.push(plain);
            return plain ? '' : tag;
        });
    }

    /** An element's HTML with plain inline wrappers taken out, and long drawing data, embedded files and styles cut short. */
    function compactHtml(html) {
        return dropPlainWrappers(String(html || '').replace(/\s+/g, ' ')).replace(/([\w:.-]+)=("([^"]*)"|'([^']*)')/g, (whole, name, _quoted, double, single) => {
            const value = double ?? single;
            const quote = double === undefined ? "'" : '"';
            const embedded = /^data:/i.test(value);
            if (KEPT_ATTRIBUTES.test(name) && !embedded) return whole;
            const limit = SHORT_ATTRIBUTES.test(name) || embedded ? 40 : 120;
            return value.length > limit ? `${name}=${quote}${value.slice(0, limit)}…${quote}` : whole;
        });
    }

    /** One finding on a line; `keyOf` gives the key of a text said once above the lines. */
    function findingLine(digest, f, keyOf = () => null) {
        const scan = isComparison(digest) ? null : scanOf(digest, f);
        const where = isComparison(digest) ? f.page : keyOf('scan', f.scan) ? f.scan : scan ? `${f.scan} (${oneLine(scan.label || scan.url, 60)})` : f.scan;
        const became = isComparison(digest) ? f.change : `${f.outcome}${f.lean ? `, leans to ${f.lean}` : ''}`;
        const what = keyOf('what', f.what) || oneLine(textsOf(digest)(f.what));
        return `- ${f.id} | ${became} | ${f.severity} | ${f.rule} | ${where} | ${oneLine(f.target, 160) || 'the page'} | ${what}`;
    }

    /** Findings a line each, what is wrong and the scan said once above the lines when more than one line has them. */
    function findingLines(digest, findings) {
        const textOf = textsOf(digest);
        const repeated = (values) => {
            const seen = new Map();
            for (const v of values) if (v !== undefined && v !== null) seen.set(v, (seen.get(v) || 0) + 1);
            return [...seen].filter(([, n]) => n > 1).map(([v]) => v);
        };
        const whats = new Map(repeated(findings.map((f) => f.what)).filter((at) => textOf(at)).map((at, i) => [at, `[W${i + 1}]`]));
        const scans = new Set(isComparison(digest) ? [] : repeated(findings.map((f) => f.scan)));
        const keyOf = (kind, value) => (kind === 'what' ? whats.get(value) : scans.has(value) ? value : null) || null;
        const legend = [
            ...(whats.size ? ['What is wrong, given once for the lines that end with its key:', ...[...whats].map(([at, key]) => `${key} ${oneLine(textOf(at), 400)}`)] : []),
            ...(scans.size ? ['Scans of the lines:', ...[...scans].map((id) => { const s = digest.scans.find((x) => x.id === id); return `${id}: ${oneLine(s?.label || s?.url, 120)}`; })] : []),
        ];
        return [...legend, ...(legend.length ? [''] : []), ...findings.map((f) => findingLine(digest, f, keyOf))].join('\n');
    }

    /** A finding whole. With `said`, a text already given for an earlier finding is named, not repeated. */
    function findingText(digest, f, said = null) {
        const textOf = textsOf(digest);
        const once = (key, label, text) => {
            if (!said || !text) return `${label}: ${text}`;
            if (said.has(key)) return `${label}: as for ${said.get(key)}`;
            said.set(key, f.id);
            return `${label}: ${text}`;
        };
        const scan = isComparison(digest) ? null : scanOf(digest, f);
        const number = /\b\d+\.\d+\.\d+\b/.exec(f.rule)?.[0];
        const check = f.check === undefined ? null : JSON.parse(textOf(f.check));
        const checkSaid = said && said.has(`check:${f.check}`);
        if (said && check && !checkSaid) said.set(`check:${f.check}`, f.id);
        return [
            `${f.id}: ${f.outcome}, ${f.severity}, ${f.rule}`,
            once(`standards:${f.rule}`, 'Standards', (digest.rules.find((r) => r.id === f.rule)?.standards || []).join(', ')),
            ...(isComparison(digest)
                ? [`Page: ${f.page}`, `What became of it: ${f.change}`, ...f.states.map((state, i) => `  Report ${i + 1}: ${STATES[state]}`), 'As the last report where it fails has it:']
                : [`Scan: ${f.scan}, ${scan?.label || ''}, ${f.page || scan?.url || ''}`]),
            `Element: ${f.target || 'the page'}`,
            `HTML: ${compactHtml(textOf(f.html))}`,
            ...(f.picture ? ['There is a picture of it.'] : []),
            once(`what:${f.what}`, 'What is wrong', textOf(f.what)),
            once(`hint:${f.hint}`, 'How to fix it', textOf(f.hint)),
            once(`why:${f.why}`, 'Why this severity', textOf(f.why)),
            ...(f.lean ? [`The evidence leans to: ${f.lean}`] : []),
            ...(isKnown(f.rule, number) ? [once(`impact:${f.rule}`, 'Who it affects, in general', plainFor(f.rule, number).impact)] : []),
            ...criteriaOf(digest, f).map((sc) => [sc, understandingUrl(sc)]).filter(([, url]) => url)
                .map(([sc, url]) => once(`understanding:${sc}`, `Understanding ${sc}, for the reader`, url)),
            ...(check ? (checkSaid ? [`How to check it by hand: as for ${said.get(`check:${f.check}`)}`]
                : ['How to check it by hand:', ...(check.steps || []).map((s, i) => `  ${i + 1}. ${s}`), `  Passes when: ${check.passWhen || ''}`, `  Fails when: ${check.failWhen || ''}`]) : []),
        ].join('\n');
    }

    /** The WCAG criteria a finding's rule maps to, or the one its id names. */
    function criteriaOf(digest, f) {
        const standards = digest.rules.find((r) => r.id === f.rule)?.standards || [];
        const mapped = standards.filter((s) => /^WCAG\b/.test(s)).map((s) => /\b(\d\.\d{1,2}\.\d{1,2})\b/.exec(s)?.[1]).filter(Boolean);
        const named = /\bwcag-?(\d\.\d{1,2}\.\d{1,2})\b/i.exec(f.rule)?.[1];
        return [...new Set(mapped.length ? mapped : named ? [named] : [])];
    }

    /** Findings whole, a text said for an earlier one named rather than repeated. */
    const findingTexts = (digest, findings) => {
        const said = new Map();
        return findings.map((f) => findingText(digest, f, said)).join('\n\n');
    };

    /**
     * What goes with every message: the outline, and the findings too where they
     * are few. Each look-up is another request that sends everything again.
     */
    function reportText(digest) {
        const parts = [outlineOf(digest)];
        const toAct = isComparison(digest) ? (f) => f.states.at(-1) === 'fail' || digest.context === 'variants' : (f) => f.outcome === 'fail';
        const [first, rest] = isComparison(digest)
            ? ['Every element still to fix, whole, as read_finding gives it', 'The elements that no longer fail, as list_findings gives them']
            : ['Every failure, whole, as read_finding gives it', "Every can't-tell result, as list_findings gives it"];
        const whole = findingTexts(digest, digest.findings.filter(toAct));
        if (whole && whole.length <= MAX_WHOLE_CHARS) parts.push(`${first}:\n\n${whole}`);
        const others = digest.findings.filter((f) => !toAct(f));
        const lines = others.length ? findingLines(digest, others) : '';
        if (lines && lines.length <= MAX_LINES_CHARS) parts.push(`${rest}:\n${lines}`);
        return parts.join('\n\n');
    }

    return { CHANGES, checkDigest, compactHtml, count, findingLine, findingLines, findingText, findingTexts, isComparison, outlineOf, reportText, textsOf };
}));
