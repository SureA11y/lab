'use strict';

// The chat's settings (docs/design/report-chat-design.md): which agent answers
// and with whose account, its model and effort, and what goes with every
// message. Each change is saved as it is made.

import {createEl as el} from './a11y-ui.utils.js';
import {callJson} from './chat-calls.js';

const POLL_MS = 1000;
const USUAL = {id: '', name: 'The account\'s usual one'};
const EFFORTS = [{id: '', name: 'The usual one'}, {id: 'low', name: 'Low: faster, uses less'}, {id: 'medium', name: 'Medium'}, {id: 'high', name: 'High: thinks longer, uses more'}];
const PART_NAMES = {
    steps: 'For a workflow: every kind of step, and how to choose between them',
    report: 'What is in view: its outline, and its findings or steps where they are few',
    rules: 'The lab\'s rules for the agent',
    instructions: 'Your instructions.md',
    lists: 'The list of your skills and documents',
};
const HELP = {
    claude: 'Uses the account signed in to Claude Code on this computer. To sign in or change it, run claude in a terminal and type /login, then press Check again.',
    chatgpt: 'Uses the plan of your ChatGPT account, with nothing to install. A personal account may have its content used for training: see Data controls in ChatGPT\'s settings. For client work, use an account your company approves.',
};

const about = (tokens) => (tokens < 100 ? 'under 100 tokens' : `about ${(Math.round(tokens / 100) * 100).toLocaleString('en')} tokens`);

/** Opens the dialog. Resolves when it closes. */
export async function openChatSettings({reportId} = {}) {
    let saved;
    try {
        saved = await callJson(`/api/chat/settings${reportId ? `?report=${encodeURIComponent(reportId)}` : ''}`);
    } catch (error) {
        saved = {agent: null, agents: [], models: {}, efforts: {}, problem: error.message};
    }
    const returnFocus = document.activeElement;
    let picked = saved.agent;
    let signingIn = false;

    const closeBtn = el('button', {type: 'button', className: 'src-dialog-close', textContent: 'Close'});
    const account = el('p', {className: 'chat-settings__account', tabindex: '-1', id: 'chat-settings-account'});
    const checkBtn = el('button', {type: 'button', className: 'secondary-button', textContent: 'Check again'});
    const signInBtn = el('button', {type: 'button', textContent: 'Sign in to ChatGPT'});
    const cancelBtn = el('button', {type: 'button', className: 'secondary-button', textContent: 'Cancel the sign-in'});
    const signOutBtn = el('button', {type: 'button', className: 'secondary-button', textContent: 'Sign out'});
    const pageLink = el('a', {target: '_blank', rel: 'noopener', textContent: 'Open the sign-in page'});
    const page = el('p', {className: 'src-dialog-meta'}, ['If it did not open: ', pageLink]);
    const help = el('p', {className: 'src-dialog-meta'});
    const model = el('select', {id: 'chat-settings-model'});
    const effort = el('select', {id: 'chat-settings-effort'});
    const status = el('p', {role: 'status', className: 'chat-settings__status'});

    const radios = saved.agents.map(({id, name}) => el('label', {className: 'chat-settings__agent'}, [
        el('input', {type: 'radio', name: 'chat-agent', value: id, checked: id === picked}), name,
    ]));
    const dialog = el('dialog', {className: 'src-dialog chat-settings', 'aria-labelledby': 'chat-settings-title'}, [
        el('div', {className: 'src-dialog-header'}, [el('h2', {className: 'src-dialog-title', id: 'chat-settings-title', textContent: 'Chat settings'}), closeBtn]),
        el('div', {className: 'src-dialog-body'}, saved.problem ? [el('p', {className: 'chat-note--problem', textContent: saved.problem})] : [
            el('fieldset', {className: 'chat-settings__agents'}, [el('legend', {textContent: 'Agent that answers, on this computer'}), ...radios]),
            account, el('div', {className: 'chat-settings__row'}, [checkBtn, signInBtn, cancelBtn, signOutBtn]), page, help,
            el('div', {className: 'chat-settings__fields'}, [
                el('div', {}, [el('label', {for: model.id, textContent: 'Model'}), model]),
                el('div', {}, [el('label', {for: effort.id, textContent: 'Effort'}), effort]),
            ]),
            el('p', {className: 'src-dialog-meta', textContent: 'Each agent keeps its own. A smaller model and a lower effort use less of the plan.'}),
            status,
            ...carriedParts(saved),
        ]),
    ]);

    const nameOf = (id) => saved.agents.find((a) => a.id === id)?.name;
    async function save(change) {
        try {
            Object.assign(saved, await callJson('/api/chat/settings', change, 'PUT'));
            status.textContent = 'Saved.';
            return true;
        } catch (error) {
            status.textContent = `Not saved: ${error.message}`;
            return false;
        }
    }

    const fill = (select, list, value = '') => {
        const all = list.some((o) => o.id === value) ? list : [...list, {id: value, name: value}];
        select.replaceChildren(...all.map((o) => el('option', {value: o.id, textContent: o.name, selected: o.id === value})));
    };

    /**
     * Shows the agent picked. One that is not ready does not take the place of
     * the one in use, so that a misclick never leaves the chat without one.
     */
    async function show() {
        const id = picked;
        const buttons = (state) => {
            checkBtn.hidden = !state || state.signsIn;
            signInBtn.hidden = !state?.signsIn || state.ready || signingIn;
            signOutBtn.hidden = !state?.signsIn || !state.ready;
            cancelBtn.hidden = !signingIn || !state?.signsIn;
            page.hidden = cancelBtn.hidden;
        };
        help.textContent = HELP[id] || '';
        account.textContent = 'Checking…';
        buttons(null);
        fill(model, [USUAL], saved.models[id]);
        fill(effort, EFFORTS, saved.efforts[id]);
        const state = await callJson(`/api/chat/agents/${id}`).catch((error) => ({ready: false, problem: error.message}));
        if (picked !== id) return;
        buttons(state);
        if (state.ready) {
            account.textContent = state.account ? `Ready: signed in as ${state.account}.` : 'Ready.';
            if (saved.agent !== id && await save({agent: id})) status.textContent = `${nameOf(id)} answers from now on.`;
            const models = await callJson(`/api/chat/agents/${id}/models`).catch(() => []);
            if (picked === id) fill(model, [USUAL, ...models], saved.models[id]);
        } else {
            const said = signingIn ? 'Waiting for you to sign in, in the other tab…' : state.problem;
            account.textContent = saved.agent === id ? said : `${said} ${nameOf(saved.agent)} answers until then.`;
        }
    }

    async function signIn() {
        const route = '/api/chat/agents/chatgpt/sign-in';
        signingIn = true;
        try {
            const {url} = await callJson(route, {});
            pageLink.href = url;
            window.open(url, '_blank', 'noopener');
            await show();
            cancelBtn.focus();
            let result;
            do {
                await new Promise((resolve) => setTimeout(resolve, POLL_MS));
                result = await callJson(route);
            } while (result.state === 'waiting' && dialog.open);
            signingIn = false;
            await show();
            status.textContent = {done: status.textContent, failed: result.problem}[result.state] ?? 'The sign-in was cancelled.';
        } catch (error) {
            signingIn = false;
            await show();
            status.textContent = `Could not sign in: ${error.message}`;
        }
        if (picked === 'chatgpt' && dialog.open) (signInBtn.hidden ? account : signInBtn).focus();
    }

    dialog.addEventListener('change', async ({target}) => {
        if (target.name === 'chat-agent') {
            picked = target.value;
            await show();
        } else if (target === model) await save({models: {[picked]: model.value || null}});
        else if (target === effort) await save({efforts: {[picked]: effort.value || null}});
    });
    checkBtn.addEventListener('click', async () => {
        await show();
        status.textContent = account.textContent;
        checkBtn.focus();
    });
    signInBtn.addEventListener('click', signIn);
    cancelBtn.addEventListener('click', () => callJson('/api/chat/agents/chatgpt/sign-in', undefined, 'DELETE').catch(() => {}));
    signOutBtn.addEventListener('click', async () => {
        const {confirmed, problem} = await callJson('/api/chat/agents/chatgpt/sign-out', {}).catch((error) => ({problem: error.message}));
        await show();
        status.textContent = problem ? `Could not sign out: ${problem}`
            : confirmed ? 'Signed out.' : 'Signed out here, but ChatGPT could not be told. Disconnect the lab in ChatGPT\'s settings too.';
        (signInBtn.hidden ? account : signInBtn).focus();
    });
    closeBtn.addEventListener('click', () => dialog.close());

    document.body.append(dialog);
    dialog.showModal();
    if (!saved.problem) show();
    return new Promise((resolve) => {
        dialog.addEventListener('close', () => {
            if (signingIn) callJson('/api/chat/agents/chatgpt/sign-in', undefined, 'DELETE').catch(() => {});
            dialog.remove();
            returnFocus?.focus();
            resolve();
        });
    });
}

