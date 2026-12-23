'use strict';

// The chat on the workflow in the editor (docs/design/workflow-chat-design.md):
// what is sent of it, and the card a proposal is shown in, which makes the
// changes, or not, as the reader says. The edits are in shared/workflow-edits.js.

import {createEl as el} from './a11y-ui.utils.js';

const edit = () => globalThis.A11Y_WORKFLOW_EDITS;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The workflow without what the editor adds to each step: whether its card is folded, and the defaults. */
function withoutDefaults(workflow, defaultsOf) {
    const out = structuredClone(workflow);
    edit().eachStepOf(out, (step) => {
        const defaults = defaultsOf(step.type);
        for (const key of Object.keys(step)) if (key === 'collapsed' || (key in defaults && step[key] === defaults[key])) delete step[key];
    });
    return out;
}

/**
 * `editor`: { read() -> { actions, customSteps, batch, batchText } with their passwords,
 * write(workflow), about() -> { name, url, vars, lastRun, settings }, goTo(address) ->
 * whether it went, goToBatch(), labelOf(type), defaultsOf(type) -> { field: value } }.
 */
export function createWorkflowView(editor) {
    const about = editor.about();
    const asShown = () => withoutDefaults(edit().hideSecrets(editor.read()), editor.defaultsOf);
    return {
        kind: 'workflow', key: 'workflow', name: about.name || 'the workflow in the editor', failedRun: about.lastRun?.ok === false,
        digest() {
            const now = editor.about();
            const secrets = edit().secretsOf({...editor.read(), url: now.url});
            return {version: 1, kind: 'workflow', ...globalThis.A11Y_URL_SECRETS.scrubAll(now, secrets), ...asShown()};
        },
        startUrl: () => editor.about().url,
        labelOf: editor.labelOf,
        read: editor.read,
        asShown,
        write: editor.write,
        goTo: editor.goTo,
        goToBatch: editor.goToBatch,
        /** Goes to the step that was at `address` in the digest, wherever it is now. */
        showStep(address, digest) {
            const now = edit().sameStep(digest, address, asShown());
            return !!now && editor.goTo(now, {focus: true});
        },
    };
}

/** How a run or dry run went: { kind, ok, problems }. `final` is the server's last word on it, `said` what the page says when there is none. */
export function runOutcome(kind, final, said = '') {
    const problems = [];
    const dry = final?.dryRun;
    if (dry) {
        if (dry.startError) problems.push(dry.startError);
        for (const {number, title, status, error, failedAt, notes} of dry.steps || []) {
            if (status === 'failed') problems.push(`Step ${number}, ${title}, failed${failedAt ? ` at step ${failedAt}` : ''}: ${error || 'no reason given'}`);
            for (const note of notes || []) problems.push(`Step ${number}, ${title}: ${note}`);
        }
        if (dry.loops && !dry.fits) problems.push(dry.loops);
    } else if (final?.payload) {
        const {payload} = final;
        const {failedActions = [], optionalFailures = []} = globalThis.A11Y_RUN_HEALTH.assessRun(payload);
        for (const {label, error} of failedActions) problems.push(`Step ${label} failed: ${error || 'no reason given'}`);
        for (const {label, error} of optionalFailures) problems.push(`Step ${label}, which is optional, failed: ${error || 'no reason given'}`);
        for (const {error, count} of payload.iterationFailureSummary?.topErrors || []) problems.push(`In ${count || 'some'} turns of a loop: ${error}`);
        const message = payload.errorDetails?.message;
        if (message && !problems.some((p) => p.includes(message))) problems.push(message);
    }
    const ended = dry ? dry.outcome === 'finished' && dry.fits : final?.status === 'done';
    if (!ended && !problems.length) problems.push(said || 'It did not finish');
    const timing = dry ? null : runTiming(final?.payload);
    return {kind, ok: ended && !problems.length, problems, ...(timing ? {timing} : {})};
}

