'use strict';

/**
 * What the extension does in the page scanned, as named functions: custom
 * CSS put in and taken out, and the element picker's parameters and keys.
 * They run in the page by name (pageActionCall), never as a string to be
 * evaluated: Chrome's Manifest V3 refuses eval in an injected script, and
 * with it these did nothing there, silently.
 *
 *   execInTab(tabId, pageActionCall('injectCss', [id, css]))
 *
 * Chrome injects the function itself (scripting.executeScript, func), Firefox
 * (Manifest V2) runs its source (tabs.executeScript, code), and the DevTools
 * panel, which can inject neither, names the action to the background, which
 * looks it up here: a name the list does not have is refused, so a message
 * can only ever run these. Each function uses nothing but its arguments.
 */
(function () {
    const ACTIONS = {
        injectCss: function injectCss(id, css) {
            try {
                const old = document.getElementById(id);
                if (old) old.remove();
                const style = document.createElement('style');
                style.id = id;
                style.textContent = css;
                (document.head || document.documentElement).appendChild(style);
                return true;
            } catch {
                return false;
            }
        },
        removeCss: function removeCss(id) {
            try {
                const el = document.getElementById(id);
                if (el) el.remove();
            } catch {
                // nothing to take out
            }
            return true;
        },
        hasCss: function hasCss(id) {
            try {
                return !!document.getElementById(id);
            } catch {
                return false;
            }
        },
        setPickerParam: function setPickerParam(param) {
            globalThis.paramFromSaveContentExtPicker = param;
            return true;
        },
        pickerCommand: function pickerCommand(cmd) {
            try {
                const p = globalThis.__A11Y_CSS_SELECTOR_PICKER__;
                if (!p || p.destroyed) return false;
                const c = String(cmd || '');
                if (c === 'confirm' && typeof p.confirm === 'function') { p.confirm(); return true; }
                if (c === 'cancel' && typeof p.cancel === 'function') { p.cancel(); return true; }
                if (c.startsWith('move:') && typeof p.move === 'function') { p.move(c.slice(5)); return true; }
            } catch {
                // the picker is gone
            }
            return false;
        }
    };

    // Ordinary functions, not methods: Chrome injects a function from its
    // source, and a method's source ("name() {}") is no function on its own.

    /** How to run an action: { action, func, args, code }, for any path. */
    function pageActionCall(name, args = []) {
        const func = Object.prototype.hasOwnProperty.call(ACTIONS, name) ? ACTIONS[name] : null;
        if (!func) throw new Error(`Unknown page action: ${name}`);
        const list = Array.isArray(args) ? args : [];
        return {
            action: name,
            func,
            args: list,
            // Firefox's tabs.executeScript takes source: the function's own,
            // called with its arguments as JSON (data, never code).
            code: '(' + func.toString() + ')(' + list.map((a) => JSON.stringify(a)).join(',') + ');'
        };
    }

    globalThis.A11Y_PAGE_ACTIONS = { ACTIONS, pageActionCall };
    if (typeof module !== 'undefined' && module.exports) module.exports = { ACTIONS, pageActionCall };
})();
