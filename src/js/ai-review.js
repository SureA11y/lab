// The review of the AI's answers (docs/design/ai-cant-tell-design.md, "In the
// app", step 3): a dialog that goes through every can't-tell question the AI
// had a go at, one card each, with what to check read from the page, the
// proof (a picture of the element) and a way to the page, and the person's
// own answer first; the AI's analysis follows. The person's answers are kept
// in the report (payload.aiReview), as everywhere.

import {
    agreementOf, aiAnalysisHtml, aiBadgeHtml, answerFieldsetHtml, applyAiReview, buildLessons, collectAiCases, collectRaised, coverageHtml, RAISED_TITLES, raisedFactRows, keyFactRows, outboxOf, proofHtml, resolveSummary, resolvedOf,
} from './ai-answer-view.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
const helpers = { escapeHtml: esc, escapeAttr: esc };

const idOf = (key) => 'air-' + key.replace(/[^a-z0-9]/gi, '-');

function leanHtml(lean) {
    if (!lean) return '<p class="air-lean air-hint">The tool gave no lean.</p>';
    return '<p class="air-lean"><span class="air-pill air-pill--' + (lean.toward === 'fail' ? 'fail' : 'pass') + '">The tool leans toward ' + esc(lean.toward) + '</span> ' +
        esc(lean.why || '') + (lean.caution ? '<br><span class="air-hint">Caution: ' + esc(lean.caution) + '</span>' : '') + '</p>';
}

