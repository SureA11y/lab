'use strict';

// The chat (docs/design/report-chat-design.md, workflow-chat-design.md): a
// panel at the right where the reader asks about the report or comparison in
// view, or builds the workflow in the editor. The page sends
// a digest of it (shared/report-digest.js, comparison-digest.js) and the whole
// conversation; the server keeps neither for long. Nothing of it is drawn when the server has it off.

import {createEl as el, pageScroller} from './a11y-ui.utils.js';
import {callJson} from './chat-calls.js';
import {renderMarkdown} from './chat-markdown.js';
import {openChatSettings} from './chat-settings.js';
import {openPlan, planIsOpen, pickPlanFile, refreshPlan} from './plan-view.js';
import {proposalCard, proposalNote} from './chat-workflow.js';
import {createSavedChoice, pick, scopeOf} from './chat-saved.js';

const FOR_ANYONE = 'Summarise this for someone who does not know accessibility';
const SUGGESTIONS = {
    report: ['What should I fix first?', 'Make a plan: what to fix now, next and later', 'Which failures are the same fix?', 'Help me with the results that need a person', FOR_ANYONE],
    comparison: ['What got better, and what got worse?', 'What is left to fix, and what goes first?', 'Is anything counted as fixed that may not be?', FOR_ANYONE],
    workflow: ['Help me build this workflow: ask me what you need to know', 'What does this workflow do?', 'What repeats here, and would a custom step help?', 'What is worth scanning that this leaves out?'],
    saved: ['What keeps failing in these results?', 'What changed between the last two results?', 'Which of these needs attention first?', FOR_ANYONE],
    variants: ['What fails in every variant?', 'Which differences between them matter most?', 'Which failures are the same fix?', FOR_ANYONE],
};
const WHAT_WENT_WRONG = 'What went wrong in the last run, and how do I fix it?';
const TITLES = {report: 'Ask about the report', comparison: 'Ask about the comparison', workflow: 'Build the workflow', saved: 'Ask about what is saved'};
const TABS = {workflow: 'Workflow', report: 'Results'};
const isVariants = (view) => view?.ordered === false;
const DRAW_EVERY_MS = 120;
// Larger says no more to the agent, and costs more.
const PICTURE_SIDE = 1000;
const DOCKED = '(min-width: 1280px)';

/** A picture of the report as a data URL of a size to send. */
async function pictureData(address) {
    const image = new Image();
    image.src = address;
    await image.decode();
    const scale = Math.min(1, PICTURE_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = el('canvas', {width: Math.max(1, Math.round(image.naturalWidth * scale)), height: Math.max(1, Math.round(image.naturalHeight * scale))});
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
}

async function sendPicture({request, id}, pictures) {
    const image = await pictureData(pictures.get(id)).catch(() => null);
    await callJson('/api/chat/picture', JSON.stringify({request, image})).catch(() => {});
}

/** Calls onEvent with each line of JSON of a response as it arrives. */
async function readEvents(res, onEvent) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let rest = '';
    for (;;) {
        const {done, value} = await reader.read();
        rest += done ? decoder.decode() : decoder.decode(value, {stream: true});
        const lines = rest.split('\n');
        rest = lines.pop();
        for (const line of lines) if (line.trim()) onEvent(JSON.parse(line));
        if (done) return;
    }
}

/**
 * getViews() gives what there is to talk about on screen, none, one, or the
 * workflow and its results: { kind: 'report' | 'comparison', key, name,
 * ordered?, digest(pictures), show(finding) }, digest filling the Map given
 * with each picture's address by finding id, and show taking one of the digest's
 * findings and saying whether it went to it, or a workflow
 * (chat-workflow.js), or { kind: 'saved' } in the Saved section. isOffered() says
 * whether the section has a chat at all. openSaved(ref, finding) goes to a saved
 * entry, or to a finding of a saved report, and gives what to say when it cannot.
 */
