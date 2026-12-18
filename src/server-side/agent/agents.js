'use strict';

/**
 * The agents the chat can use, and which one it does on this computer. The
 * choice is kept beside the skills folder, not in it: that one may be shared,
 * and another computer can have other accounts.
 */

const fs = require('fs');
const path = require('path');
const { createChatGpt } = require('./chatgpt');
const claudeCode = require('./claude-code');
const { userFolder } = require('./library');

// It goes on a command line: a name, never an option.
const MODEL = /^\w[\w.:-]{0,99}$/;

const EFFORTS = new Set(['low', 'medium', 'high']);

const refused = (message, status = 400) => Object.assign(new Error(message), { status });

function createAgents({ agents = { claude: claudeCode, chatgpt: createChatGpt() }, file = path.join(userFolder(), 'chat.json') } = {}) {
    const signIns = new Map();

    const get = (id) => {
        if (!Object.hasOwn(agents, id)) throw refused('There is no such agent', 404);
        return agents[id];
    };

    const validOnes = (values, ok) => Object.fromEntries(Object.entries(values ?? {}).filter(([id, value]) => Object.hasOwn(agents, id) && ok(value)));
    const isModel = (model) => typeof model === 'string' && MODEL.test(model);

    /** { agent, models, efforts }: the saved choice, or the first agent as its account has it. */
    function choice() {
        let saved = {};
        try { saved = JSON.parse(fs.readFileSync(file, 'utf8')) ?? {}; } catch { /* none yet */ }
        return {
            agent: Object.hasOwn(agents, saved.agent) ? saved.agent : Object.keys(agents)[0],
            models: validOnes(saved.models, isModel),
            efforts: validOnes(saved.efforts, (effort) => EFFORTS.has(effort)),
        };
    }

    function changed(before, changes, ok, problem) {
        const next = { ...before };
        for (const [id, value] of Object.entries(changes ?? {})) {
            get(id);
            if (value === null) delete next[id];
            else if (ok(value)) next[id] = value;
            else throw refused(problem);
        }
        return next;
    }

    /** Takes { agent?, models?, efforts? }, the last two by agent. null goes back to the account's usual one. */
    function choose({ agent, models, efforts } = {}) {
        const before = choice();
        if (agent !== undefined) get(agent);
        const next = {
            agent: agent ?? before.agent,
            models: changed(before.models, models, isModel, 'That is not the name of a model'),
            efforts: changed(before.efforts, efforts, (effort) => EFFORTS.has(effort), 'The effort is low, medium or high'),
        };
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
        return next;
    }

    /** { id, name, ready, account?, problem?, signsIn }. */
    async function status(id) {
        const agent = get(id);
        const missing = agent.problem();
        const account = missing ? null : await agent.account();
        const problem = missing || account?.problem;
        return {
            id, name: agent.name, ready: !missing && account?.signedIn !== false, signsIn: !!agent.signIn,
            ...(problem ? { problem } : {}),
            ...(account?.name ? { account: account.name } : {}),
        };
    }

    /** Starts signing in: { url }, the page to do it in. signInState says how it goes. */
    function signIn(id) {
        const agent = get(id);
        if (!agent.signIn) throw refused(`${agent.name} is signed in to outside the lab`, 409);
        signIns.get(id)?.stop.abort();
        const entry = { state: 'waiting', stop: new AbortController() };
        signIns.set(id, entry);
        return new Promise((resolve, reject) => {
            agent.signIn((url) => resolve({ url }), entry.stop.signal).then(
                () => { entry.state = 'done'; },
                (error) => { Object.assign(entry, { state: 'failed', problem: error.message }); reject(error); },
            );
        });
    }

    function signInState(id) {
        const { state, problem } = signIns.get(id) ?? { state: 'none' };
        return { state, ...(problem ? { problem } : {}) };
    }

    function cancelSignIn(id) {
        signIns.get(id)?.stop.abort();
        signIns.delete(id);
        return { state: 'none' };
    }

    async function signOut(id) {
        const agent = get(id);
        if (!agent.signOut) throw refused(`${agent.name} is signed out of outside the lab`, 409);
        cancelSignIn(id);
        return { confirmed: await agent.signOut() };
    }

    async function models(id) {
        const agent = get(id);
        return agent.models ? agent.models() : [];
    }

    return {
        ids: Object.keys(agents), get, choice, choose, status, models, signIn, signInState, cancelSignIn, signOut,
        current() {
            const { agent: id, models: chosen, efforts } = choice();
            return { id, agent: agents[id], model: chosen[id] ?? null, effort: efforts[id] ?? null };
        },
    };
}

module.exports = { createAgents };
