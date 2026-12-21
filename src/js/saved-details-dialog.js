'use strict';

/**
 * Asks what the saved section says of an entry: its name, its project (the ones
 * already used are suggested) and a note. `onSubmit(details)` does the saving
 * while the dialog stays open: one that fails says why there, with what was
 * typed kept. Resolves with what onSubmit gave, or null when dismissed.
 * `fields` leaves some out: ['project'] to move several entries at once.
 * `over`, the name of the entry this came from, asks whether to save over it:
 * `details.over` says which.
 */
export function askSavedDetails(doc, {
    title,
    intro = '',
    warning = '',
    values = {},
    projects = [],
    fields = ['name', 'project', 'note'],
    submitLabel = 'Save',
    over = '',
    onSubmit = async (details) => details,
} = {}) {
    return new Promise((resolve) => {
        const uid = `saved-details-${Math.random().toString(36).slice(2, 9)}`;
        const returnFocus = doc.activeElement;
        const make = (tag, props = {}, children = []) => {
            const node = Object.assign(doc.createElement(tag), props);
            node.append(...children);
            return node;
        };

        const heading = make('h2', { className: 'src-dialog-title', id: `${uid}-title`, textContent: title });
        const form = make('form', { method: 'dialog', className: 'src-dialog-body report-name-form', noValidate: true });
        if (intro) form.append(make('p', { className: 'src-dialog-meta', textContent: intro }));
        if (warning) form.append(make('p', { className: 'saved-dialog-warning', textContent: warning }));

        let overChoice = null;
        if (over) {
            const option = (value, label, checked) => {
                const input = make('input', { type: 'radio', name: `${uid}-over`, value, checked });
                return { input, label: make('label', { className: 'saved-dialog-choice__option' }, [input, make('span', { textContent: label })]) };
            };
            const existing = option('over', `Save over “${over}”`, true);
            const fresh = option('new', 'Save as a new entry', false);
            overChoice = existing.input;
            form.append(make('fieldset', { className: 'saved-dialog-choice' }, [
                make('legend', { className: 'visually-hidden', textContent: 'Where to save it' }),
                existing.label, fresh.label,
            ]));
        }

        const inputs = {};
        const addField = (key, label, hint, control) => {
            control.id = `${uid}-${key}`;
            control.value = values[key] || '';
            control.autocomplete = 'off';
            inputs[key] = control;
            const parts = [make('label', { htmlFor: control.id, textContent: label }), control];
            if (hint) {
                parts.push(make('p', { className: 'src-dialog-meta', id: `${control.id}-hint`, textContent: hint }));
                control.setAttribute('aria-describedby', `${control.id}-hint`);
            }
            form.append(make('div', { className: 'saved-dialog-field' }, parts));
        };
        if (fields.includes('name')) {
            const name = make('input', { type: 'text', maxLength: 200, required: true });
            addField('name', 'Name', '', name);
        }
        if (fields.includes('project')) {
            const project = make('input', { type: 'text', maxLength: 100 });
            addField('project', 'Project (optional)', fields.includes('name') ? 'To find it later with the rest of the project.' : 'Leave it empty for no project.', project);
            const list = make('datalist', { id: `${uid}-projects` }, projects.map((p) => make('option', { value: p })));
            project.setAttribute('list', list.id);
            form.append(list);
        }
        if (fields.includes('note')) {
            addField('note', 'Note (optional)', '', make('textarea', { rows: 3, maxLength: 1000 }));
        }

        const error = make('p', { className: 'status error', id: `${uid}-error`, hidden: true });
        error.setAttribute('role', 'alert');
        const submit = make('button', { type: 'submit', textContent: submitLabel });
        const cancel = make('button', { type: 'button', className: 'secondary-button', textContent: 'Cancel' });
        form.append(error, make('div', { className: 'report-name-actions' }, [submit, cancel]));

        const dialog = make('dialog', { className: 'src-dialog report-name-dialog saved-details-dialog' }, [
            make('div', { className: 'src-dialog-header' }, [heading]),
            form,
        ]);
        dialog.setAttribute('aria-labelledby', heading.id);

        let result = null;
        let busy = false;
        const close = () => {
            if (typeof dialog.close === 'function') dialog.close();
            else {
                dialog.removeAttribute('open');
                dialog.dispatchEvent(new doc.defaultView.Event('close'));
            }
        };
        const showError = (message, field = null) => {
            error.textContent = message;
            error.hidden = false;
            if (field) {
                field.setAttribute('aria-invalid', 'true');
                field.focus();
            }
        };

        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (busy) return;
            error.hidden = true;
            inputs.name?.removeAttribute('aria-invalid');
            const details = Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value.trim()]));
            if (overChoice) details.over = overChoice.checked;
            if (inputs.name && !details.name) {
                showError('Give it a name.', inputs.name);
                return;
            }
            busy = true;
            submit.dataset.busy = 'true';
            submit.setAttribute('aria-disabled', 'true');
            try {
                result = await onSubmit(details);
                close();
            } catch (err) {
                // Left while it was being saved: whoever called says how it ended.
                if (dialog.isConnected) showError(String(err?.message || err));
            } finally {
                busy = false;
                delete submit.dataset.busy;
                submit.removeAttribute('aria-disabled');
            }
        });
        // While it saves, the dialog stays until it has saved or failed.
        dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
        cancel.addEventListener('click', () => { if (!busy) close(); });
        dialog.addEventListener('close', () => {
            dialog.remove();
            if (returnFocus && returnFocus.isConnected && typeof returnFocus.focus === 'function') returnFocus.focus();
            resolve(result);
        });

        doc.body.append(dialog);
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
        const first = overChoice || inputs[fields[0]];
        first.focus();
        if (first !== overChoice && typeof first.select === 'function') first.select();
    });
}