function cardHtml(c, review, revealed) {
    const r = review || {};
    const facts = keyFactRows(c.check, c.ai && c.ai.evidence, helpers);
    const factsHtml = facts.length
        ? '<dl class="air-facts">' + facts.map((x) => '<div><dt>' + esc(x.label) + '</dt><dd>' + x.html + '</dd></div>').join('') + '</dl>'
        : '<p class="air-hint">The element could not be read from the page when the AI looked. Use the page and the HTML below.</p>';
    const pages = c.urls.slice(0, 3).map((u) => '<li><a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(u) + '</a></li>').join('');
    const steps = c.howToCheck && c.howToCheck.steps.length
        ? '<details><summary>How to check (the tool’s steps)</summary><ol>' + c.howToCheck.steps.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ol>' +
            (c.howToCheck.passWhen ? '<p><strong>Pass when:</strong> ' + esc(c.howToCheck.passWhen) + '</p>' : '') +
            (c.howToCheck.failWhen ? '<p><strong>Fail when:</strong> ' + esc(c.howToCheck.failWhen) + '</p>' : '') + '</details>'
        : '';
    const ai = c.ai;
    const gate = revealed || r.revealed
        ? '<div class="air-ai" tabindex="-1"><h4>AI analysis and conclusion ' + aiBadgeHtml(ai, helpers) + '</h4>' + aiAnalysisHtml(ai, helpers) + '</div>'
        : '<div class="air-ai"><h4>AI analysis and conclusion</h4><p class="air-hint">Hidden until you have answered, so it does not steer you.</p>' +
            '<button type="button" class="secondary-button" data-air-reveal="' + esc(c.key) + '"' + (r.verdict ? '' : ' disabled') + '>Show the AI’s answer</button>' +
            (r.verdict ? '' : ' <span class="air-hint">Choose your answer first.</span>') + '</div>';
    const where = '<section class="air-box"><h4>Proof and where to look</h4>' +
        (proofHtml(ai && ai.evidence, helpers) || '<p class="air-hint">No picture: the element was not shown when the AI looked (hidden, in a menu or collapsed). Use the page and the selector.</p>') +
        (pages ? '<p class="air-hint">Open the page' + (c.urls.length > 1 ? ' (first of ' + c.urls.length + ')' : '') + ':</p><ul class="air-links">' + pages + '</ul>' : '') +
        (c.selector && c.html ? '<p>Selector: <code>' + esc(c.selector) + '</code> <button type="button" class="copy-selector-btn" data-selector="' + esc(c.selector) + '">Copy selector</button></p>' : '') +
        (c.html ? '<details><summary>Element HTML</summary><pre class="air-pre">' + esc(c.html) + '</pre></details>' : '') + steps + '</section>';
    return '<article class="air-card" id="' + idOf(c.key) + '" data-ai-key="' + esc(c.key) + '">' +
        '<header><h3>' + esc(c.check) + '</h3><p class="air-meta"><span class="air-pill air-pill--cant">can’t tell</span>' +
        '<span>' + esc(c.title) + (c.criterion.length ? ' · WCAG ' + esc(c.criterion.join(', ')) : '') + ' · found on ' + c.urls.length + ' page' + (c.urls.length === 1 ? '' : 's') + '</span></p></header>' +
        '<p class="air-issue"><strong>The issue:</strong> ' + esc(c.issue) + '</p>' + leanHtml(c.lean) +
        '<section class="air-box air-box--facts"><h4>What to check (read from the page)</h4>' + factsHtml + '</section>' +
        '<div class="air-grid">' + where + '<div class="air-side">' + answerFieldsetHtml(c.key, ai, r, helpers) + gate + '</div></div></article>';
}

// Phase 2: a place the AI raised, with the words it quoted, why, the
// element's picture, and the person's decision: Confirm (a fail found by a
// person, raised by the AI) or Dismiss.
function raisedCardHtml(item, review) {
    const r = review || {};
    const decided = r.verdict === 'fail' ? 'confirmed' : (r.verdict === 'pass' ? 'dismissed' : '');
    const name = 'air-raised-' + item.key.replace(/[^a-z0-9]/gi, '-');
    return '<article class="air-card air-card--raised" id="' + idOf(item.key) + '" data-ai-key="' + esc(item.key) + '">' +
        '<header><h3>WCAG ' + esc(item.sc) + (RAISED_TITLES[item.sc] ? ' ' + esc(RAISED_TITLES[item.sc]) : '') + '</h3><p class="air-meta"><span class="air-pill air-pill--fail">raised by the AI, ' + (decided || 'not confirmed') + '</span>' +
        '<span>' + esc(item.url) + '</span></p></header>' +
        '<p class="air-issue"><strong>The AI quotes:</strong> “' + esc(item.quote) + '”</p>' +
        '<p><strong>Why:</strong> ' + esc(item.why) + (item.confidence != null ? ' <span class="air-hint">(confidence ' + esc(item.confidence) + (item.model ? ', ' + esc(item.model) : '') + ')</span>' : '') + '</p>' +
        '<div class="air-grid"><section class="air-box"><h4>Proof and where to look</h4>' + (proofHtml(item.evidence, helpers) || '') +
        (item.url ? '<ul class="air-links"><li><a href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer">' + esc(item.url) + '</a></li></ul>' : '') +
        (item.selector ? '<p>Selector: <code>' + esc(item.selector) + '</code> <button type="button" class="copy-selector-btn" data-selector="' + esc(item.selector) + '">Copy selector</button></p>' : '') +
        (raisedFactRows(item.facts).length ? '<details><summary>What the lab found</summary><dl class="air-facts">' + raisedFactRows(item.facts).map(([k, v]) => '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>').join('') + '</dl></details>' : '') +
        '<details><summary>Element HTML</summary><pre class="air-pre">' + esc(item.html) + '</pre></details></section>' +
        '<div class="air-side"><fieldset class="ai-review"><legend>Your decision</legend>' +
        '<label><input type="radio" class="air-raised-radio" name="' + esc(name) + '" value="fail" data-ai-key="' + esc(item.key) + '"' + (r.verdict === 'fail' ? ' checked' : '') + '> Confirm: it fails WCAG ' + esc(item.sc) + '</label>' +
        '<label><input type="radio" class="air-raised-radio" name="' + esc(name) + '" value="pass" data-ai-key="' + esc(item.key) + '"' + (r.verdict === 'pass' ? ' checked' : '') + '> Dismiss: not a problem</label>' +
        '<label>Why (shown in the conformance remarks when confirmed) <textarea class="ai-review-note" data-ai-key="' + esc(item.key) + '" rows="2">' + esc(r.note || '') + '</textarea></label>' +
        '</fieldset></div></div></article>';
}

/**
 * Opens the review for `payload` (the report on screen). Every answer is
 * written to payload.aiReview at once; `onChange` is told.
 */
export function openAiReview({ payload, onChange = () => {} } = {}) {
    if (!payload) return null;
    const cases = collectAiCases(payload);
    const raised = collectRaised(payload);
    if (!cases.length && !raised.length) return null;
    const reviews = () => (payload.aiReview && typeof payload.aiReview === 'object' ? payload.aiReview : {});
    const checks = [...new Set(cases.map((c) => c.check))];

    let dialog = document.getElementById('ai-review-dialog');
    if (dialog) dialog.remove();
    dialog = document.createElement('dialog');
    dialog.id = 'ai-review-dialog';
    dialog.className = 'acr-review air-review';
    dialog.setAttribute('aria-labelledby', 'ai-review-title');
    dialog.innerHTML = '<div class="acr-review-shell">' +
        '<div class="air-top">' +
        '<div class="air-head"><h2 id="ai-review-title">Review the AI’s answers</h2>' +
        '<button type="button" class="secondary-button acr-close" data-air-close>Close</button></div>' +
        '<p class="acr-intro">For each question the scan could not decide: look at what the page says, give your answer, then see what the AI made of it. Your answers are kept in this report.</p>' +
        '<div class="air-controls">' +
        '<label>Check <select data-air-filter="check"><option value="all">all checks</option>' + checks.map((c) => '<option>' + esc(c) + '</option>').join('') + '</select></label>' +
        '<label>Show <select data-air-filter="state"><option value="all">all questions</option><option value="todo">not yet answered</option><option value="done">answered</option><option value="diff">where I differ from the AI</option></select></label>' +
        '<label><input type="checkbox" data-air-first> Show the AI’s answer before I decide</label>' +
        '<button type="button" class="secondary-button" data-air-export>Export my answers (CSV)</button>' +
        '<button type="button" class="secondary-button" data-air-lessons title="Your answers with a reason, as lessons for the AI (ai-lessons.json)">Export lessons for the AI</button>' +
        (outboxOf(payload).length ? '<button type="button" class="secondary-button" data-air-sent title="Every question as it was sent to the AI, or as a preview would send it (ai-sent.json)">What was sent to the AI</button>' : '') +
        '</div>' +
        '<p class="air-stats" role="status" aria-live="polite" data-air-status></p>' + coverageHtml(payload, helpers) + '</div>' +
        '<div class="air-cards" data-air-cards></div>' +
        (raised.length ? '<section class="air-raised" aria-labelledby="air-raised-title"><h2 id="air-raised-title">Raised by the AI, not confirmed (' + raised.length + ')</h2>' +
            '<p class="acr-intro">Problems the AI found where no rule looks (success criteria no rule can settle). They count towards nothing until you confirm one: then it is a fail of its criterion, found by you, raised by the AI. Dismiss what is not a problem.</p>' +
            '<div data-air-raised></div></section>' : '') + '</div>';
    document.body.appendChild(dialog);

    const cardsEl = dialog.querySelector('[data-air-cards]');
    const statusEl = dialog.querySelector('[data-air-status]');
    const filter = (name) => dialog.querySelector('[data-air-filter="' + name + '"]').value;
    const aiFirst = () => dialog.querySelector('[data-air-first]').checked;
    const byKey = new Map(cases.map((c) => [c.key, c]));

    const shown = (c) => {
        if (filter('check') !== 'all' && c.check !== filter('check')) return false;
        const r = reviews()[c.key] || {};
        const state = filter('state');
        if (state === 'todo') return !r.verdict;
        if (state === 'done') return !!r.verdict;
        if (state === 'diff') return agreementOf(r, c.ai) === 'different';
        return true;
    };
    const summary = () => {
        const rs = resolveSummary(payload);
        const resolvedLine = ' <br><strong>In the report:</strong> ' + rs.reviewerFail + ' failed and ' + rs.reviewerPass + ' passed by you, ' + rs.aiOnly + ' only by the AI, ' + rs.open + ' open.' +
            (rs.withoutReason ? ' <strong class="air-warn">' + rs.withoutReason + ' without a reason yet.</strong>' : '');
        let done = 0, same = 0, different = 0, unsure = 0, aiPassYouFail = 0, aiFailYouPass = 0;
        for (const c of cases) {
            const r = reviews()[c.key];
            if (!r || !r.verdict) continue;
            done++;
            const a = agreementOf(r, c.ai);
            if (a === 'same') same++;
            else if (a === 'different') { different++; if (c.ai.verdict === 'pass') aiPassYouFail++; else aiFailYouPass++; }
            else if (a === 'unsure') unsure++;
        }
        const raisedDone = raised.filter((item) => (reviews()[item.key] || {}).verdict).length;
        const raisedLine = raised.length ? ' <br><strong>Raised by the AI:</strong> ' + raised.length + ', ' + raised.filter((item) => (reviews()[item.key] || {}).verdict === 'fail').length + ' confirmed, ' +
            raised.filter((item) => (reviews()[item.key] || {}).verdict === 'pass').length + ' dismissed, ' + (raised.length - raisedDone) + ' to decide.' : '';
        statusEl.innerHTML = '<strong>' + done + ' of ' + cases.length + ' answered.</strong> The same as the AI: ' + same + '. Different: ' + different +
            ' (the AI said pass where you said fail: ' + aiPassYouFail + '; fail where you said pass: ' + aiFailYouPass + '). One of you unsure: ' + unsure + '.' + resolvedLine + raisedLine;
    };
    const raisedEl = dialog.querySelector('[data-air-raised]');
    const drawRaised = () => { if (raisedEl) raisedEl.innerHTML = raised.map((item) => raisedCardHtml(item, reviews()[item.key])).join(''); };
    const draw = () => {
        const list = cases.filter(shown);
        cardsEl.innerHTML = list.length ? list.map((c) => cardHtml(c, reviews()[c.key], aiFirst())).join('') : (cases.length ? '<p>No questions match.</p>' : '');
        drawRaised();
        summary();
    };
    const redrawCard = (key, focusSelector) => {
        const c = byKey.get(key);
        const el = [...cardsEl.querySelectorAll('.air-card')].find((x) => x.dataset.aiKey === key);
        if (c && el) {
            const tmp = document.createElement('div');
            tmp.innerHTML = cardHtml(c, reviews()[key], aiFirst());
            el.replaceWith(tmp.firstElementChild);
            const next = [...cardsEl.querySelectorAll('.air-card')].find((x) => x.dataset.aiKey === key);
            const focus = next && next.querySelector(focusSelector);
            if (focus) focus.focus();
        }
        summary();
    };

    dialog.addEventListener('change', (event) => {
        const t = event.target;
        if (t.matches('.air-raised-radio')) {
            applyAiReview(payload, t.dataset.aiKey, { verdict: t.value });
            onChange(payload.aiReview);
            drawRaised();
            const back = raisedEl && raisedEl.querySelector('.air-raised-radio[data-ai-key="' + CSS.escape(t.dataset.aiKey) + '"][value="' + t.value + '"]');
            if (back) back.focus();
            summary();
        } else if (t.matches('.ai-review-radio')) {
            applyAiReview(payload, t.dataset.aiKey, { verdict: t.value });
            onChange(payload.aiReview);
            if (filter('state') === 'all') redrawCard(t.dataset.aiKey, '.ai-review-radio:checked'); else draw();
        } else if (t.matches('.ai-review-note')) {
            applyAiReview(payload, t.dataset.aiKey, { note: t.value });
            onChange(payload.aiReview);
            summary();
        } else if (t.matches('[data-air-filter], [data-air-first]')) {
            draw();
        }
    });
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) { dialog.close(); return; }
        const t = event.target.closest('button');
        if (!t) return;
        if (t.matches('[data-air-close]')) { dialog.close(); return; }
        if (t.dataset.airReveal) {
            applyAiReview(payload, t.dataset.airReveal, { revealed: true });
            onChange(payload.aiReview);
            redrawCard(t.dataset.airReveal, '.air-ai');
            return;
        }
        if (t.matches('.copy-selector-btn')) {
            navigator.clipboard?.writeText(t.dataset.selector).catch(() => {});
            return;
        }
        if (t.matches('[data-air-lessons]')) {
            const lessons = buildLessons(payload);
            const n = Object.values(lessons.checks).reduce((a, c) => a + c.examples.length, 0);
            if (!n) { statusEl.textContent = 'No lessons yet: answer pass or fail and say why, then export.'; return; }
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([JSON.stringify(lessons, null, 2)], { type: 'application/json' }));
            a.download = 'ai-lessons.json';
            document.body.append(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            return;
        }
        if (t.matches('[data-air-sent]')) {
            const sent = outboxOf(payload);
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([JSON.stringify(sent, null, 2)], { type: 'application/json' }));
            a.download = 'ai-sent.json';
            document.body.append(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            const previewed = sent.filter((e) => e.mode === 'preview').length;
            statusEl.textContent = previewed
                ? previewed + ' question' + (previewed === 1 ? '' : 's') + ' a preview would send, in ai-sent.json.'
                : sent.length + ' question' + (sent.length === 1 ? '' : 's') + ' sent, in ai-sent.json.';
            return;
        }
        if (t.matches('[data-air-export]')) {
            const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
            const head = ['check', 'page', 'selector', 'toolLean', 'yourAnswer', 'yourNote', 'aiAnswer', 'aiConfidence', 'aiRationale', 'agreement', 'resolved', 'resolvedBy'];
            const rows = cases.map((c) => {
                const r = reviews()[c.key] || {};
                return [c.check, c.urls[0], c.selector, c.lean && c.lean.toward, r.verdict, r.note, c.ai.verdict, c.ai.confidence, c.ai.rationale, agreementOf(r, c.ai), (resolvedOf(r, c.ai) || {}).verdict, (resolvedOf(r, c.ai) || {}).source];
            });
            const blob = new Blob([[head, ...rows].map((row) => row.map(q).join(',')).join('\n')], { type: 'text/csv' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'ai-review-answers.csv';
            document.body.append(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }
    });
    dialog.addEventListener('close', () => dialog.remove());

    draw();
    dialog.showModal();
    return dialog;
}