/** What the agent is given, and where to put one's own. */
function carriedParts({carried, folders}) {
    const total = carried.always.reduce((sum, part) => sum + part.tokens, 0);
    const list = (rows) => el('ul', {}, rows.map((text) => el('li', {textContent: text})));
    const read = [
        ...carried.skills.map((s) => `Skill ${s.id}, ${about(s.tokens)}${s.description ? `: ${s.description}` : ''}`),
        ...carried.documents.map((name) => `Document ${name}: the passages that match`),
    ];
    return [
        el('h3', {textContent: 'What goes with every message'}),
        el('p', {textContent: `A${about(total).slice(1)}, and the conversation so far. What was sent shortly before is reused and counts for much less. A new chat leaves the conversation behind.`}),
        list(carried.always.map((part) => `${PART_NAMES[part.what]}: ${about(part.tokens)}`)),
        el('h3', {textContent: 'Read only when a question needs it'}),
        read.length ? list(read) : el('p', {textContent: 'No skills or documents yet.'}),
        el('p', {className: 'src-dialog-meta'}, [
            "The lab's are in ", el('code', {textContent: folders.lab}), '. ',
            ...(folders.extra
                ? ['Those in ', el('code', {textContent: folders.extra}), ' are added, and replace the lab\'s of the same name. ']
                : ['To add your own from another folder, start the lab with ', el('code', {textContent: 'A11Y_AGENT_DIR'}), ' set to it. ']),
            'Each is read again at each message.',
        ]),
    ];
}