/** How long a run's steps took, and its scans, so the agent can see what is slow. */
export function runTiming(payload) {
    const steps = (payload?.actionResults || []).filter((r) => Number.isFinite(r?.durationMs));
    const tookMs = steps.reduce((total, r) => total + r.durationMs, 0);
    if (!tookMs) return null;
    const scans = Array.isArray(payload.scans) ? payload.scans : [];
    const scansRun = scans.reduce((n, s) => n + (s?.mergedScan && Array.isArray(s.contexts) ? s.contexts.length : 1), 0);
    const longest = [...steps].sort((a, b) => b.durationMs - a.durationMs).slice(0, 3)
        .map((r) => ({step: String(r.actionPath || r.index + 1), type: r.type, ms: r.durationMs}));
    return {tookMs, scans: scans.length, scansRun, longest};
}

/** What happened to a turn's proposal, for the agent's next message. */
export function proposalNote({proposal}) {
    if (!proposal) return '';
    const {state, why, edits} = proposal;
    const words = {applied: 'The reader made the changes you proposed', discarded: 'The reader discarded your proposal', undone: 'The reader made the changes you proposed and then undid them', open: 'The reader has not decided on your proposal yet, so it is not in the workflow'}[state];
    return `<app>${words}: ${why}${state === 'open' ? `\n${JSON.stringify(edits)}` : ''}</app>\n`;
}

function passwordsToType(n, inRows = 0) {
    const steps = n === 1 ? 'its step' : 'their steps';
    const where = !inRows ? steps : inRows === n ? 'the Batch section' : `${steps} and in the Batch section`;
    return `${n === 1 ? 'A password has' : `${n} passwords have`} to be typed in ${where} before a run.`;
}

/**
 * The card under an answer. `proposal` is { why, edits, gaps, problems }, and
 * keeps in itself what was typed and decided, as the card is drawn again.
 * `digest` is the workflow it was written for, `say` announces, `onAskAgain`
 * asks for it on the workflow as it is now.
 */
