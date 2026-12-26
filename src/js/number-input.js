// A number field that also takes a variable ({var:count}): a text input with
// - and + buttons and the up and down keys, which move it by the field's step
// and stop at its minimum and maximum. A time is also shown in words.

import {createEl, svgIcon} from './a11y-ui.utils.js';
import {timeInWords} from './step-field-state.js';

const HOLD_DELAY_MS = 400;
const HOLD_EVERY_MS = 80;

/** The number one step up (+1) or down (-1) from `text`; null for a variable. */
export function stepNumber(text, direction, {step = 1, min = 0, max = Infinity, from = 0} = {}) {
    const t = String(text ?? "").trim();
    const now = t === "" ? from : Number(t);
    if (!Number.isFinite(now)) return null;
    // Rounded, as 0.1 + 0.2 is not 0.3.
    const next = Number((now + direction * step).toFixed(6));
    return Math.min(max, Math.max(min, next));
}

/**
 * Wraps `input` with its buttons. -> {el, refresh}: refresh() after setting
 * the input's value without an event.
 */
export function buildNumberControl(input, {step = 1, min, max, negative = false, unit = null, from = 0} = {}) {
    const limits = {step, min: min ?? (negative ? -Infinity : 0), max: max ?? Infinity, from};
    const words = createEl("span", {className: "number-input__time", "aria-hidden": "true"});
    const button = (direction, icon, title) => {
        const btn = createEl("button", {type: "button", className: "number-input__btn", tabIndex: -1, title, "aria-hidden": "true"}, svgIcon(icon));
        let timer = null;
        const stop = () => { clearTimeout(timer); timer = null; };
        // Held down, it goes on, as a browser's own number field does.
        let held = false;
        const hold = () => { held = true; move(direction); timer = setTimeout(hold, HOLD_EVERY_MS); };
        btn.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            stop();
            held = false;
            timer = setTimeout(hold, HOLD_DELAY_MS);
        });
        ["pointerup", "pointerleave", "pointercancel"].forEach((type) => btn.addEventListener(type, stop));
        btn.addEventListener("click", () => {
            if (!held) move(direction);
            held = false;
            input.focus();
        });
        return btn;
    };
    const less = button(-1, "minus", `Less (${step})`);
    const more = button(1, "add", `More (${step})`);

    function move(direction) {
        if (input.disabled) return;
        const next = stepNumber(input.value, direction, limits);
        if (next === null || String(next) === input.value.trim()) return;
        input.value = String(next);
        const PageEvent = input.ownerDocument.defaultView?.Event || Event;
        input.dispatchEvent(new PageEvent("input", {bubbles: true}));
    }

    function refresh() {
        const text = input.value.trim();
        const n = text === "" ? NaN : Number(text);
        const time = unit ? timeInWords(text, unit) : "";
        words.textContent = time;
        // Not disabled: the styles fade the label of a field with a disabled control.
        less.classList.toggle("is-off", text !== "" && (!Number.isFinite(n) || n <= limits.min));
        more.classList.toggle("is-off", text !== "" && (!Number.isFinite(n) || n >= limits.max));
        if (Number.isFinite(n)) input.setAttribute("aria-valuenow", String(n));
        else input.removeAttribute("aria-valuenow");
        // A variable, or a time in words, is read as what it is.
        const spoken = time ? `${text}, ${time}` : (Number.isFinite(n) ? "" : text);
        if (spoken) input.setAttribute("aria-valuetext", spoken);
        else input.removeAttribute("aria-valuetext");
    }

    input.setAttribute("role", "spinbutton");
    if (Number.isFinite(limits.min)) input.setAttribute("aria-valuemin", String(limits.min));
    if (Number.isFinite(limits.max)) input.setAttribute("aria-valuemax", String(limits.max));
    input.addEventListener("input", refresh);
    input.addEventListener("keydown", (e) => {
        if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        move(e.key === "ArrowUp" ? 1 : -1);
    });
    refresh();
    return {el: createEl("div", {className: "number-input"}, [input, words, less, more]), refresh};
}
