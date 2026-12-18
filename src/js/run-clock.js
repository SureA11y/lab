'use strict';
/**
 * A run's time, scans and time left, beside the heading of its Steps, worded
 * as the queue words them: "4m 12s · 7 scans (9 before merging) · ~6 min
 * left", then "Took 12m 05s · 20 scans" once the run ends. Not a live region:
 * it changes every second, and the status line says the total at the end.
 *
 *   const clock = createRunClock(el, { getTotals, getEstimate });
 *   clock.start();   // a run starts
 *   clock.stop();    // it ends
 *   clock.reset();   // a new run clears it
 */
import {formatDuration} from './run-queue-panel.js';
import {describeLeft} from './queue-estimate.js';

export function createRunClock(el, {
    getTotals = () => null,
    getEstimate = () => null,
    now = () => performance.now(),
    setInterval: startTimer = (fn, ms) => globalThis.setInterval(fn, ms),
    clearInterval: stopTimer = (id) => globalThis.clearInterval(id),
} = {}) {
    const doc = el?.ownerDocument || globalThis.document;
    let startedAt = null;
    let endedAt = null;
    let timer = null;

    function part(className, text, title = '') {
        const span = doc.createElement('span');
        span.className = className;
        span.textContent = text;
        if (title) span.title = title;
        return span;
    }

    function scansText() {
        const totals = getTotals() || {};
        const scans = Number(totals.scans) || 0;
        if (!scans) return '';
        const ran = Number(totals.scansRun) || 0;
        return `${scans} ${scans === 1 ? 'scan' : 'scans'}${ran > scans ? ` (${ran} before merging)` : ''}`;
    }

    function render() {
        if (!el || startedAt == null) return;
        const running = endedAt == null;
        const time = formatDuration((running ? now() : endedAt) - startedAt);
        const parts = [part('run-clock__time', running ? time : `Took ${time}`)];
        const scans = scansText();
        if (scans) parts.push(part('run-clock__scans', scans));
        if (running) {
            const estimate = getEstimate();
            const left = estimate ? describeLeft({...estimate, from: 'run'}) : {text: ''};
            // "~6 min" reads as a time left; "finishing" and "over" say it themselves.
            if (left.text) parts.push(part('run-clock__left', /^[~<]/.test(left.text) ? `${left.text} left` : left.text, left.title));
        }
        const words = parts.map((p) => `${p.textContent}|${p.title}`).join('·');
        if (el.dataset.words === words) return;
        el.dataset.words = words;
        el.replaceChildren(...parts.flatMap((p, i) => (i ? [part('run-clock__sep', ' · '), p] : [p])));
        el.hidden = false;
    }

    function stopTicking() {
        if (timer != null) stopTimer(timer);
        timer = null;
    }

    return {
        start() {
            stopTicking();
            startedAt = now();
            endedAt = null;
            render();
            timer = startTimer(render, 1000);
            if (timer && typeof timer.unref === 'function') timer.unref();
        },
        stop() {
            if (startedAt == null || endedAt != null) return;
            stopTicking();
            endedAt = now();
            render();
        },
        reset() {
            stopTicking();
            startedAt = null;
            endedAt = null;
            if (!el) return;
            el.replaceChildren();
            delete el.dataset.words;
            el.hidden = true;
        },
        /** Its words now, for tests. */
        get text() { return el ? el.textContent : ''; },
    };
}
