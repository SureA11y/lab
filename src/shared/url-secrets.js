'use strict';

/**
 * url-secrets.js (shared)
 *
 * Takes the secrets out of addresses and messages before the chat sends them:
 * the password before a host (https://user:password@host) and the parameters
 * named like one (?token=…). A secret is put back only in an address of the
 * site it came from, so that no proposed step can carry it to another.
 *
 * Browser: available as globalThis.A11Y_URL_SECRETS.
 * Node:    module.exports.
 */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.A11Y_URL_SECRETS = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

    const HIDDEN = '{hidden}';
    const SECRET_NAME = /passw|passphrase|pwd|secret|token|api[-_]?key/i;
    const SECRET_PARAM = /signature|credential|session|jwt|^(?:key|sig|auth|authorization|code|otp|pin|sid)$/i;
    const READ = /\{var:[^{}]*\}/g;

    // The password before a host, or a parameter. A {…} in either is one piece.
    const PARTS = /(\/\/(?:\{[^{}]*\}|[^\s/?#"'<>:@{])*:)((?:\{[^{}]*\}|[^\s/?#"'<>@])+)(?=@)|([?&#;])([\w.$[\]-]+)=((?:\{[^{}]*\}|[^&#\s"'<>;])*)/g;
    // The same in an address that is itself a parameter's value.
    const ENCODED = /(%3F|%26|%23)([\w.-]+)(%3D)((?:(?!%26|%23)[^&#\s"'<>;])*)/gi;
    const LOOSE = /\beyJ[\w-]+\.[\w-]+\.[\w-]*|\b(?<=Bearer\s)[\w.~+/=-]{8,}/g;

    const isSecretParam = (name) => SECRET_NAME.test(name) || SECRET_PARAM.test(name);
    // Text that only names a variable says no secret.
    const tells = (value) => !!value.replace(READ, '').trim();

    /** `text` with each secret in its addresses as change(value, name, index) gives it. */
    function mapSecrets(text, change) {
        return text.replace(PARTS, (whole, before, password, sep, name, value, at) => {
            if (before) return tells(password) ? `${before}${change(password, 'password', at)}` : whole;
            if (isSecretParam(name)) return tells(value) ? `${sep}${name}=${change(value, name, at)}` : whole;
            return `${sep}${name}=${value.replace(ENCODED, (inner, innerSep, innerName, eq, innerValue) => (
                isSecretParam(innerName) && tells(innerValue) ? `${innerSep}${innerName}${eq}${change(innerValue, innerName, at)}` : inner))}`;
        });
    }

    const hideInUrls = (text) => mapSecrets(text, () => HIDDEN);

    /** The variables that the secrets of its addresses are read from. */
    function secretReads(text) {
        const found = [];
        text.replace(PARTS, (whole, before, password, _sep, name, value) => {
            if (before) found.push(password);
            else if (isSecretParam(name)) found.push(value);
            return whole;
        });
        return found;
    }

    /** Where a secret belongs: the site of an address, or else all that goes before it. */
    function placeOf(text, name, at) {
        const address = name === 'password' ? text : text.slice(0, at);
        try {
            const { origin, username } = new URL(/^https?:\/\//i.test(address) ? address : '');
            return `${origin} ${name === 'password' ? `${username}:` : ''}${name}`;
        } catch {
            return `${address} ${name}`;
        }
    }

    /** `texts` are the ones the secrets were hidden in. -> restore(text), which asks for a secret it does not know. */
    function urlRestorer(texts) {
        const whole = new Map();
        const places = new Map();
        const keep = (map, key, value) => map.set(key, map.has(key) && map.get(key) !== value ? null : value);
        for (const text of texts) {
            const values = [];
            const hidden = mapSecrets(text, (value) => { values.push(value); return HIDDEN; });
            if (!values.length) continue;
            keep(whole, hidden, text);
            mapSecrets(hidden, (value, name, at) => {
                if (value === HIDDEN) keep(places, placeOf(hidden, name, at), values.shift());
                return value;
            });
        }
        return (text) => whole.get(text) ?? mapSecrets(text, (value, name, at) => (
            value === HIDDEN ? places.get(placeOf(text, name, at)) ?? `{ask:The ${name} in this address}` : value));
    }

    /** For text that is only read, such as an error: `known` secrets, sign-in tokens and those in addresses, hidden. */
    function scrub(text, known = []) {
        const values = [...new Set(known.map(String))].filter((value) => value.length >= 4).sort((a, b) => b.length - a.length);
        return hideInUrls(values.reduce((out, value) => out.replaceAll(value, HIDDEN), text)).replace(LOOSE, HIDDEN);
    }

    /** The same for every text in `value`, at any depth. */
    function scrubAll(value, known) {
        if (typeof value === 'string') return scrub(value, known);
        if (Array.isArray(value)) return value.map((v) => scrubAll(v, known));
        if (!value || typeof value !== 'object') return value;
        return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, scrubAll(v, known)]));
    }

    return { HIDDEN, SECRET_NAME, hideInUrls, mapSecrets, secretReads, urlRestorer, scrub, scrubAll };
}));
