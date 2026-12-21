'use strict';

// Which saved entries a conversation of the chat may look in
// (docs/design/saved-library-design.md §11): nothing, one project, all of
// them, or the ones picked in the Saved section. The server holds it to that.

import {createEl as el} from './a11y-ui.utils.js';
import {callJson} from './chat-calls.js';

const PICKED = 'picked';
const plural = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;

/** What the server is asked for: `chosen` is a talk's { value, ids? }, or null. */
export function scopeOf(chosen) {
    if (!chosen?.value) return null;
    if (chosen.value === PICKED) return {ids: chosen.ids};
    return chosen.value === 'all' ? {all: true} : {project: chosen.value.slice('project:'.length)};
}

export const pick = (entries) => ({value: PICKED, ids: entries.map((e) => e.id), name: entries.length === 1 ? entries[0].name : plural(entries.length)});

/** The choices there are: [{ value, text, name }], for a talk that has `chosen`. */
export function choicesOf(entries, chosen) {
    const count = Map.groupBy(entries, (e) => e.project || '');
    const projects = [...count.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, {numeric: true, sensitivity: 'base'}));
    return [
        {value: '', text: 'Nothing', name: ''},
        ...(chosen?.ids ? [{value: PICKED, text: chosen.ids.length === 1 ? `“${chosen.name}”` : `The ${chosen.name} you selected`, name: chosen.ids.length === 1 ? `“${chosen.name}”` : `${chosen.name} you selected`}] : []),
        ...projects.map((p) => ({value: `project:${p}`, text: `Project ${p} (${count.get(p).length})`, name: `project ${p}`})),
        ...(projects.length && count.has('') ? [{value: 'project:', text: `No project (${count.get('').length})`, name: 'the entries with no project'}] : []),
        {value: 'all', text: `${projects.length ? 'All projects' : 'Everything'} (${entries.length})`, name: 'everything saved'},
    ];
}

/** The control above the message. `onChoose(chosen)` hears a choice. */
export function createSavedChoice({onChoose}) {
    const select = el('select', {id: 'chat-saved'});
    const note = el('p', {className: 'chat-note', id: 'chat-saved-note'});
    const node = el('div', {className: 'chat-saved'}, [el('label', {for: 'chat-saved', textContent: 'Look in saved'}), select, note]);
    node.hidden = true;
    let entries = [];
    let chosen = null;
    let agent = '';

    function draw() {
        const choices = choicesOf(entries, chosen);
        // The project it had is gone: it stays as chosen, with nothing in it.
        if (chosen?.value && !choices.some((c) => c.value === chosen.value)) choices.push({value: chosen.value, text: `${chosen.name} (0)`, name: chosen.name});
        const key = JSON.stringify(choices);
        if (select.dataset.key !== key) {
            select.dataset.key = key;
            select.replaceChildren(...choices.map(({value, text}) => el('option', {value, textContent: text})));
        }
        select.value = chosen?.value || '';
        note.textContent = chosen?.value ? `What it reads there goes to ${agent} too.` : '';
        note.hidden = !chosen?.value;
        node.hidden = !entries.length && !chosen?.value;
    }

    select.addEventListener('change', () => {
        const {name} = choicesOf(entries, chosen).find((c) => c.value === select.value) || {};
        chosen = {...chosen, value: select.value, ...(select.value === PICKED ? {} : {name: chosen?.ids ? chosen.name : name})};
        draw();
        onChoose(chosen);
    });

    return {
        node, select,
        /** Shows a talk's choice. */
        show(next, agentName) {
            chosen = next;
            agent = agentName;
            draw();
        },
        nameOf: (of) => choicesOf(entries, of).find((c) => c.value === of?.value)?.name || '',
        async refresh() {
            const read = await callJson('/saved').catch(() => null);
            if (!read) return;
            entries = read.entries;
            draw();
        },
        get empty() { return !entries.length; },
    };
}
