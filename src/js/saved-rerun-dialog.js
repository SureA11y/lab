'use strict';

/**
 * Asks how to run a saved entry again: 'run' as it was saved, 'edit' to change
 * its workflow first, or null when dismissed. `blocked` says why it cannot run
 * now; editing is still offered.
 */
export function askHowToRerun(doc, {entry, blocked = null} = {}) {
    return new Promise((resolve) => {
        const uid = `rerun-${Math.random().toString(36).slice(2, 9)}`;
        const returnFocus = doc.activeElement;
        const make = (tag, props = {}, children = []) => {
            const node = Object.assign(doc.createElement(tag), props);
            node.append(...children);
            return node;
        };
        const workflow = entry.kind === 'workflow';
        const count = entry.kind === 'batch' ? (entry.summary?.runs || 0) + (entry.summary?.withoutResult || 0) : (entry.summary?.rows || 0);
        const what = count > 1 ? `Its ${count} runs go` : 'It goes';

        const text = make('p', {
            id: `${uid}-text`,
            textContent: `${what} to the queue with the workflow as it was saved.${workflow ? '' : ' The result is a new one: this one stays as it is.'}`,
        });
        const why = blocked ? make('p', {id: `${uid}-why`, className: 'saved-dialog-warning', textContent: blocked}) : null;
        const run = make('button', {type: 'button', textContent: 'Run now'});
        const edit = make('button', {type: 'button', className: 'secondary-button', textContent: 'Edit it first'});
        const cancel = make('button', {type: 'button', className: 'secondary-button', textContent: 'Cancel'});
        if (why) {
            run.setAttribute('aria-disabled', 'true');
            run.setAttribute('aria-describedby', why.id);
        }
        const dialog = make('dialog', {className: 'src-dialog report-name-dialog saved-rerun-dialog'}, [
            make('div', {className: 'src-dialog-header'}, [
                make('h2', {className: 'src-dialog-title', id: `${uid}-title`, textContent: `Run “${entry.name}”${workflow ? '' : ' again'}?`}),
            ]),
            make('div', {className: 'src-dialog-body'}, [text, ...(why ? [why] : []), make('div', {className: 'report-name-actions'}, [run, edit, cancel])]),
        ]);
        dialog.setAttribute('aria-labelledby', `${uid}-title`);
        dialog.setAttribute('aria-describedby', text.id);

        let result = null;
        const close = (choice) => {
            result = choice;
            if (typeof dialog.close === 'function') dialog.close();
            else {
                dialog.removeAttribute('open');
                dialog.dispatchEvent(new doc.defaultView.Event('close'));
            }
        };
        run.addEventListener('click', () => { if (!why) close('run'); });
        edit.addEventListener('click', () => close('edit'));
        cancel.addEventListener('click', () => close(null));
        dialog.addEventListener('close', () => {
            dialog.remove();
            if (returnFocus?.isConnected) returnFocus.focus();
            resolve(result);
        });
        doc.body.append(dialog);
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
        (why ? edit : run).focus();
    });
}
