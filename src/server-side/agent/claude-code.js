'use strict';

/**
 * The chat's connection to Claude Code: the command already installed and
 * signed in on this computer, run once per message. Its own tools are off, it
 * gets the ones given and no others, and it keeps no copy of the conversation.
 *
 * An agent is { name, problem(), account(), models(), ask(request) }, with
 * signIn(open, signal) and signOut() when that is done from the lab.
 */

const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createInterface } = require('readline');
const { userFolder } = require('./library');
const { startToolServer } = require('./tool-server');

const SERVER_NAME = 'report';
const PLANS = { pro: 'Pro', max: 'Max', team: 'Team', enterprise: 'Enterprise' };
const PROVIDERS = { bedrock: 'Amazon Bedrock', vertex: 'Google Vertex AI', foundry: 'Microsoft Foundry' };

/** The file A11Y_AGENT_CLAUDE names, or the command on the PATH or where its installer puts it. */
function findCommand(env = process.env, platform = process.platform) {
    if (env.A11Y_AGENT_CLAUDE) return fs.existsSync(env.A11Y_AGENT_CLAUDE) ? env.A11Y_AGENT_CLAUDE : null;
    const windows = platform === 'win32';
    const home = windows ? env.USERPROFILE : env.HOME;
    const folders = String(env.PATH ?? env.Path ?? '').split(windows ? ';' : ':').filter(Boolean);
    if (home) folders.push(path.join(home, '.local', 'bin'));
    for (const folder of folders) {
        for (const name of windows ? ['claude.exe', 'claude.cmd'] : ['claude']) {
            const file = path.join(folder, name);
            if (fs.existsSync(file)) return file;
        }
    }
    return null;
}