export async function setupChatPanel({header, getViews, isOffered = () => true, openSaved = async () => ''}) {
    let state;
    try {
        state = await callJson('/api/chat/state');
    } catch {
        return null;
    }
    if (!state.enabled) return null;

    // One conversation per report, while the page is open.
    const talks = new Map();
    let shownKey;
    let shownView = null;
    // As the reader left it: a section without a chat hides it meanwhile.
    let open = false;
    let sent = {text: null, id: null};
    // Of the two the Run section can have, the one chosen, and the results last seen there.
    let chosen = 'workflow';
    let lastResults = null;
    let proposals = 0;

    const toggle = el('button', {type: 'button', className: 'activity-plain chat-button', title: 'Chat', 'aria-label': 'Chat', 'aria-expanded': 'false', 'aria-controls': 'chat-panel'});
    toggle.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.2-4.6A8 8 0 1 1 21 12z"/><path d="M9 10h7M9 14h4"/></svg>';

    const closeBtn = el('button', {type: 'button', className: 'secondary-button', textContent: 'Close'});
    const newBtn = el('button', {type: 'button', className: 'secondary-button', textContent: 'New chat'});
    const settingsBtn = el('button', {type: 'button', className: 'secondary-button chat-settings-button', title: 'Chat settings', 'aria-label': 'Chat settings', 'aria-haspopup': 'dialog'});
    settingsBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
    const scope = el('span', {className: 'chat-scope'});
    const agentName = el('span', {className: 'chat-info__agent'});
    const switcher = el('div', {className: 'chat-switch', role: 'group', 'aria-label': 'What to talk about'}, Object.entries(TABS).map(([kind, text]) => {
        const button = el('button', {type: 'button', className: 'secondary-button', textContent: text, dataset: {kind}});
        button.addEventListener('click', () => { chosen = kind; refresh(); status.textContent = TITLES[kind]; });
        return button;
    }));
    const log = el('div', {className: 'chat-log', role: 'region', 'aria-label': 'Conversation', tabindex: '0'});
    const message = el('textarea', {id: 'chat-message', rows: '3'});
    const account = el('p', {className: 'chat-account', id: 'chat-account'});
    const carriedBtn = el('button', {type: 'button', className: 'link-button', textContent: 'What goes with every message'});
    const info = el('details', {className: 'chat-info'}, [el('summary', {}, [scope, agentName]), account, carriedBtn]);
    const stopBtn = el('button', {type: 'button', className: 'secondary-button', textContent: 'Stop'});
    const sendBtn = el('button', {type: 'submit', textContent: 'Send'});
    const status = el('div', {className: 'visually-hidden', role: 'status'});
    const label = el('label', {for: 'chat-message', textContent: 'Message'});
    const form = el('form', {className: 'chat-form'}, [label, message, el('div', {className: 'chat-form__row'}, [stopBtn, sendBtn])]);
    const saved = createSavedChoice({onChoose(choice) { if (talk) talk.saved = choice; nameScope(); drawLog(); sync(); }});
    const heading = el('h2', {id: 'chat-title', textContent: 'Ask about the report'});
    const panel = el('aside', {id: 'chat-panel', className: 'chat-panel', 'aria-labelledby': 'chat-title'}, [
        el('div', {className: 'chat-head'}, [heading, newBtn, settingsBtn, closeBtn]),
        switcher, info, log, saved.node, form, status,
    ]);
    panel.hidden = true;
    stopBtn.hidden = true;
    header.append(toggle);
    document.body.append(panel);

    /** The view to show: with a workflow and its results, the one chosen, or the results as they arrive. */
    function getView() {
        const views = getViews();
        const results = views.length > 1 ? views.find((v) => v.kind === 'report') : null;
        if (results && results.key !== lastResults) {
            const writing = !panel.hidden && (talk?.running || message.value.trim());
            if (!writing && !views.some((v) => v.failedRun)) chosen = 'report';
            lastResults = results.key;
        }
        return (results && views.find((v) => v.kind === chosen)) || views[0] || null;
    }

    const talkOf = (view) => {
        if (!view) return null;
        if (!talks.has(view.key)) talks.set(view.key, {turns: [], from: 0, draft: '', running: null, saved: null});
        return talks.get(view.key);
    };
    let talk = null;

    const usedText = ({skills = [], documents = []}) => [
        skills.length ? `Skills used: ${skills.join(', ')}` : '',
        documents.length ? `Documents used: ${documents.join(', ')}` : '',
    ].filter(Boolean).join('. ');

    const count = (n) => n.toLocaleString('en');
    const usageText = ({read, reused, written, steps, seconds}) =>
        `Read ${count(read)} tokens${reused ? ` (${count(reused)} reused)` : ''}, wrote ${count(written)} · ${steps} ${steps === 1 ? 'step' : 'steps'}, ${Math.round(seconds)} s`;

    /** A link to a saved entry, or to a finding of a saved report. */
    function savedLink(ref, finding, children) {
        const link = el('a', {className: 'chat-ref', href: `#saved:${ref}${finding ? `/${finding}` : ''}`, title: finding ? 'Open the saved report at this finding' : 'Go to this saved entry'});
        link.append(...children);
        link.addEventListener('click', async (e) => {
            e.preventDefault();
            if (!docked.matches) setOpen(false, {focus: false});
            status.textContent = '';
            const problem = await openSaved(ref, finding);
            if (problem) status.textContent = problem;
        });
        return link;
    }

    function linkFor({findings, digest}) {
        return (address, children) => {
            const [, ref, finding] = /^#saved:([\w.-]+(?::\d+)?)(?:\/([\w.-]+))?$/.exec(address) || [];
            if (ref) return savedLink(ref, finding, children);
            const step = digest?.kind === 'workflow' && /^#step:(.+)$/.exec(address)?.[1];
            const found = step ? decodeURI(step) : findings.get(address.replace(/^#/, ''));
            if (!found) return null;
            const link = el('a', {className: 'chat-ref', href: address, title: step ? 'Go to this step' : 'Go to this finding'});
            link.append(...children);
            link.addEventListener('click', async (e) => {
                e.preventDefault();
                // Over the page, the panel would cover what it leads to.
                if (!docked.matches) setOpen(false, {focus: false});
                status.textContent = '';
                if (step) {
                    if (!shownView?.showStep(found, digest)) status.textContent = 'That step has changed, or is not there now.';
                } else if (!await shownView?.show(found)) status.textContent = 'This finding is not shown in the page now.';
            });
            return link;
        };
    }

    /** Over the page the plan would be behind the panel, which closes. */
    function showPlan(plan) {
        const view = shownView;
        if (!docked.matches) setOpen(false, {focus: false});
        openPlan(plan, {digest: view.digest(), show: view.show});
    }

    function drawAnswer(turn) {
        const box = turn.node;
        box.replaceChildren(el('h3', {className: 'chat-answer__agent', textContent: turn.agent}));
        if (turn.text) box.append(renderMarkdown(turn.text, {linkFor: linkFor(turn), topLevel: 4}));
        if (turn.state === 'running') box.append(el('p', {className: 'chat-note chat-note--busy', textContent: `${turn.use || 'Thinking'}…`}));
        if (turn.state === 'failed') box.append(el('p', {className: 'chat-note chat-note--problem', textContent: turn.problem}));
        if (turn.state === 'stopped') box.append(el('p', {className: 'chat-note', textContent: 'Stopped.'}));
        if (turn.proposal) {
            turn.card ??= proposalCard({
                proposal: turn.proposal, digest: turn.digest, view: turn.view,
                say: (words) => { status.textContent = words; },
                onAskAgain: () => ask('The workflow has changed since your proposal. Propose it again for the workflow as it is now.'),
                onGone: () => message.focus(),
            });
            box.append(turn.card);
        }
        if (turn.plan) {
            const open = el('button', {type: 'button', textContent: 'Open the plan'});
            open.addEventListener('click', () => showPlan(turn.plan));
            box.append(el('section', {className: 'chat-proposal', 'aria-label': 'Plan'}, [
                el('h4', {textContent: turn.plan.title}),
                el('p', {textContent: `${turn.plan.items.length} ${turn.plan.items.length === 1 ? 'item' : 'items'}. Open it as a roadmap or a list of issues, to edit and download.`}),
                el('div', {className: 'chat-proposal__row'}, [open]),
            ]));
        }
        const used = usedText(turn);
        if (used) box.append(el('p', {className: 'chat-note', textContent: used}));
        if (turn.saved?.length) box.append(el('p', {className: 'chat-note'}, ['Saved entries read: ', ...turn.saved.flatMap(({id, name}, i) => [...(i ? [', '] : []), savedLink(id, '', [name])])]));
        if (turn.usage) box.append(el('p', {className: 'chat-note chat-usage', textContent: usageText(turn.usage)}));
        // A table wider than the panel scrolls, by keyboard too.
        box.querySelectorAll('.chat-table').forEach((table) => {
            if (table.scrollWidth > table.clientWidth) { table.tabIndex = 0; table.setAttribute('role', 'region'); table.setAttribute('aria-label', 'Table'); }
        });
    }

    function drawLog() {
        log.replaceChildren();
        const drawn = (turns) => turns.flatMap((turn) => [el('div', {className: 'chat-question'}, [el('h3', {className: 'visually-hidden', textContent: 'You asked'}), el('p', {textContent: turn.question})]), turn.node]);
        const {turns = [], from = 0} = talk || {};
        if (from) {
            const back = el('button', {type: 'button', className: 'secondary-button', textContent: 'Undo new chat'});
            back.addEventListener('click', undoNewChat);
            log.append(el('details', {className: 'chat-earlier'}, [el('summary', {textContent: `Earlier messages, which ${state.agent} no longer gets`}), ...drawn(turns.slice(0, from))]),
                ...(turns.length === from ? [el('p', {}, [back])] : []));
        }
        log.append(...drawn(turns.slice(from)));
        if (needsScope()) {
            log.append(el('p', {className: 'chat-note', textContent: saved.empty ? 'Nothing is saved yet. Save a report, a batch or a workflow, and ask about it here.'
                : 'Choose what it may look in, in “Look in saved” below, or select entries in the list and press “Ask about these”.'}));
        } else if (talk && turns.length === from && state.ready) {
            log.append(el('p', {className: 'chat-note', textContent: shownView.kind === 'workflow' ? 'Say what to test, and it proposes the steps, with custom steps where they help. Give the selectors you know: it asks for the others. For example:' : shownView.kind === 'saved' ? `Ask anything about ${saved.nameOf(talk.saved)}. For example:` : `Ask anything about this ${shownView.kind}. For example:`}),
                el('div', {className: 'chat-suggestions'}, [...(shownView.failedRun ? [WHAT_WENT_WRONG] : []), ...SUGGESTIONS[isVariants(shownView) ? 'variants' : shownView.kind]].map((text) => {
                    const button = el('button', {type: 'button', className: 'secondary-button', textContent: text});
                    button.addEventListener('click', () => ask(text));
                    return button;
                })));
            if (!['workflow', 'saved'].includes(shownView.kind)) {
                const saved = el('button', {type: 'button', className: 'link-button', textContent: 'Open a saved plan'});
                saved.addEventListener('click', async () => {
                    try {
                        const plan = await pickPlanFile();
                        if (plan) { talk.plan = plan; showPlan(plan); }
                    } catch (error) {
                        status.textContent = '';
                        saved.after(el('p', {className: 'chat-note chat-note--problem', role: 'alert', textContent: error.message}));
                    }
                });
                log.append(el('p', {className: 'chat-note'}, [saved, ' to see what is done of it in this ', shownView.kind, '.']));
            }
        }
        if (!state.ready) {
            const again = el('button', {type: 'button', className: 'secondary-button', textContent: 'Check again'});
            const choose = el('button', {type: 'button', className: 'secondary-button', textContent: 'Open the settings'});
            choose.addEventListener('click', () => settingsBtn.click());
            again.addEventListener('click', async () => {
                status.textContent = 'Checking';
                await readState();
                status.textContent = state.ready ? 'Ready' : state.problem;
                (state.ready ? message : log.querySelector('button'))?.focus();
            });
            log.prepend(el('p', {className: 'chat-note chat-note--problem', textContent: state.problem || `${state.agent} is not ready`}), el('div', {className: 'chat-suggestions'}, [again, choose]));
        }
    }

    /** In the Saved section nothing is in view: what it may look in is all there is to ask about. */
    const needsScope = () => shownView?.kind === 'saved' && !scopeOf(talk?.saved);

    function nameScope() {
        const view = shownView;
        scope.textContent = !view ? 'There is nothing in view to ask about. Run a workflow, open a report, or compare two or more.'
            : view.kind !== 'saved' ? `About: ${view.name}` : needsScope() ? 'About: nothing chosen yet' : `About: ${saved.nameOf(talk.saved)}`;
    }

    function sync() {
        const running = !!talk?.running;
        stopBtn.hidden = !running;
        // Not disabled: it keeps its focus, and says why when pressed.
        sendBtn.setAttribute('aria-disabled', String(running || !talk || !state.ready || needsScope()));
        newBtn.hidden = !talk || talk.turns.length === talk.from;
        agentName.textContent = state.agent;
        account.textContent = `Your messages go to ${state.agent}${state.account ? `, with ${state.account}` : ''}.`;
    }

    async function readState() {
        state = await callJson('/api/chat/state').catch((error) => ({...state, ready: false, problem: error.message}));
        drawLog();
        sync();
    }

    /** The view may have changed: shows its conversation, or that there is none. */
    function refresh() {
        toggle.hidden = !isOffered();
        showPanel(open && !toggle.hidden);
        if (panel.hidden) return;
        const view = getView();
        const key = view?.key ?? null;
        const same = key === shownKey && isVariants(view) === isVariants(shownView) && view?.failedRun === shownView?.failedRun;
        switcher.hidden = getViews().length < 2;
        for (const button of switcher.children) button.setAttribute('aria-pressed', String(button.dataset.kind === view?.kind));
        shownView = view;
        if (view) heading.textContent = TITLES[view.kind];
        if (same) {
            nameScope();
            return;
        }
        if (talk) talk.draft = message.value;
        shownKey = key;
        talk = talkOf(view);
        message.value = talk?.draft || '';
        message.disabled = !talk;
        saved.show(talk?.saved || null, state.agent);
        if (!talk) saved.node.hidden = true;
        nameScope();
        status.textContent = '';
        drawLog();
        sync();
        log.scrollTop = log.scrollHeight;
    }

    // Over the page, what is behind it is out of reach until it closes.
    const docked = matchMedia(DOCKED);
    const coverPage = () => {
        for (const part of [header, document.querySelector('main')]) if (part) part.inert = !panel.hidden && !docked.matches;
    };
    docked.addEventListener('change', coverPage);

    function showPanel(on) {
        const same = panel.hidden === !on && document.documentElement.classList.contains('has-chat') === on;
        panel.hidden = !on;
        coverPage();
        if (same) return;
        // Opening or closing moves the page's scrolling to or from the body, and the
        // page's width with it: keep what was in the middle of the view where it was.
        const from = pageScroller();
        const top = from.scrollTop;
        const main = document.querySelector('main');
        const box = main && main.getBoundingClientRect();
        const anchor = box && document.elementFromPoint(box.left + Math.min(40, box.width / 2), innerHeight / 2);
        const anchorTop = anchor && main.contains(anchor) ? anchor.getBoundingClientRect().top : null;
        document.documentElement.classList.toggle('has-chat', on);
        const to = pageScroller();
        to.scrollTop = top;
        if (from !== to) from.scrollTop = 0;
        if (anchorTop !== null) {
            const settle = () => { to.scrollTop += anchor.getBoundingClientRect().top - anchorTop; };
            settle();
            requestAnimationFrame(settle);
        }
        toggle.setAttribute('aria-expanded', String(on));
    }

    /** The entries may have changed: what there is to choose, and what is said of it. */
    async function refreshSaved() {
        await saved.refresh();
        if (!talk) saved.node.hidden = true;
        nameScope();
        if (needsScope()) drawLog();
    }

    function setOpen(on, {focus = true} = {}) {
        open = on;
        refresh();
        if (on) refreshSaved();
        if (focus) (on ? (message.disabled ? closeBtn : message) : toggle).focus();
    }

    async function reportIdFor(digest, {again = false} = {}) {
        // A workflow's are hidden in its digest, so that they can be put back.
        const text = JSON.stringify(digest.kind === 'workflow' ? digest : globalThis.A11Y_URL_SECRETS.scrubAll(digest));
        if (again || text !== sent.text) sent = {text, id: (await callJson('/api/chat/report', text)).reportId};
        return sent.id;
    }

    async function ask(text) {
        const question = text.trim();
        const view = getView();
        if (!question || !view || !state.ready) return;
        refresh();
        const mine = talk;
        if (mine.running) {
            status.textContent = 'Wait for the answer, or stop it.';
            return;
        }
        if (needsScope()) {
            status.textContent = 'Choose what it may look in first.';
            saved.select.focus();
            return;
        }
        const stop = new AbortController();
        const mayRead = scopeOf(mine.saved);
        const turn = {question, agent: state.agent, text: '', state: 'running', use: shownView.kind === 'saved' ? 'Looking in what is saved' : `Reading the ${shownView.kind}`, node: el('div', {className: 'chat-answer'}), findings: new Map()};
        // What became of a proposal goes with the message after it.
        let note = '';
        const planNote = mine.plan ? `<app>The plan the reader has now: ${JSON.stringify(globalThis.A11Y_PLAN.planForAgent(mine.plan))}</app>\n` : '';
        const history = mine.turns.slice(mine.from).filter((t) => t.state === 'done').flatMap((t) => {
            const said = [{role: 'user', text: note + t.question}, {role: 'assistant', text: t.text || 'I proposed changes.'}];
            note = proposalNote(t);
            return said;
        });
        mine.turns.push(turn);
        mine.running = stop;
        drawAnswer(turn);
        drawLog();
        sync();
        status.textContent = 'Working on the answer';
        message.focus();
        log.scrollTop = log.scrollHeight;

        let drawTimer = null;
        const drawSoon = () => {
            drawTimer ??= setTimeout(() => { drawTimer = null; drawAnswer(turn); }, DRAW_EVERY_MS);
        };
        let ended = null;
        try {
            const pictures = new Map();
            const digest = view.digest(pictures);
            turn.digest = digest;
            turn.view = view;
            turn.findings = new Map((digest.findings || []).map(({id, scan, rule, outcome}) => [id, {id, scan, rule, outcome}]));
            const send = async (options) => fetch('/api/chat/message', {
                method: 'POST', headers: {'Content-Type': 'application/json'}, signal: stop.signal,
                body: JSON.stringify({reportId: await reportIdFor(digest, options), ...(mayRead ? {saved: mayRead} : {}), messages: [...history, {role: 'user', text: note + planNote + question}]}),
            });
            let res = await send();
            // The server was restarted, or has had other reports since.
            if (res.status === 409) res = await send({again: true});
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `The lab answered ${res.status}`);
            await readEvents(res, (event) => {
                if (event.type === 'text') turn.text = event.text;
                else if (event.type === 'use') turn.use = event.words;
                else if (event.type === 'picture') sendPicture(event, pictures);
                else ended = event;
                drawSoon();
            });
            if (!ended) throw new Error('The connection ended before the answer did');
            turn.text = ended.text || turn.text;
            turn.state = ended.type === 'done' ? 'done' : 'failed';
            turn.problem = ended.problem;
            turn.skills = ended.skills;
            turn.documents = ended.documents;
            turn.saved = ended.saved;
            turn.usage = ended.usage;
            if (ended.plan) {
                const {buildPlan, keepEdits} = globalThis.A11Y_PLAN;
                turn.plan = keepEdits(buildPlan(ended.plan, digest), mine.plan);
                if (planIsOpen(mine.plan)) refreshPlan(turn.plan);
                mine.plan = turn.plan;
            }
            if (ended.proposal) turn.proposal = {...ended.proposal, id: proposals += 1};
        } catch (error) {
            turn.state = stop.signal.aborted ? 'stopped' : 'failed';
            turn.problem = error.message;
        }
        clearTimeout(drawTimer);
        mine.running = null;
        drawAnswer(turn);
        if (mine === talk && !panel.hidden) {
            sync();
            status.textContent = {done: turn.proposal ? 'The answer is ready, with changes to look at' : turn.plan ? 'The answer is ready, with a plan to open' : 'The answer is ready', stopped: 'Stopped', failed: `No answer: ${turn.problem}`}[turn.state];
            // A long answer is read from its start.
            log.scrollTop = Math.max(0, turn.node.previousElementSibling.offsetTop - log.offsetTop);
        }
    }

    function undoNewChat() {
        Object.assign(talk, talk.before);
        saved.show(talk.saved, state.agent);
        nameScope();
        drawLog();
        sync();
        status.textContent = 'Back in the earlier chat';
        message.focus();
        log.scrollTop = log.scrollHeight;
    }

    toggle.addEventListener('click', () => setOpen(panel.hidden));
    closeBtn.addEventListener('click', () => setOpen(false));
    settingsBtn.addEventListener('click', async () => {
        const view = getView();
        // For the dialog to say what the report takes; it opens without it too.
        const reportId = view && await reportIdFor(view.digest()).catch(() => null);
        await openChatSettings({reportId});
        await readState();
    });
    stopBtn.addEventListener('click', () => { talk?.running?.abort(); message.focus(); });
    function startAgain() {
        talk.running?.abort();
        talk.before = {from: talk.from, plan: talk.plan, saved: talk.saved};
        talk.from = talk.turns.length;
        talk.plan = null;
    }
    newBtn.addEventListener('click', () => {
        startAgain();
        // Looking in what is saved is asked for in each conversation; in the Saved section, it is the subject.
        if (shownView.kind !== 'saved') talk.saved = null;
        saved.show(talk.saved, state.agent);
        drawLog();
        sync();
        status.textContent = 'New chat. The earlier messages are folded above.';
        message.focus();
    });
    carriedBtn.addEventListener('click', () => settingsBtn.click());
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = message.value;
        if (!text.trim()) return;
        if (!talk?.running && state.ready && !needsScope()) message.value = '';
        ask(text);
    });
    message.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    });
    panel.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); setOpen(false); }
    });
    sync();
    refresh();
    return {
        refresh,
        refreshSaved: () => (panel.hidden ? null : refreshSaved()),
        /** Opens the chat of the Saved section on these entries, in a conversation of their own. */
        askAbout(entries) {
            open = true;
            refresh();
            const next = pick(entries);
            const other = JSON.stringify(scopeOf(talk.saved)) !== JSON.stringify(scopeOf(next));
            if (other && talk.turns.length > talk.from) startAgain();
            talk.saved = next;
            saved.show(next, state.agent);
            setOpen(true);
            nameScope();
            drawLog();
            sync();
        },
    };
}