export function proposalCard({proposal, digest, view, say, onAskAgain, onGone}) {
    proposal.state ??= 'open';
    proposal.answers ??= {};
    const card = el('section', {className: 'chat-proposal', 'aria-label': 'Proposed changes'});
    const button = (text, run, className = 'secondary-button', label = '') => {
        const node = el('button', {type: 'button', className, textContent: text, ...(label ? {'aria-label': label} : {})});
        node.addEventListener('click', run);
        return node;
    };
    const asked = {actions: digest.actions, customSteps: digest.customSteps, ...(digest.batch ? {batch: digest.batch} : {})};

    function apply() {
        const left = proposal.gaps.filter((gap) => !proposal.answers[gap]?.trim());
        if (left.length && !proposal.warned) {
            proposal.warned = true;
            draw();
            say(`${left.length === 1 ? 'A value is' : `${left.length} values are`} missing`);
            card.querySelector('input[aria-invalid="true"]').focus();
            return;
        }
        const before = view.read();
        if (!same(view.asShown(), asked)) {
            proposal.stale = true;
            draw();
            card.querySelector('button').focus();
            say('Not applied: the workflow has changed since this was proposed');
            return;
        }
        const edits = edit().fillGaps(proposal.edits, proposal.answers);
        const {next, left: toType, leftInRows: toTypeInRows} = edit().applyProposal({...before, url: view.startUrl()}, edits);
        view.write(next);
        // The editor writes fields its own way, so what it holds now is what an undo compares with.
        Object.assign(proposal, {state: 'applied', toType, toTypeInRows, batchChanged: !same(before.batch, next.batch), before, after: view.asShown(), first: edit().firstNewStep(before, next)});
        draw();
        card.querySelector('button').focus();
        say(`The changes are in the workflow${toType ? `. ${passwordsToType(toType, toTypeInRows)}` : ''}`);
        if (proposal.first) view.goTo(proposal.first, {focus: false});
    }

    function undo() {
        if (!same(view.asShown(), proposal.after)) {
            proposal.changedSince = true;
            draw();
            card.querySelector('button').focus();
            say('Not undone: the workflow has changed since');
            return;
        }
        view.write(proposal.before);
        proposal.state = 'undone';
        draw();
        say('The workflow is as it was');
        card.querySelector('button').focus();
    }

    function gapField(gap, i) {
        const id = `chat-gap-${proposal.id}-${i}`;
        const missing = proposal.warned && !proposal.answers[gap]?.trim();
        const input = el('input', {type: 'text', id, autocomplete: 'off', spellcheck: false, ...(missing ? {'aria-invalid': 'true', 'aria-describedby': `${id}-error`} : {})});
        input.value = proposal.answers[gap] || '';
        input.addEventListener('input', () => { proposal.answers[gap] = input.value; });
        return el('div', {className: 'chat-gap'}, [
            el('label', {for: id, textContent: gap}), input,
            ...(missing ? [el('p', {id: `${id}-error`, className: 'chat-note chat-note--problem', textContent: 'Give it, or apply without it and fill it in later in its place.'})] : []),
        ]);
    }

    function draw() {
        card.replaceChildren();
        const {state, gaps, problems, stale} = proposal;
        const heading = {open: 'Proposed changes', applied: 'Changes made', discarded: 'Proposal discarded', undone: 'Changes undone'}[state];
        card.append(el('h4', {textContent: heading}), el('p', {textContent: proposal.why}));
        const list = el('ul', {className: 'chat-changes'}, edit().describeEdits(asked, proposal.edits, view.labelOf).map(({text, steps}) => el('li', {}, [
            steps.length ? el('details', {open: steps.length <= 12}, [
                el('summary', {textContent: text}),
                el('ul', {}, steps.map((step) => { const li = el('li', {textContent: step.text}); li.style.setProperty('--depth', step.depth); return li; })),
            ]) : text,
        ])));
        if (state === 'open' || state === 'applied') card.append(list);
        if (state === 'open') {
            if (problems.length) card.append(el('p', {className: 'chat-note chat-note--problem', textContent: 'The checks found, if these are applied:'}), el('ul', {className: 'chat-problems'}, problems.map((p) => el('li', {textContent: p}))));
            const {sites, left} = edit().applyProposal({...asked, url: digest.url}, proposal.edits);
            if (sites.length && left) card.append(el('p', {className: 'chat-note chat-note--problem', textContent: `It brings an address that is not in the workflow now: ${sites.join(', ')}. Check it. The workflow's passwords will have to be typed again.`}));
            if (gaps.length && !stale) card.append(el('div', {className: 'chat-gaps', role: 'group', 'aria-label': 'Values to give'}, [el('p', {textContent: 'To fill in:'}), ...gaps.map(gapField)]));
            const actions = stale
                ? [button('Ask for it again', onAskAgain)]
                : [button(proposal.warned && gaps.some((gap) => !proposal.answers[gap]?.trim()) ? 'Apply without them' : 'Apply to the workflow', apply, '')];
            if (stale) card.append(el('p', {className: 'chat-note chat-note--problem', textContent: 'The workflow has changed since this was proposed, so it no longer fits.'}));
            card.append(el('div', {className: 'chat-proposal__row'}, [...actions, button('Discard', () => { proposal.state = 'discarded'; draw(); say('Discarded'); onGone(); })]));
        }
        if (state === 'applied') {
            if (proposal.toType) card.append(el('p', {className: 'chat-note', textContent: passwordsToType(proposal.toType, proposal.toTypeInRows)}));
            if (proposal.changedSince) card.append(el('p', {className: 'chat-note', textContent: 'The workflow has changed since, so this cannot undo it. The steps have their own undo.'}));
            card.append(el('div', {className: 'chat-proposal__row'}, [
                button('Undo', undo, 'secondary-button', `Undo: ${proposal.why}`),
                ...(proposal.first ? [button('Go to the first new step', () => {
                    const now = edit().sameStep(proposal.after, proposal.first, view.asShown());
                    if (!now || !view.goTo(now, {focus: true})) say('That step is not in the workflow now');
                })] : []),
                ...(proposal.batchChanged ? [button('Go to the batch', () => view.goToBatch())] : []),
            ]));
        }
        if (state === 'undone' || state === 'discarded') {
            card.append(el('div', {className: 'chat-proposal__row'}, [button('Bring it back', () => { proposal.state = 'open'; draw(); say('Proposed changes'); card.querySelector('.chat-proposal__row button').focus(); })]));
        }
    }
    draw();
    return card;
}