/** Node cannot start a .cmd file directly: it goes through the shell, every argument quoted. */
function commandFor(file, args) {
    if (/\.[cm]?js$/.test(file)) return { command: process.execPath, args: [file, ...args], shell: false };
    if (!/\.(cmd|bat)$/i.test(file)) return { command: file, args, shell: false };
    for (const arg of [file, ...args]) {
        if (/["%\r\n]/.test(arg)) throw new Error(`Cannot pass this safely to a .cmd file: ${arg}`);
    }
    return { command: [file, ...args].map((arg) => `"${arg}"`).join(' '), args: [], shell: true };
}

function childEnv() {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    // A company proxy must not take the tool calls made to this computer.
    const local = [env.NO_PROXY ?? env.no_proxy, '127.0.0.1', 'localhost'].filter(Boolean).join(',');
    // The person's own CLAUDE.md is about their other work. The hour is the
    // report's mark's too: the service takes no longer one after a shorter one.
    return { ...env, NO_PROXY: local, no_proxy: local, CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', ENABLE_PROMPT_CACHING_1H: '1' };
}

const problem = () => (findCommand() ? null
    : 'Claude Code was not found on this computer. Install it and sign in, then check again. If it is installed, set A11Y_AGENT_CLAUDE to the full path of its file and restart the lab.');

/** { signedIn, name?, problem? }, or null when the command cannot tell. */
async function account() {
    const file = findCommand();
    if (!file) return null;
    const run = commandFor(file, ['auth', 'status']);
    const output = await new Promise((resolve) => {
        execFile(run.command, run.args, { cwd: os.tmpdir(), env: childEnv(), shell: run.shell, windowsHide: true, timeout: 15_000 },
            (_error, stdout) => resolve(String(stdout)));
    });
    let status;
    try { status = JSON.parse(output); } catch { return null; }
    if (typeof status?.loggedIn !== 'boolean') return null;
    if (!status.loggedIn) return { signedIn: false, problem: 'Claude Code is installed, but nobody is signed in. Run claude in a terminal and sign in, then check again.' };
    if (status.email) {
        const plan = PLANS[status.subscriptionType];
        return { signedIn: true, name: plan ? `${status.email}, ${plan} plan` : status.email };
    }
    if (status.authMethod === 'api_key') return { signedIn: true, name: 'an API key' };
    return { signedIn: true, name: PROVIDERS[status.apiProvider] || status.orgName };
}

/**
 * One message and its reply: { ok, text, problem?, usage }, usage being
 * { read, reused, written, steps }, in tokens, a step for each request to the model. `request` is
 * { instructions, prompt, tools, model?, effort?, signal?, timeoutMs, onText? };
 * prompt is a list of texts, the earlier ones the same from one message to the next;
 * onText gets the whole text of the message being written each time.
 */
async function ask(request) {
    const reply = await askOnce(request, marksReport);
    if (reply.ok || !marksReport || !/cache_control/.test(reply.problem)) return reply;
    marksReport = false;
    return askOnce(request, false);
}

// Off once this computer's version turns out to refuse the mark.
let marksReport = true;

async function askOnce(request, marked) {
    const file = findCommand();
    if (!file) return { ok: false, text: '', problem: problem() };
    // An empty folder, so that it finds no project to read. Always the same
    // one: its path goes before the prompt, and a new one would stop the
    // service from reusing what the last message sent.
    const place = path.join(userFolder(), 'empty');
    fs.mkdirSync(place, { recursive: true, mode: 0o700 });
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'surea11y-lab-agent-'));
    let server;
    try {
        server = await startToolServer(request.tools);
        const config = path.join(folder, 'connection.json');
        fs.writeFileSync(config, JSON.stringify({
            mcpServers: { [SERVER_NAME]: { type: 'http', url: server.url, headers: { Authorization: `Bearer ${server.token}` } } },
        }), { mode: 0o600 });
        const system = path.join(folder, 'instructions.md');
        fs.writeFileSync(system, request.instructions, { mode: 0o600 });
        const run = commandFor(file, [
            '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--no-session-persistence',
            '--tools', '', '--strict-mcp-config', '--mcp-config', config,
            '--allowedTools', request.tools.map((tool) => `mcp__${SERVER_NAME}__${tool.name}`).join(','),
            '--permission-mode', 'dontAsk', '--disable-slash-commands', '--no-chrome',
            ...(request.model ? ['--model', request.model] : []),
            ...(request.effort ? ['--effort', request.effort] : []),
            '--system-prompt-file', system,
        ]);
        if (request.signal?.aborted) return { ok: false, text: '', problem: 'Stopped' };
        const child = spawn(run.command, run.args, { cwd: place, env: childEnv(), shell: run.shell, windowsHide: true });
        return await follow(child, request, marked);
    } catch (error) {
        return { ok: false, text: '', problem: error.message };
    } finally {
        server?.close();
        await fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    }
}

const countOf = (usage) => ({
    read: (usage?.input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0) + (usage?.cache_read_input_tokens ?? 0),
    reused: usage?.cache_read_input_tokens ?? 0,
    written: usage?.output_tokens ?? 0,
});

async function follow(child, request, marked) {
    let ended = null;
    const end = (why) => { ended ??= why; stop(child); };
    const onAbort = () => end('stopped');
    request.signal?.addEventListener('abort', onAbort);
    const timer = setTimeout(() => end('too long'), request.timeoutMs);

    let errors = '';
    child.stderr.setEncoding('utf8').on('data', (chunk) => { errors = (errors + chunk).slice(-2000); });
    // It may exit before reading the prompt; its exit code says why.
    child.stdin.on('error', () => {});
    // The report is marked to be reused: the command marks only the end, which is new each time.
    const content = request.prompt.map((text, i) => ({ type: 'text', text, ...(marked && i === 0 ? { cache_control: { type: 'ephemeral', ttl: '1h' } } : {}) }));
    child.stdin.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);

    let text = '';
    let result = null;
    // Added up as it goes, for a reply that is stopped; the result has the whole.
    let usage = { read: 0, reused: 0, written: 0, steps: 0 };
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => {
        let event;
        try { event = JSON.parse(line); } catch { return; }
        if (event.type === 'stream_event' && event.event?.type === 'message_start') {
            text = '';
            const { read, reused } = countOf(event.event.message?.usage);
            usage = { ...usage, read: usage.read + read, reused: usage.reused + reused, steps: usage.steps + 1 };
        } else if (event.type === 'stream_event' && event.event?.type === 'message_delta') {
            usage.written += event.event.usage?.output_tokens ?? 0;
        } else if (event.type === 'stream_event' && event.event?.delta?.type === 'text_delta') {
            text += event.event.delta.text;
            request.onText?.(text);
        } else if (event.type === 'result') {
            result = event;
            if (event.usage) usage = { ...countOf(event.usage), steps: usage.steps };
        }
    });
    const linesRead = new Promise((resolve) => { lines.once('close', resolve); });
    const { code, failure } = await new Promise((resolve) => {
        child.once('error', (error) => resolve({ code: null, failure: error.message }));
        child.once('close', (exit) => resolve({ code: exit }));
    });
    if (!failure) await linesRead;
    clearTimeout(timer);
    request.signal?.removeEventListener('abort', onAbort);

    const failed = (why) => ({ ok: false, text, usage, problem: why });
    if (ended === 'stopped') return failed('Stopped');
    if (ended) return failed(`No reply after ${Math.round(request.timeoutMs / 1000)} seconds`);
    if (failure) return failed(failure);
    if (!result) return failed(errors.trim() || `It ended without a reply (exit code ${code})`);
    if (result.is_error) return failed(result.result || (result.errors || []).join('; ') || result.subtype);
    return { ok: true, text: result.result || text, usage };
}

/** On Windows the shell of a .cmd file would end alone, so the whole tree is ended. */
function stop(child) {
    if (process.platform === 'win32' && child.pid) execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {});
    else child.kill();
}

const models = async () => [{ id: 'opus', name: 'Opus' }, { id: 'sonnet', name: 'Sonnet' }, { id: 'haiku', name: 'Haiku' }];

module.exports = { name: 'Claude', problem, account, models, ask, findCommand, commandFor };
