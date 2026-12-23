'use strict';

/**
 * workflow-edits.js (shared)
 *
 * Changes to a workflow written down as edits (docs/design/workflow-chat-design.md):
 * the server checks them on the copy it was sent, and the page makes the same
 * ones on its own. A workflow here is { actions, customSteps, batch? }, its
 * batch { rows: [{ name, url?, vars? }], namePattern, enabled }, and `unreadable`
 * when the text in the Batch section is not a list yet.
 *
 * A step's address is its number as the editor shows it: "3", "3.2" inside it,
 * "3.elseActions.1" in another of its lists, "log-in/2" in the custom step
 * "log-in". A value someone has to give is {ask:what it is}, and a password
 * that is not sent {hidden}.
 *
 * Browser: available as globalThis.A11Y_WORKFLOW_EDITS.
 * Node:    module.exports.
 */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./url-secrets.js'));
    else root.A11Y_WORKFLOW_EDITS = factory(root.A11Y_URL_SECRETS);
}(typeof globalThis !== 'undefined' ? globalThis : this, function (urlSecrets) {

    const LISTS = ['preActions', 'iterSetupActions', 'actions', 'elseActions', 'cases', 'defaultActions', 'slots'];
    const { HIDDEN, SECRET_NAME } = urlSecrets;
    const ASKED = /\{ask:([^{}]+)\}/g;
    const READ = /\{var:([A-Za-z_][\w-]*)(?:\.([\w-]+))?[\w.-]*\}/g;

    const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const text = (v) => (typeof v === 'string' ? v.trim() : '');
    const copy = (v) => JSON.parse(JSON.stringify(v ?? null));
    const calledId = (step) => text(step.customStepId) || text(step.id);

    /** Calls visit(step, address, list) for each step, at any depth, in order. */
    function eachStep(list, visit, prefix = '') {
        (Array.isArray(list) ? list : []).forEach((step, i) => {
            if (!isObject(step)) return;
            const address = `${prefix}${i + 1}`;
            visit(step, address, list);
            for (const name of LISTS) eachStep(step[name], visit, `${address}.${name === 'actions' ? '' : `${name}.`}`);
        });
    }

    /** The same for the workflow's steps and then each custom step's. */
    function eachStepOf(workflow, visit) {
        eachStep(workflow.actions, visit);
        for (const custom of workflow.customSteps) eachStep(custom.actions, visit, `${custom.id}/`);
    }

    function listAt(workflow, address) {
        const slash = address.lastIndexOf('/');
        const id = slash >= 0 ? address.slice(0, slash) : '';
        const custom = id ? workflow.customSteps.find((c) => c.id === id) : null;
        if (id && !custom) throw new Error(`There is no custom step "${id}"`);
        if (custom) custom.actions ??= [];
        return { list: custom ? custom.actions : workflow.actions, parts: address.slice(slash + 1).split('.').filter(Boolean) };
    }

    /** -> { step, list } */
    function stepAt(workflow, address) {
        let { list, parts } = listAt(workflow, String(address));
        let step = null;
        for (const part of parts) {
            if (/^\d+$/.test(part)) {
                const within = step ? step.actions : list;
                // After a list's name the number is a place in it.
                const from = step && step.named ? step.named : within;
                list = from;
                const found = Array.isArray(from) ? from[Number(part) - 1] : null;
                if (!isObject(found)) throw new Error(`There is no step "${address}"`);
                step = { of: found, actions: found.actions };
            } else if (step && LISTS.includes(part)) {
                step = { ...step, named: step.of[part] || [] };
            } else {
                throw new Error(`"${address}" is not a step's number`);
            }
        }
        if (!step || step.named) throw new Error(`"${address}" is not a step's number`);
        return { step: step.of, list };
    }

    /** The list `into` names, made when the step has none: "" the workflow, "log-in" a custom step, "3" the steps in step 3. */
    function listInto(workflow, into, name = 'actions') {
        const address = String(into ?? '');
        if (!address) return workflow.actions;
        const custom = workflow.customSteps.find((c) => c.id === address);
        if (custom) return (custom.actions ??= []);
        if (!LISTS.includes(name)) throw new Error(`"${name}" is not a list of steps: one of ${LISTS.join(', ')}`);
        return (stepAt(workflow, address).step[name] ??= []);
    }

    const stepsOf = (edit) => {
        const steps = Array.isArray(edit.steps) ? edit.steps : [];
        if (!steps.length || !steps.every((s) => isObject(s) && text(s.type))) throw new Error(`"${edit.do}" needs "steps", a list of steps with their "type"`);
        return copy(steps);
    };

    /** Where an edit puts steps: a function to call once every address has been read. */
    function placeFor(workflow, edit) {
        for (const side of ['before', 'after']) {
            if (edit[side] === undefined) continue;
            const { step, list } = stepAt(workflow, edit[side]);
            return (steps) => list.splice(list.indexOf(step) + (side === 'after' ? 1 : 0), 0, ...steps);
        }
        const list = listInto(workflow, edit.into, edit.list);
        return (steps) => { if (edit.at === 'start') list.unshift(...steps); else list.push(...steps); };
    }

    const DO = {
        insert(workflow, edit) {
            const place = placeFor(workflow, edit);
            const steps = stepsOf(edit);
            return () => place(steps);
        },
        replace(workflow, edit) {
            const { step, list } = stepAt(workflow, edit.step);
            const steps = stepsOf(edit);
            return () => list.splice(list.indexOf(step), 1, ...steps);
        },
        set(workflow, edit) {
            const { step } = stepAt(workflow, edit.step);
            if (!isObject(edit.fields)) throw new Error('"set" needs "fields", an object');
            return () => {
                for (const [name, value] of Object.entries(copy(edit.fields))) {
                    if (value === null) delete step[name];
                    else step[name] = value;
                }
            };
        },
        remove(workflow, edit) {
            const { step, list } = stepAt(workflow, edit.step);
            return () => list.splice(list.indexOf(step), 1);
        },
        move(workflow, edit) {
            const { step, list } = stepAt(workflow, edit.step);
            const place = placeFor(workflow, edit);
            let around = false;
            const target = edit.before ?? edit.after ?? edit.into;
            eachStep([step], (inner) => { try { if (stepAt(workflow, target).step === inner) around = true; } catch { /* a list, not a step */ } });
            if (around) throw new Error(`Step "${edit.step}" cannot be moved to a place inside or beside itself`);
            return () => { list.splice(list.indexOf(step), 1); place([step]); };
        },
    };

    const rowsGiven = (rows, name) => {
        if (!Array.isArray(rows) || !rows.every(isObject)) throw new Error(`Batch: "${name}" needs a list of rows, each { name, url?, vars? }`);
        return copy(rows);
    };

    /** The batch with its edit made. Row numbers are the ones the rows have now. */
    function applyBatchEdit(batch, edit) {
        const next = { rows: [], namePattern: '', enabled: false, ...copy(batch) };
        const had = next.rows.length;
        const each = ['setRows', 'removeRows', 'addRows'].filter((name) => edit[name]?.length);
        if (each.length && edit.rows !== undefined) throw new Error(`Batch: give "rows", which replaces them all, or ${each.map((name) => `"${name}"`).join(', ')}, not both`);
        if (each.length && next.unreadable) throw new Error('Batch: the text in the Batch section is not a list of rows, so give all of them in "rows"');
        const rowAt = (number) => {
            const row = next.rows[Number(number) - 1];
            if (!row) throw new Error(`Batch: there is no row ${number}`);
            return row;
        };
        if (edit.rows !== undefined) {
            next.rows = rowsGiven(edit.rows, 'rows');
            delete next.unreadable;
        }
        const removed = new Set((edit.removeRows || []).map(rowAt));
        for (const { row: number, vars, ...fields } of edit.setRows || []) {
            const row = rowAt(number);
            for (const [name, value] of Object.entries(fields)) {
                if (value === null) delete row[name];
                else row[name] = value;
            }
            if (vars === undefined) continue;
            if (!isObject(vars)) throw new Error(`Batch: "vars" of row ${number} must be { name: value }`);
            const own = isObject(row.vars) ? row.vars : {};
            for (const [name, value] of Object.entries(copy(vars))) {
                if (value === null) delete own[name];
                // One it was not given stays as it is.
                else if (value !== HIDDEN || !(name in own)) own[name] = value;
            }
            if (Object.keys(own).length) row.vars = own;
            else delete row.vars;
        }
        next.rows = next.rows.filter((row) => !removed.has(row));
        if (edit.addRows) next.rows.push(...rowsGiven(edit.addRows, 'addRows'));
        if (edit.namePattern !== undefined) next.namePattern = text(edit.namePattern);
        // As in the Batch section: rows in an empty one turn it on.
        if (typeof edit.enabled === 'boolean') next.enabled = edit.enabled;
        else if (!next.unreadable && !next.rows.length) next.enabled = false;
        else if (!had && next.rows.length) next.enabled = true;
        return next;
    }

    const partsOf = (workflow) => ({ actions: copy(workflow.actions) || [], customSteps: copy(workflow.customSteps) || [], ...(workflow.batch ? { batch: copy(workflow.batch) } : {}) });

    /** The variables the rows of a batch set. */
    const batchVars = (batch) => [...new Set((batch?.rows || []).flatMap((row) => (isObject(row?.vars) ? Object.keys(row.vars) : [])))];

    /**
     * The workflow with the edits made, the one given left as it was. Every
     * address is read before any change, so all of them are the numbers the
     * steps have now. Throws, saying which, when an edit cannot be made.
     * `edits`: { customSteps: [{ id, name?, inputs?, slots?, actions? }],
     * removeCustomSteps: [id], steps: [{ do, ... }], batch: { rows? | setRows?:
     * [{ row, name?, url?, vars? }], removeRows?: [number], addRows?,
     * namePattern?, enabled? } }
     */
    function applyEdits(workflow, edits) {
        const next = partsOf(workflow);
        const changes = (edits.steps || []).map((edit, i) => {
            try {
                if (!DO[edit?.do]) throw new Error(`"do" must be one of ${Object.keys(DO).join(', ')}`);
                return DO[edit.do](next, edit);
            } catch (error) {
                throw new Error(`Edit ${i + 1}: ${error.message}`);
            }
        });
        changes.forEach((change) => change());
        for (const given of edits.customSteps || []) {
            const id = text(given?.id);
            if (!id) throw new Error('A custom step needs an "id"');
            const found = next.customSteps.find((c) => c.id === id);
            if (found) Object.assign(found, copy(given));
            else next.customSteps.push({ name: id, inputs: [], actions: [], ...copy(given) });
        }
        for (const id of edits.removeCustomSteps || []) {
            if (!next.customSteps.some((c) => c.id === id)) throw new Error(`There is no custom step "${id}" to remove`);
            next.customSteps = next.customSteps.filter((c) => c.id !== id);
        }
        if (edits.batch) next.batch = applyBatchEdit(next.batch, edits.batch);
        return next;
    }

    /** `value` with each text in it as `change` gives it. */
    function mapTexts(value, change) {
        if (typeof value === 'string') return change(value);
        if (Array.isArray(value)) return value.map((v) => mapTexts(v, change));
        if (!isObject(value)) return value;
        return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, mapTexts(v, change)]));
    }

    /** What is asked for in `value`, each once, in order. */
    function gapsIn(value) {
        const found = new Set();
        mapTexts(value, (s) => { for (const [, question] of s.matchAll(ASKED)) found.add(question.trim()); return s; });
        return [...found];
    }

    /** `answers`: { question: value }. One left out, or empty, stays asked for. */
    const fillGaps = (value, answers) => mapTexts(value, (s) => s.replace(ASKED, (token, question) => answers[question.trim()] || token));

    const argsOf = (step) => {
        if (isObject(step.argsJson)) return step.argsJson;
        try { const args = JSON.parse(step.argsJson); return isObject(args) ? args : null; } catch { return null; }
    };

    /** The variables a password passes through, from the field that types it back to where it is written. */
    function secretNames(workflow) {
        const names = new Set();
        const readIn = (value) => mapTexts(value, (s) => { for (const [, name, item] of s.matchAll(READ)) names.add(name === 'item' && item ? `item.${item}` : name); return s; });
        let size;
        do {
            size = names.size;
            eachStepOf(workflow, (step) => {
                for (const key of maskedFields(step)) readIn(step[key]);
                mapTexts(step, (s) => { urlSecrets.secretReads(s).forEach(readIn); return s; });
                if (step.type === 'setVar' && names.has(text(step.key))) readIn(step.value);
                for (const [name, value] of Object.entries((step.type === 'runCustomStep' && argsOf(step)) || {})) if (names.has(name)) readIn(value);
            });
        } while (names.size > size);
        return names;
    }

    function maskedFields(step) {
        const marked = Object.keys(step).filter((key) => key.endsWith('Masked') && step[key] === true).map((key) => key.slice(0, -'Masked'.length));
        if (step.type === 'setPassword') marked.push('value');
        if (SECRET_NAME.test(text(step.selector))) marked.push('text', 'value');
        return [...new Set(marked)].filter((key) => key in step || marked.includes(key) && step[`${key}Masked`]);
    }

    // Text that only names a variable says no secret.
    const tells = (value) => value !== undefined && value !== null && value !== '' && !isObject(value) && !!String(value).replace(READ, '').trim();

    // A sign-in token, by its look: a row's variable can have any name.
    const looksSecret = (value) => typeof value === 'string' && urlSecrets.scrub(value) !== urlSecrets.hideInUrls(value);

    /** Calls visit(value, write, place) for each place a password is written in: `place` is its step or its batch row, and none for a custom step's input. */
    function eachSecret(workflow, visit) {
        const names = secretNames(workflow);
        const secret = (name) => names.has(name) || SECRET_NAME.test(name);
        eachStepOf(workflow, (step) => {
            for (const key of maskedFields(step)) visit(step[key], (v) => { step[key] = v; }, step);
            if (step.type === 'setVar' && secret(text(step.key))) visit(step.value, (v) => { step.value = v; }, step);
            const args = step.type === 'runCustomStep' ? argsOf(step) : null;
            for (const name of Object.keys(args || {}).filter(secret)) {
                visit(args[name], (v) => { args[name] = v; step.argsJson = typeof step.argsJson === 'string' ? JSON.stringify(args) : args; }, step);
            }
            if (step.type === 'repeat' && text(step.itemsText)) {
                const keys = [...step.itemsText.matchAll(/["']?([\w$]+)["']?\s*:/g)].map((m) => m[1]);
                const hides = step.itemsText === HIDDEN || keys.some((key) => names.has(`item.${key}`) || SECRET_NAME.test(key)) || names.has('value');
                if (hides) visit(step.itemsText, (v) => { step.itemsText = v; }, step);
            }
        });
        for (const custom of workflow.customSteps) {
            for (const input of Array.isArray(custom.inputs) ? custom.inputs : []) {
                if (isObject(input) && secret(text(input.name))) visit(input.default, (v) => { input.default = v; });
            }
        }
        for (const row of workflow.batch?.rows || []) {
            const within = (values, top) => {
                for (const [name, value] of Object.entries(values)) {
                    if (isObject(value) || Array.isArray(value)) within(value, false);
                    else if (secret(name) || !(top && (name === 'name' || name === 'url')) && looksSecret(value)) visit(value, (v) => { values[name] = v; }, row);
                }
            };
            if (isObject(row)) within(row, true);
        }
    }

    /** A copy to send: each password as {hidden}, the ones in addresses too. */
    function hideSecrets(workflow) {
        const out = partsOf(workflow);
        eachSecret(out, (value, write) => { if (tells(value)) write(HIDDEN); });
        return mapTexts(out, urlSecrets.hideInUrls);
    }

    /** The secrets of the workflow, to hide wherever else they show. */
    function secretsOf(workflow) {
        const out = [];
        const own = partsOf(workflow);
        eachSecret(own, (value) => { if (tells(value)) out.push(value); });
        mapTexts([own, workflow.url], (s) => urlSecrets.mapSecrets(s, (value) => { out.push(value); return value; }));
        return out;
    }

    const SITE = /(https?:)[\\/]*([^\s\\/?#"'<>]*)|[\\/]{2,}([^\s\\/?#"'<>]+)/gi;
    const NAMED_SITE = /^\s*https?:\/\/[^\s\\/?#{}]+(?:[/?#]|$)/i;
    const OWN_PATH = /^\/(?![\\/])\S*$/;

    /** The sites a workflow names, and the addresses that do not say theirs. */
    function sitesOf(workflow) {
        const all = { actions: workflow.actions || [], customSteps: workflow.customSteps || [], batch: workflow.batch };
        const sites = new Set();
        const unclear = new Set();
        eachStepOf(all, (step) => {
            if (step.type === 'navigate' && text(step.url) && !NAMED_SITE.test(step.url) && !OWN_PATH.test(step.url.trim())) unclear.add(step.url.trim());
        });
        mapTexts([all, workflow.url], (s) => {
            for (const [, scheme = '', host, bare] of s.matchAll(SITE)) sites.add(`${scheme}//${(host ?? bare).split('@').pop()}`.toLowerCase());
            // With a variable for its site, an address can go wherever a text names one.
            if (unclear.size) for (const [name] of s.matchAll(/[\w-]+(?:\.[\w-]+)+/g)) sites.add(name.toLowerCase());
            return s;
        });
        return [...sites, ...unclear];
    }

    function newSites(before, after) {
        const had = new Set(sitesOf(before));
        return sitesOf(after).filter((site) => !had.has(site));
    }

    const ONLY_TITLES = new Set(['alias', 'label']);

    const siteOf = (url) => { try { return new URL(url).origin; } catch { return text(url); } };

    /** The steps the edits move or change, what is inside the ones that move, and the batch rows they send to another site. */
    function touchedSteps(workflow, edits) {
        const touched = new Set();
        for (const edit of edits.steps || []) {
            if (edit.do === 'move') eachStep([stepAt(workflow, edit.step).step], (step) => touched.add(step));
            if (edit.do === 'set' && Object.keys(edit.fields || {}).some((name) => !ONLY_TITLES.has(name))) touched.add(stepAt(workflow, edit.step).step);
        }
        for (const { row: number, url } of edits.batch?.setRows || []) {
            const row = workflow.batch?.rows[Number(number) - 1];
            if (row && url !== undefined && siteOf(url || workflow.url) !== siteOf(row.url || workflow.url)) touched.add(row);
        }
        return touched;
    }

    /**
     * The edits made on the workflow with its passwords: { next, sites, left, leftInRows }.
     * A password stays only in a step they leave alone, and none does when they
     * bring `sites` the workflow did not have: page text can steer a proposal,
     * and it could type one elsewhere. `left` is how many have to be typed,
     * `leftInRows` of them in batch rows. `original` is { actions, customSteps, batch?, url }.
     */
    function applyProposal(original, edits) {
        const work = { ...partsOf(original), url: original.url };
        const sites = newSites(original, { ...applyEdits(work, edits), url: original.url });
        const touched = touchedSteps(work, edits);
        const variables = new Set();
        // Before the edits, which can take away what tells that a variable holds one.
        eachSecret(work, (value, write, step) => {
            if (isObject(value)) variables.add(value.$env);
            if (sites.length ? tells(value) || isObject(value) && '$env' in value : touched.has(step) && tells(value)) write(HIDDEN);
        });
        const made = applyEdits(work, edits);
        let left = 0;
        let leftInRows = 0;
        const empty = (inRow) => { left += 1; if (inRow) leftInRows += 1; return ''; };
        const rows = new Set(made.batch?.rows);
        eachSecret(made, (value, write, place) => { if (value === HIDDEN || sites.length && isObject(value) && variables.has(value.$env)) write(empty(rows.has(place))); });
        const texts = [];
        mapTexts([original.actions, original.customSteps, original.batch, original.url], (s) => { texts.push(s); return s; });
        const restore = urlSecrets.urlRestorer(texts);
        // A call's inputs can be one text, with the hidden ones quoted in it.
        const whole = (inRow) => (s) => (s === HIDDEN ? empty(inRow) : restore(s.replaceAll(`"${HIDDEN}"`, () => `"${empty(inRow)}"`)));
        const { batch, ...steps } = made;
        const next = { ...mapTexts(steps, whole(false)), ...(batch ? { batch: mapTexts(batch, whole(true)) } : {}) };
        return { next, sites, left, leftInRows };
    }

    const MAIN = ['labelText', 'selector', 'targetSelector', 'url', 'key', 'var', 'preset', 'slot', 'urlIncludes', 'selectorExists', 'itemsText', 'repetitions', 'value', 'text', 'ms', 'context'];
    const short = (value, max = 80) => { const line = String(value).trim().replace(/\s*\n\s*/g, ', ').replace(/\s+/g, ' '); return line.length > max ? `${line.slice(0, max)}…` : line; };

    /** A step on one line: its kind, its title and what it works on. `labelOf(type)` is the kind's name. */
    function describeStep(step, labelOf = (type) => type) {
        const title = text(step.alias) || text(step.label);
        const main = step.type === 'runCustomStep' ? calledId(step) : MAIN.map((key) => step[key]).find((v) => v !== undefined && v !== null && v !== '' && !isObject(v));
        const args = step.type === 'runCustomStep' ? Object.entries(argsOf(step) || {}).map(([name, v]) => `${name}: ${short(isObject(v) ? JSON.stringify(v) : v, 60)}`).join(', ') : '';
        return [
            labelOf(step.type) || step.type, title && ` "${short(title)}"`,
            main !== undefined && main !== '' && ` ${short(main)}`, args && ` (${args})`, step.disabled === true && ' [off]',
        ].filter(Boolean).join('');
    }

    /** The step's own fields, without the steps inside it. */
    const ownFields = (step) => JSON.stringify(Object.fromEntries(Object.entries(step).filter(([key, value]) => !(LISTS.includes(key) && Array.isArray(value))).sort(([a], [b]) => (a < b ? -1 : 1))));

    /** The address in `now` of the step that was at `address` in `before`, or null when it has changed or gone. */
    function sameStep(before, address, now) {
        let wanted;
        try { wanted = ownFields(stepAt(before, address).step); } catch { return null; }
        const found = [];
        eachStepOf(now, (step, at) => { if (ownFields(step) === wanted) found.push(at); });
        return found.includes(address) ? address : found[0] ?? null;
    }

    /** The address in `after` of the first step that `before` does not have, or null. */
    function firstNewStep(before, after) {
        const had = new Map();
        eachStepOf(before, (step) => { const key = ownFields(step); had.set(key, (had.get(key) || 0) + 1); });
        let first = null;
        eachStepOf(after, (step, at) => {
            const left = had.get(ownFields(step)) || 0;
            if (left) had.set(ownFields(step), left - 1);
            else first ??= at;
        });
        return first;
    }

    const shownText = (value) => short(value === null ? '(nothing)' : isObject(value) || Array.isArray(value) ? JSON.stringify(value) : value === '' ? '(empty)' : value, 120);

    const rowText = (row) => [short(row?.name || '(no name)'), row?.url && short(row.url, 120), ...Object.entries(isObject(row?.vars) ? row.vars : {}).map(([name, value]) => `${name}: ${shownText(value)}`)].filter(Boolean).join(', ');

    function describeBatchEdit(batch, edit) {
        const rows = batch?.rows || [];
        const count = (n) => `${n} batch row${n === 1 ? '' : 's'}`;
        const at = (number) => `batch row ${number}${rows[number - 1]?.name ? `, "${short(rows[number - 1].name)}"` : ''}`;
        const list = (given) => given.map((row) => ({ depth: 0, text: rowText(row) }));
        const out = [];
        if (edit.rows) out.push({ text: !edit.rows.length ? 'Remove all the batch rows' : rows.length || batch?.unreadable ? `Replace the batch rows with ${edit.rows.length}` : `Add ${count(edit.rows.length)}`, steps: list(edit.rows) });
        for (const { row, vars, ...fields } of edit.setRows || []) {
            out.push({ text: `Change ${at(row)}`, steps: [...Object.entries(fields), ...Object.entries(vars || {})].map(([name, value]) => ({ depth: 0, text: `${name}: ${shownText(value)}` })) });
        }
        for (const number of edit.removeRows || []) out.push({ text: `Remove ${at(number)}`, steps: [] });
        if (edit.addRows?.length) out.push({ text: `Add ${count(edit.addRows.length)}`, steps: list(edit.addRows) });
        if (edit.namePattern !== undefined) out.push({ text: text(edit.namePattern) ? `Name each run of the batch ${short(edit.namePattern)}` : 'Name each run of the batch as its row', steps: [] });
        const { enabled } = applyBatchEdit(batch, edit);
        if (enabled !== !!batch?.enabled) out.push({ text: enabled ? 'Turn the batch on: Run then runs the workflow once for each row' : 'Turn the batch off: Run then runs the workflow once', steps: [] });
        return out;
    }

    /** What the edits do, in words: [{ text, steps: [{ depth, text }] }], on the workflow they were written for. */
    function describeEdits(workflow, edits, labelOf) {
        const tree = (list) => {
            const out = [];
            eachStep(list, (step, address) => {
                const held = /\.([a-z]\w*)\.\d+$/i.exec(address)?.[1];
                out.push({ depth: address.split('.').filter((part) => /^\d+$/.test(part)).length - 1, text: `${held === 'elseActions' ? 'Otherwise: ' : ''}${describeStep(step, labelOf)}` });
            });
            return out;
        };
        const at = (address) => { try { return `${address}, ${describeStep(stepAt(workflow, address).step, labelOf)}`; } catch { return address; } };
        const inside = (edit) => {
            const custom = workflow.customSteps.find((c) => c.id === edit.into);
            return !edit.into ? 'the workflow' : custom ? `the custom step ${custom.name || custom.id}` : `step ${at(edit.into)}`;
        };
        const place = (edit) => (edit.before !== undefined ? `before step ${at(edit.before)}` : edit.after !== undefined ? `after step ${at(edit.after)}`
            : `at the ${edit.at === 'start' ? 'start' : 'end'} of ${inside(edit)}${edit.list === 'elseActions' ? ', under Otherwise' : ''}`);
        const inputNames = (custom) => (custom.inputs || []).map((input) => (typeof input === 'string' ? input : input.label || input.name)).join(', ');
        const out = [];
        for (const custom of edits.customSteps || []) {
            const existing = workflow.customSteps.find((c) => c.id === custom.id);
            const inputs = custom.inputs ? `. Inputs: ${inputNames(custom) || 'none'}` : '';
            out.push({ text: `${existing ? 'Change the' : 'New'} custom step ${custom.name || existing?.name || custom.id}${inputs}`, steps: tree(custom.actions) });
        }
        for (const id of edits.removeCustomSteps || []) out.push({ text: `Remove the custom step ${workflow.customSteps.find((c) => c.id === id)?.name || id}`, steps: [] });
        for (const edit of edits.steps || []) {
            if (edit.do === 'insert') out.push({ text: `Add ${place(edit)}`, steps: tree(edit.steps) });
            else if (edit.do === 'replace') out.push({ text: `Replace step ${at(edit.step)}, with`, steps: tree(edit.steps) });
            else if (edit.do === 'remove') out.push({ text: `Remove step ${at(edit.step)}`, steps: [] });
            else if (edit.do === 'move') out.push({ text: `Move step ${at(edit.step)}, ${place(edit)}`, steps: [] });
            else if (edit.do === 'set') out.push({ text: `Change step ${at(edit.step)}`, steps: Object.entries(edit.fields || {}).map(([name, value]) => ({ depth: 0, text: `${name}: ${shownText(value)}` })) });
        }
        if (edits.batch) out.push(...describeBatchEdit(workflow.batch, edits.batch));
        return out;
    }

    return { batchVars, sameStep, firstNewStep, describeEdits, HIDDEN, LISTS, eachStep, eachStepOf, stepAt, applyEdits, gapsIn, fillGaps, hideSecrets, applyProposal, secretsOf, describeStep, argsOf };
}));
