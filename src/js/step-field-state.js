// What a step's fields hold, read off the editor: whether a field is used,
// given what the others hold (its definition's `when`), whether it differs
// from its default, and a time in words.

import {SELECT_TOKEN_SENTINEL} from './actions-builder.module.js';

const TOKEN = /\{\s*(var|ask)\s*:|\{\s*(index|oneBased|total)\s*\}/i;

/** A field's value as text: "true" or "false" for a checkbox, tags joined. */
export function fieldText(fieldEl) {
    if (!fieldEl) return "";
    if (fieldEl._tagsWidget) return fieldEl._tagsWidget.getTags().join(", ");
    if (fieldEl._profilesWidget) return [].concat(fieldEl._profilesWidget.getValue() || []).join(", ");
    if (fieldEl.dataset.secretEnv) return fieldEl.dataset.secretEnv;
    const control = fieldEl.querySelector("input, select, textarea");
    if (!control) return "";
    if (control.type === "checkbox") return String(control.checked);
    if (control.value === SELECT_TOKEN_SENTINEL) return String(fieldEl._selectTokenUi?.tokenInput?.value || "").trim();
    return String(control.value || "").trim();
}

/**
 * Whether a field is used: its `when` against the step's other fields.
 * {field} asks for a value, {field, empty} for none; `is`, `not`, `above` and
 * `notAbove` compare it, and {all: [...]} needs each one. A variable, known
 * only when the step runs, keeps the field, unless `literal` is set.
 *
 * @param {object|undefined} when
 * @param {(name: string) => string} textOf
 */
export function isFieldUsed(when, textOf) {
    if (!when) return true;
    if (Array.isArray(when.all)) return when.all.every((w) => isFieldUsed(w, textOf));
    const text = textOf(when.field);
    if (when.empty) return text === "";
    if (TOKEN.test(text) && !when.literal) return true;
    if (when.is) return when.is.includes(text);
    if (when.not) return !when.not.includes(text);
    if (typeof when.above === "number") return Number(text) > when.above;
    if (typeof when.notAbove === "number") return !(Number(text) > when.notAbove);
    return text !== "";
}

/** Whether a field holds something other than what a new step starts with. */
export function isFieldChanged(fieldDef, text) {
    const start = fieldDef.initial ?? fieldDef.default ?? (fieldDef.type === "boolean" ? false : "");
    return text !== String(start);
}

/** "10 s" for 10000 ms, "1 min 30 s", "2 h"; "" under a second or for no number. */
export function timeInWords(text, unit = "ms") {
    const n = String(text ?? "").trim() === "" ? NaN : Number(text);
    const seconds = unit === "s" ? n : n / 1000;
    if (!Number.isFinite(seconds) || seconds < (unit === "s" ? 60 : 1)) return "";
    const h = Math.floor(seconds / 3600);
    const min = Math.floor((seconds % 3600) / 60);
    const s = Math.round((seconds % 60) * 10) / 10;
    return [h && `${h} h`, min && `${min} min`, s && `${s} s`].filter(Boolean).join(" ");
}
