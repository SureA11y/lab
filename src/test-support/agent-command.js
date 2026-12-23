'use strict';

// Stands in for the agent's command in the chat's tests (A11Y_AGENT_CLAUDE):
// takes the same arguments, calls the tools it is given, and answers in the
// same stream of JSON lines. The message says what to do:
//   "wait"   starts an answer and never ends it
//   "fail"   ends with an error
//   "add"    for a workflow, proposes a custom step with a value to give, and
//            a call of it in step 1's place when it says "instead"
//   "rows"   for a workflow, a scan named by a variable, and batch rows that set it
//   "look"   for a report, what it gets as the first finding's picture
//   "plan"   for a report, a plan of one item with every rule
//   "saved"  with saved entries to look in, links to the first and to a finding
//            of it, and what it was told of them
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
    if (message.includes('saved')) {
        const told = parts.map((part) => part.text).join('\n');
        const listed = tools.includes('search_saved') ? (await call('tools/call', { name: 'search_saved', arguments: {} })).content[0].text : 'no tool to look in saved';
        const entry = /^- (\S+) \| report/m.exec(listed)?.[1];
        const read = entry ? (await call('tools/call', { name: 'list_findings', arguments: { entry, outcome: 'fail' } })).content[0].text : '';
        const finding = /^- (occ_[\w-]+)/m.exec(read)?.[1];
        const text = `${entry ? `See [the entry](#saved:${entry}) and [its finding](#saved:${entry}/${finding}).` : 'Nothing read.'}\n\n\`\`\`\n${listed}\n${/<saved>/.test(told) ? 'told of saved' : 'not told'}\n\`\`\``;
        write(text);
        say({ type: 'result', is_error: false, result: text, usage: { input_tokens: 200, output_tokens: 80 } });
        return;
    }
    if (tools.includes('propose_changes')) {
        const what = message.includes('rows') ? {
            why: 'One run for each language.',
            steps: [{ do: 'set', step: '1', fields: { label: 'Home, {var:lang}' } }],
            batch: { addRows: ['en', 'es'].map((lang) => ({ name: `Home ${lang}`, vars: { lang } })) },
        } : message.includes('add') && {
            why: 'Opens the menu and scans it.',
            customSteps: [{ id: 'open-menu', name: 'Open the menu', inputs: [{ name: 'button', label: 'Menu button', required: true }], actions: [{ type: 'click', selector: '{var:button}' }, { type: 'a11yScan', label: 'Menu' }] }],
            steps: [{ ...(message.includes('instead') ? { do: 'replace', step: '1' } : { do: 'insert', into: '' }), steps: [...(message.includes('elsewhere') ? [{ type: 'navigate', url: 'https://elsewhere.example/' }] : []), { type: 'group', label: 'Menu', actions: [{ type: 'runCustomStep', customStepId: 'open-menu', argsJson: { button: '{ask:The button that opens the menu}' } }] }] }],
        };
        const told = what ? (await call('tools/call', { name: 'propose_changes', arguments: what })).content[0].text : '';
        const text = `It starts with [a step](#step:1).\n\n${told}\n\n\`\`\`\n${JSON.stringify(parts.slice(1).map((part) => part.text))}\n\`\`\``;
        write(text);
        say({ type: 'result', is_error: false, result: text, usage: { input_tokens: 200, output_tokens: 80 } });
        return;
    }
    const byOutcome = 'outcome' in offered.find((t) => t.name === 'list_findings').inputSchema.properties;
    if (message.includes('plan')) {
        const failing = parts[0].text.split('by rule: a person')[0];
        const rules = [...new Set([...failing.matchAll(/^- (\S+) \((?:critical|serious|moderate|minor)\): /gm)].map((m) => m[1]))];
        const plan = {
            title: 'Shop plan', summary: 'Images first.',
            items: [{ id: 'item-1', title: 'Name the image', phase: 'now', why: message.includes('<app>') ? 'A new reason' : 'Everyone meets it', fix: 'Add alt', doneWhen: 'It is read', rules }],
        };
        const told = (await call('tools/call', { name: 'write_plan', arguments: plan })).content[0].text;
        write(told);
        say({ type: 'result', is_error: false, result: told, usage: { input_tokens: 200, output_tokens: 80 } });
        return;
    }
    if (message.includes('look')) {
        const id = /^(occ_[\w-]+): /m.exec(parts[0].text)[1];
        const { content } = await call('tools/call', { name: 'look_at', arguments: { ids: [id] } });
        const told = content.map((c) => (c.type === 'image' ? `${c.mimeType} of ${c.data.length > 100 ? 'some' : 'no'} size` : c.text)).join(' ');
        write(told);
        say({ type: 'result', is_error: false, result: told, usage: { input_tokens: 200, output_tokens: 80 } });
        return;
    }
    const listed = (await call('tools/call', { name: 'list_findings', arguments: byOutcome ? { outcome: 'fail' } : {} })).content[0].text;
    const id = /^- (occ_[\w-]+)/m.exec(listed)?.[1];
    const skill = tools.includes('read_skill') ? (await call('tools/call', { name: 'read_skill', arguments: { skill: 'triage' } })).content[0].text : '';
    const text = `### Start here\n\nFix [the first failure](#${id}) **now**.\n\n<img src=x onerror=alert(1)>\n\n- earlier messages: ${earlier}\n- skill: ${skill}\n- model: ${option('--model')}, effort: ${option('--effort')}`;
    write(text.slice(0, 20));
    write(text.slice(20));
    say({ type: 'result', is_error: false, result: text, usage: { input_tokens: 200, cache_creation_input_tokens: 300, cache_read_input_tokens: 1500, output_tokens: 80 } });
}
