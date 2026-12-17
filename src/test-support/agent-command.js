'use strict';

// Stands in for the agent's command in the chat's tests (A11Y_AGENT_CLAUDE):
// takes the same arguments, calls the tools it is given, and answers in the
// same stream of JSON lines. The message says what to do:
//   "wait"   starts an answer and never ends it
//   "fail"   ends with an error
//   others   answer with a link to the first failure and what it was given

const fs = require('fs');

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : 'usual');
const say = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
const write = (text) => say({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });

if (args[0] === 'auth') {
    const signedIn = process.env.TEST_AGENT_SIGNED_OUT !== '1';
    process.stdout.write(JSON.stringify(signedIn ? { loggedIn: true, email: 'reader@example.com', subscriptionType: 'team' } : { loggedIn: false }));
} else {
    main();
}

async function main() {
    let sent = '';
    for await (const chunk of process.stdin) sent += chunk;
    const parts = JSON.parse(sent).message.content;
    if (process.env.TEST_AGENT_REFUSES_MARKS === '1' && parts.some((part) => part.cache_control)) {
        say({ type: 'result', is_error: true, result: 'cache_control: not taken' });
        return;
    }
    const message = parts.at(-1).text;
    const earlier = parts.filter((part) => part.text.startsWith('<reader>')).length - 1;
    const { url, headers } = JSON.parse(fs.readFileSync(option('--mcp-config'), 'utf8')).mcpServers.report;
    const call = async (method, params) => (await (await fetch(url, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })).json()).result;

    say({ type: 'stream_event', event: { type: 'message_start', message: { usage: { input_tokens: 100, cache_read_input_tokens: 900 } } } });
    if (message.includes('wait')) {
        write('It starts');
        setInterval(() => {}, 1000);
        return;
    }
    if (message.includes('fail')) {
        say({ type: 'result', is_error: true, result: 'The plan has reached its limit' });
        return;
    }
    const offered = (await call('tools/list')).tools;
    const tools = offered.map((t) => t.name);
    const byOutcome = 'outcome' in offered.find((t) => t.name === 'list_findings').inputSchema.properties;
    const listed = (await call('tools/call', { name: 'list_findings', arguments: byOutcome ? { outcome: 'fail' } : {} })).content[0].text;
    const id = /^- (occ_[\w-]+)/m.exec(listed)?.[1];
    const skill = tools.includes('read_skill') ? (await call('tools/call', { name: 'read_skill', arguments: { skill: 'triage' } })).content[0].text : '';
    const text = `### Start here\n\nFix [the first failure](#${id}) **now**.\n\n<img src=x onerror=alert(1)>\n\n- earlier messages: ${earlier}\n- skill: ${skill}\n- model: ${option('--model')}, effort: ${option('--effort')}`;
    write(text.slice(0, 20));
    write(text.slice(20));
    say({ type: 'result', is_error: false, result: text, usage: { input_tokens: 200, cache_creation_input_tokens: 300, cache_read_input_tokens: 1500, output_tokens: 80 } });
}
