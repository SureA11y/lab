'use strict';

/**
 * "From saved…": picks what a loader takes from the saved section instead of the
 * disk (docs/design/saved-library-design.md §7). It lists only the entries
 * `fits` keeps, to search and to filter by project; `multiple` ticks several.
 * `runs` lists a batch's runs to pick on their own, and `whole` lets the batch
 * itself be picked. `check(picks)` gives why they cannot go together, or null.
 * Resolves with `[{ entry, run }]`, in the order listed, or
 * null when dismissed.
 */

import {el, formatWhen} from './run-queue-panel.js';
import {KIND_LABELS, whenOf} from './saved-panel.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function pickSaved(doc, {
    title,
    fits = () => true,
    multiple = false,
    runs = false,
    whole = true,
    submitLabel = 'Load',
    check = () => null,
    nothing = 'Nothing saved fits here yet.',
    request,
    searchDelayMs = 200,
} = {}) {
    return new Promise((resolve) => {
        const uid = `saved-pick-${Math.random().toString(36).slice(2, 9)}`;
        const returnFocus = doc.activeElement;
        const close = () => {
            if (typeof dialog.close === 'function') dialog.close();
            else {
                dialog.removeAttribute('open');
                dialog.dispatchEvent(new doc.defaultView.Event('close'));
            }
        };

        const search = el(doc, 'input', {type: 'search', id: `${uid}-search`, autocomplete: 'off', placeholder: 'Name, project, note or page address'});
        const project = el(doc, 'select', {id: `${uid}-project`}, [el(doc, 'option', {value: '', text: 'All projects'})]);
        const filters = el(doc, 'div', {className: 'saved-filters', hidden: true}, [
            el(doc, 'div', {className: 'saved-filter saved-filter--search'}, [el(doc, 'label', {for: search.id, text: 'Search'}), search]),
            el(doc, 'div', {className: 'saved-filter'}, [el(doc, 'label', {for: project.id, text: 'Project'}), project]),
        ]);
        const status = el(doc, 'p', {className: 'status', role: 'status', text: 'Reading what is saved…'});
        const list = el(doc, 'ul', {className: 'saved-pick__list', 'aria-label': 'Saved entries'});
        const submit = el(doc, 'button', {type: 'submit', 'aria-disabled': 'true', text: submitLabel});
        const cancel = el(doc, 'button', {type: 'button', className: 'secondary-button', text: 'Cancel'});
        const form = el(doc, 'form', {method: 'dialog', className: 'src-dialog-body saved-pick__form'}, [
            filters, status, list, el(doc, 'div', {className: 'report-name-actions'}, [submit, cancel]),
        ]);
        const dialog = el(doc, 'dialog', {className: 'src-dialog saved-pick', 'aria-labelledby': `${uid}-title`}, [
            el(doc, 'div', {className: 'src-dialog-header'}, [el(doc, 'h2', {className: 'src-dialog-title', id: `${uid}-title`, text: title})]),
            form,
        ]);

        let entries = [];
        let matches = null;
        let searchSeq = 0;
        let timer = null;
        const picked = new Map(); // key -> { entry, run }
        const opened = new Map(); // batch id -> its runs, or an error's text
        const keyOf = (entry, run = null) => (run ? `${entry.id}:${run.id}` : entry.id);

        const shown = () => entries.filter((e) => (!matches || matches.has(e.id)) && (!project.value || `is:${e.project}` === project.value));

        function option(entry, run = null) {
            const key = keyOf(entry, run);
            const input = el(doc, 'input', {type: multiple ? 'checkbox' : 'radio', name: `${uid}-pick`, value: key, 'data-pick': key});
            input.checked = picked.has(key);
            input.addEventListener('change', () => {
                if (!multiple) picked.clear();
                if (input.checked) picked.set(key, {entry, run});
                else picked.delete(key);
                sayPicked();
            });
            const about = run
                ? [formatWhen(run.finishedAt || run.startedAt), run.url]
                : [KIND_LABELS[entry.kind] + (entry.kind === 'batch' ? ` of ${plural(entry.summary?.runs || 0, 'run')}` : ''), entry.project, formatWhen(whenOf(entry))];
            return el(doc, 'label', {className: 'saved-pick__option'}, [
                input,
                el(doc, 'span', {}, [
                    el(doc, 'span', {className: 'saved-name', text: run ? run.name : entry.name}),
                    el(doc, 'span', {className: 'queue-note', text: about.filter(Boolean).join(' · ')}),
                ]),
            ]);
        }

        function item(entry) {
            if (entry.kind !== 'batch' || !runs) return el(doc, 'li', {}, option(entry));
            const open = opened.get(entry.id);
            const toggle = el(doc, 'button', {type: 'button', className: 'link-button', 'aria-expanded': open ? 'true' : 'false', 'data-runs-of': entry.id}, [
                open ? 'Hide runs' : 'Show runs', el(doc, 'span', {className: 'visually-hidden', text: ` of ${entry.name}`}),
            ]);
            const head = whole ? option(entry) : el(doc, 'div', {className: 'saved-pick__option'}, el(doc, 'span', {}, [
                el(doc, 'span', {className: 'saved-name', text: entry.name}),
                el(doc, 'span', {className: 'queue-note', text: [`Batch of ${plural(entry.summary?.runs || 0, 'run')}`, entry.project, formatWhen(whenOf(entry))].filter(Boolean).join(' · ')}),
            ]));
            return el(doc, 'li', {}, [
                head,
                toggle,
                typeof open === 'string' ? el(doc, 'p', {className: 'queue-note', text: open}) : null,
                Array.isArray(open) ? el(doc, 'ul', {className: 'saved-pick__runs'}, open.map((run) => el(doc, 'li', {}, option(entry, run)))) : null,
            ]);
        }

        function sayPicked(lead = '') {
            submit.setAttribute('aria-disabled', picked.size ? 'false' : 'true');
            status.className = 'status';
            const count = shown().length;
            status.textContent = [lead, multiple && picked.size ? `${picked.size} selected.` : lead ? '' : count ? `${plural(count, 'entry', 'entries')}.` : 'Nothing matches.'].filter(Boolean).join(' ');
        }

        function draw() {
            const visible = shown();
            // What a filter hides is not picked.
            const ids = new Set(visible.map((e) => e.id));
            for (const [key, pick] of picked) if (!ids.has(pick.entry.id)) picked.delete(key);
            list.replaceChildren(...visible.map(item));
            sayPicked();
        }

        list.addEventListener('click', async (event) => {
            const toggle = event.target.closest('[data-runs-of]');
            if (!toggle) return;
            const id = toggle.getAttribute('data-runs-of');
            if (opened.has(id)) {
                opened.delete(id);
                for (const [key, pick] of picked) if (pick.run && pick.entry.id === id) picked.delete(key);
            } else {
                try {
                    const {runs: found} = await request(`/saved/entries/${encodeURIComponent(id)}/runs`);
                    opened.set(id, found.filter((r) => r.file));
                } catch (err) {
                    opened.set(id, `Its runs could not be read: ${err?.message || err}`);
                }
            }
            if (!dialog.isConnected) return;
            draw();
            list.querySelector(`[data-runs-of="${CSS.escape(id)}"]`)?.focus();
        });
        project.addEventListener('change', draw);
        search.addEventListener('input', () => {
            clearTimeout(timer);
            timer = setTimeout(async () => {
                searchSeq += 1;
                const seq = searchSeq;
                const query = search.value.trim();
                try {
                    const found = query ? new Set((await request(`/saved/search?q=${encodeURIComponent(query)}`)).ids) : null;
                    if (seq !== searchSeq || !dialog.isConnected) return;
                    matches = found;
                    draw();
                } catch (err) {
                    status.className = 'status error';
                    status.textContent = `Could not search: ${err?.message || err}`;
                }
            }, searchDelayMs);
        });

        let result = null;
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            if (!picked.size) {
                if (entries.length) sayPicked('Select an entry first.');
                return;
            }
            const order = [...list.querySelectorAll('[data-pick]')].map((input) => input.getAttribute('data-pick'));
            const picks = order.filter((key) => picked.has(key)).map((key) => picked.get(key));
            const problem = check(picks);
            if (problem) {
                status.className = 'status error';
                status.textContent = problem;
                return;
            }
            result = picks;
            close();
        });
        cancel.addEventListener('click', close);
        dialog.addEventListener('close', () => {
            clearTimeout(timer);
            dialog.remove();
            if (returnFocus?.isConnected) returnFocus.focus();
            resolve(result);
        });

        doc.body.append(dialog);
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
        cancel.focus();

        request('/saved').then((data) => {
            if (!dialog.isConnected) return;
            entries = data.entries.filter(fits);
            if (!entries.length) {
                status.textContent = nothing;
                return;
            }
            const names = [...new Set(entries.map((e) => e.project).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, {numeric: true, sensitivity: 'base'}));
            project.append(...names.map((name) => el(doc, 'option', {value: `is:${name}`, text: name})));
            filters.hidden = false;
            draw();
            if (doc.activeElement === cancel) search.focus();
        }, (err) => {
            status.className = 'status error';
            status.textContent = `Could not read what is saved: ${err?.message || err}`;
        });
    });
}
