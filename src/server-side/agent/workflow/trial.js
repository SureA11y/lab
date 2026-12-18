'use strict';

/**
 * Tries the workflow chat with the agent chosen in the chat settings, on this
 * computer's account: to run when the guide, a skill, the rules or the model
 * change.
 *
 *   node src/server-side/agent/workflow/trial.js [--show] [--model name] [id ...]
 */

const { eachStepOf } = require('../../../shared/workflow-edits');
const { createAgents } = require('../agents');
const { answer } = require('../chat');
const { LAB_FOLDER, readLibrary } = require('../library');
const { checkProposal } = require('../workflow-tools');
const { REQUESTS, workflowOf } = require('./trial-requests');

async function tryOne(request, { agent, model, effort }) {
    const digest = workflowOf(request);
    const started = Date.now();
    const reply = await answer({ agent, model, effort, digest, library: readLibrary(LAB_FOLDER), messages: [{ role: 'user', text: request.ask }] });
    if (!reply.ok) return { wrong: [reply.problem], reply };
    const next = reply.proposal ? checkProposal(digest, reply.proposal.edits).next : { actions: digest.actions, customSteps: digest.customSteps };
    const kinds = {};
    eachStepOf(next, (step) => { kinds[step.type] = (kinds[step.type] || 0) + 1; });
    const given = request.ask + JSON.stringify(request.workflow || '');
    const wrong = request.good({ proposal: reply.proposal, next, kinds, text: reply.text, custom: next.customSteps, given });
    if (reply.proposal?.problems.length) wrong.push(`problems left: ${reply.proposal.problems.join('; ')}`);
    return { wrong, reply, next, seconds: (Date.now() - started) / 1000 };
}

async function main(args) {
    const show = args.includes('--show');
    const at = args.indexOf('--model');
    const model = at >= 0 ? args[at + 1] : undefined;
    const ids = args.filter((arg, i) => !arg.startsWith('--') && (at < 0 || i !== at + 1));
    const chosen = createAgents().current();
    let good = 0;
    const list = REQUESTS.filter(({ id }) => !ids.length || ids.includes(id));
    for (const request of list) {
        const { wrong, reply, next, seconds } = await tryOne(request, { ...chosen, model: model ?? chosen.model });
        if (!wrong.length) good += 1;
        const { read, reused, written, steps } = reply.usage || {};
        console.log(`${wrong.length ? 'NO ' : 'yes'} ${request.id}: ${wrong.join('; ') || 'good'} (read ${read}, ${reused} reused, wrote ${written}, ${steps} steps, ${seconds?.toFixed(0)} s, skills: ${reply.skills?.join(', ') || 'none'})`);
        if (show) console.log(`\n${reply.text}\n\n${reply.proposal ? JSON.stringify({ why: reply.proposal.why, gaps: reply.proposal.gaps, next }, null, 1) : '(no proposal)'}\n`);
    }
    console.log(`${good} of ${list.length} good`);
}

if (require.main === module) main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
