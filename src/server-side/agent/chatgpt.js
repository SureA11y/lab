'use strict';

/**
 * The chat's connection to ChatGPT, with the plan of the account signed in
 * from the chat settings. It has the tools given and no others, and OpenAI is
 * asked not to store the messages.
 */

const { createLogin, NOT_SIGNED_IN } = require('./chatgpt-login');
const { callTool, withImages } = require('./tool-server');

const API = 'https://api.openai.com/v1';
// An app's own tools are only taken inside a group.
const GROUP = 'report';
// Requests for one reply: each goes on from the tools the one before it called.
const MAX_ROUNDS = 40;

const PROBLEMS = {
    subscription_sharing_user_not_eligible: 'This ChatGPT account cannot use its plan in other apps.',
    subscription_sharing_usage_limit_exceeded: 'You have reached the limit of your ChatGPT plan, or the one set for this app. See it in chatgpt.com/settings/usage.',
    subscription_sharing_usage_unavailable: 'ChatGPT could not check how much of your plan is left. Try again in a while.',
    subscription_sharing_user_unavailable: 'ChatGPT could not check your account. Try again in a while.',
    subscription_sharing_invalid_user: 'ChatGPT did not accept the account. Sign in again from the chat settings.',
};

const wordsFor = (error) => PROBLEMS[error?.code]
    ?? `ChatGPT could not answer: ${[error?.message, error?.code && `(${error.code})`].filter(Boolean).join(' ') || 'no reason given'}`;

async function problemOf(res) {
    let body = {};
    try { body = JSON.parse(await res.text()); } catch { /* a proxy's page */ }
    const message = wordsFor(body.error ?? { message: typeof body.detail === 'string' ? body.detail : '' });
    return res.status === 429 ? message : `${message} [HTTP ${res.status}]`;
}

/** fetch says only "fetch failed": its cause says whether it was the network, a proxy or a certificate. */
const inWords = (error) => (error.cause && error.message === 'fetch failed' ? `Could not reach ChatGPT: ${error.cause.code ?? error.cause.message}` : error.message);

/** The events of a response, as they arrive. */
async function* eventsOf(body) {
    const decoder = new TextDecoder();
    let rest = '';
    for await (const chunk of body) {
        rest += decoder.decode(chunk, { stream: true });
        const blocks = rest.split(/\r?\n\r?\n/);
        rest = blocks.pop();
        for (const block of blocks) {
            const data = block.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('\n');
            if (data && data !== '[DONE]') yield JSON.parse(data);
        }
    }
}

async function outputOf(tools, call) {
    try {
        const tool = tools.find((t) => t.name === call.name);
        if (!tool) throw new Error('There is no such tool');
        const { text, images } = withImages(await callTool(tool, JSON.parse(call.arguments || '{}')));
        if (!images.length) return text;
        return [{ type: 'input_text', text }, ...images.map(({ data, mimeType }) => ({ type: 'input_image', image_url: `data:${mimeType};base64,${data}` }))];
    } catch (error) {
        return `Error: ${error.message}`;
    }
}

function createChatGpt({ login = createLogin(), api = API } = {}) {
    const authorization = async () => ({ Authorization: `Bearer ${await login.accessToken()}` });

    async function models(signal) {
        const res = await fetch(`${api}/models`, { headers: await authorization(), signal });
        if (!res.ok) throw new Error(await problemOf(res));
        const { models: all = [] } = await res.json();
        return all.filter((m) => m.visibility === 'list').map((m) => ({ id: m.slug, name: m.display_name ?? m.slug }));
    }

    /** One request and what it answers: { items, used }. */
    async function round({ instructions, tools, model, effort, onText }, input, signal) {
        const res = await fetch(`${api}/responses`, {
            method: 'POST', signal,
            headers: { ...await authorization(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model, instructions, input, store: false, stream: true,
                ...(effort ? { reasoning: { effort } } : {}),
                // Nothing is stored there, so its reasoning comes and goes with each request.
                include: ['reasoning.encrypted_content'],
                tools: [{
                    type: 'namespace', name: GROUP, description: 'What you can read of this report.',
                    tools: tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.input, strict: false })),
                }],
            }),
        });
        if (!res.ok || !res.body) throw new Error(await problemOf(res));
        const items = [];
        let text = '';
        for await (const event of eventsOf(res.body)) {
            if (event.type === 'response.output_text.delta') { text += event.delta; onText?.(text); }
            else if (event.type === 'response.output_item.done') items.push(event.item);
            else if (event.type === 'response.completed') return { items, used: event.response?.usage };
            else if (event.type === 'response.incomplete') throw new Error(`It stopped before finishing (${event.response?.incomplete_details?.reason ?? 'no reason given'})`);
            else if (event.type === 'response.failed' || event.type === 'error') throw new Error(wordsFor(event.response?.error ?? event.error ?? event));
        }
        throw new Error('The connection ended before the reply did');
    }

    async function ask(request) {
        const timeout = AbortSignal.timeout(request.timeoutMs);
        const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
        let text = '';
        const usage = { read: 0, reused: 0, written: 0, steps: 0 };
        const onText = (written) => { text = written; request.onText?.(written); };
        try {
            const model = request.model ?? (await models(signal))[0]?.id;
            if (!model) throw new Error('This ChatGPT account has no model to use');
            const input = [{ role: 'user', content: request.prompt.map((text) => ({ type: 'input_text', text })) }];
            for (let n = 0; n < MAX_ROUNDS; n += 1) {
                const { items, used } = await round({ ...request, model, onText }, input, signal);
                usage.read += used?.input_tokens ?? 0;
                usage.reused += used?.input_tokens_details?.cached_tokens ?? 0;
                usage.written += used?.output_tokens ?? 0;
                usage.steps += 1;
                const calls = items.filter((item) => item.type === 'function_call');
                if (!calls.length) return { ok: true, text, usage };
                input.push(...items);
                for (const call of calls) {
                    signal.throwIfAborted();
                    input.push({ type: 'function_call_output', call_id: call.call_id, output: await outputOf(request.tools, call) });
                }
            }
            throw new Error('It went on for too long without finishing');
        } catch (error) {
            const problem = request.signal?.aborted ? 'Stopped'
                : timeout.aborted ? `No reply after ${Math.round(request.timeoutMs / 1000)} seconds` : inWords(error);
            return { ok: false, text, usage, problem };
        }
    }

    return {
        name: 'ChatGPT',
        problem: () => null,
        async account() {
            const { signedIn, email } = login.account();
            return signedIn ? { signedIn, name: email ?? 'your ChatGPT account' } : { signedIn, problem: NOT_SIGNED_IN };
        },
        models,
        ask,
        signIn: login.signIn,
        signOut: login.signOut,
    };
}

module.exports = { createChatGpt };
