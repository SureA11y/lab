'use strict';

/**
 * The run as a timeline: each top-level step of the workflow as it starts,
 * runs and ends (done, failed or skipped), with its time, fed by the same
 * progress entries the log and the totals are (extra.stepEvent, from
 * workflow-engine.js). Steps inside a group, a condition or a loop count
 * toward their top-level step, which shows how many of them have run.
 *
 *   const timeline = createRunTimeline(listEl);
 *   timeline.accept(entry);   // a progress entry
 *   timeline.reset();         // a new run
 */

const STATE_LABEL = { running: 'Running', done: 'Done', failed: 'Failed', skipped: 'Skipped' };

/** The top-level step a path belongs to: "3.2.1" → "3". */
export function topLevelOf(actionPath) {
    return String(actionPath ?? '').split('.')[0];
}

/** "1.6s", "850ms", "2m 05s". */
export function formatDuration(ms) {
    if (!Number.isFinite(ms) || ms < 0) return '';
    if (ms < 1000) return `${Math.round(ms)}ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
    const m = Math.floor(ms / 60000);
    const s = Math.round((ms % 60000) / 1000);
    return `${m}m ${String(s).padStart(2, '0')}s`;
}

export function createRunTimeline(listEl, { now = () => Date.now(), doc = listEl?.ownerDocument || globalThis.document, typeLabel = (t) => t, onCount } = {}) {
    const steps = new Map();
    const label = (extra) => extra.label || typeLabel(extra.actionType) || extra.actionType || 'Step';

    function itemFor(key, extra) {
        let step = steps.get(key);
        if (step) return step;
        const li = doc.createElement('li');
        li.className = 'run-timeline__step';
        const mark = doc.createElement('span');
        mark.className = 'run-timeline__mark';
        mark.setAttribute('aria-hidden', 'true');
        const body = doc.createElement('span');
        body.className = 'run-timeline__body';
        const name = doc.createElement('span');
        name.className = 'run-timeline__name';
        const meta = doc.createElement('span');
        meta.className = 'run-timeline__meta';
        const state = doc.createElement('span');
        state.className = 'run-timeline__state';
        body.append(name, meta);
        li.append(mark, body, state);
        listEl.append(li);
        step = { li, name, meta, state, started: now(), nested: 0, status: 'running', type: extra.actionType || '' };
        name.textContent = `${key}. ${label(extra)}`;
        steps.set(key, step);
        return step;
    }

    function setStatus(step, status, ms) {
        step.status = status;
        step.li.dataset.state = status;
        step.state.textContent = STATE_LABEL[status] || '';
        const bits = [];
        if (step.type) bits.push(typeLabel(step.type) || step.type);
        if (step.nested) bits.push(`${step.nested} inner ${step.nested === 1 ? 'step' : 'steps'}`);
        if (Number.isFinite(ms)) bits.push(formatDuration(ms));
        step.meta.textContent = bits.join(' · ');
    }

    function accept(entry) {
        const extra = entry && entry.extra;
        const event = extra && extra.stepEvent;
        if (!event || !listEl) return;
        const path = String(extra.actionPath ?? '');
        if (!path) return;
        const key = topLevelOf(path);
        const top = path === key;
        if (event === 'action-start') {
            const step = itemFor(key, top ? extra : { actionType: '', label: '' });
            if (top) {
                step.started = now();
                step.type = extra.actionType || step.type;
                step.name.textContent = `${key}. ${label(extra)}`;
            } else {
                step.nested += 1;
            }
            setStatus(step, 'running');
            listEl.closest('.run-timeline')?.removeAttribute('hidden');
            return;
        }
        const step = steps.get(key);
        if (!step) {
            if (event === 'action-skipped' && top) setStatus(itemFor(key, extra), 'skipped');
            return;
        }
        // A step inside fails or ends: its top-level step goes on.
        if (!top) {
            if (event === 'action-failed') step.li.dataset.innerFailed = 'true';
            return;
        }
        const status = event === 'action-end' ? 'done' : event === 'action-failed' ? 'failed' : 'skipped';
        setStatus(step, status, now() - step.started);
    }

    function reset() {
        steps.clear();
        if (listEl) listEl.textContent = '';
        listEl?.closest('.run-timeline')?.setAttribute('hidden', '');
    }

    return { accept, reset, get size() { return steps.size; } };
}
