// A hint under an address field that starts with http://: the browser opens
// it as given (it no longer tries https first, a11y-runner.js BROWSER_ARGS),
// so a site that does not redirect to https is scanned over http. The hint
// says so and offers to switch the address to https://. It only advises:
// the field stays valid, and saving and running go on as before.
//
// Used by the start address (URL to scan) and by each step field that sets
// `httpsHint: true` (Navigate to URL's address).

// Whether Chrome would ever move this host to https on its own: not a local
// or private name. The same test as scan-notes.js isPublicHost, which the run's
// "Opened over http" note uses, so the hint and the note agree.
function isPublicHost(hostname) {
    const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (!host || !host.includes('.')) return false;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return false;
    return !/(^|\.)(localhost|test|example|invalid|local|internal|home\.arpa)$/.test(host);
}

/**
 * The https:// form of an http:// address worth suggesting it for, or null:
 * not for another scheme, a local address, or one with nothing after http://.
 * An address whose host is a variable ({var:host}) still gets it: only its
 * scheme changes.
 */
export function httpsFormOf(value) {
    const text = String(value || '').trim();
    const m = /^http:\/\/(.+)$/i.exec(text);
    if (!m) return null;
    let host = null;
    try {
        host = new URL(text).hostname;
    } catch {
        host = null;
    }
    if (host && !/[{}]/.test(m[1].split('/')[0]) && !isPublicHost(host)) return null;
    return `https://${m[1]}`;
}

let counter = 0;

/**
 * Puts the hint after `anchor` (the input, or what wraps it) for `input`.
 * -> { el, refresh }: refresh() after setting the input's value from code,
 * which fires no event.
 */
export function attachHttpsHint(input, {anchor = input} = {}) {
    counter += 1;
    const el = document.createElement('p');
    el.className = 'hint https-hint';
    el.id = `${input.id || 'address'}__https-hint-${counter}`;
    el.hidden = true;

    const text = document.createElement('span');
    text.textContent = 'This address starts with http://, so it is opened over http unless the site redirects to https. '
        + 'Use https:// to scan the secure version.';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary-button https-hint-switch';
    button.textContent = 'Switch to https://';
    el.append(text, ' ', button);

    const described = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);

    function refresh() {
        const show = !!httpsFormOf(input.value);
        el.hidden = !show;
        const ids = show ? [...described, el.id] : described;
        if (ids.length) input.setAttribute('aria-describedby', ids.join(' '));
        else input.removeAttribute('aria-describedby');
    }

    button.addEventListener('click', () => {
        const next = httpsFormOf(input.value);
        if (!next) return;
        input.value = next;
        // The input's own window's Event: the one dispatchEvent takes.
        const EventOf = input.ownerDocument?.defaultView?.Event || Event;
        input.dispatchEvent(new EventOf('input', {bubbles: true}));
        input.dispatchEvent(new EventOf('change', {bubbles: true}));
        refresh();
        // The button is gone with the hint: the field keeps the focus.
        input.focus();
    });
    input.addEventListener('input', refresh);
    input.addEventListener('change', refresh);

    anchor.after(el);
    refresh();
    // A value set by code right after (a step loaded from a saved workflow).
    setTimeout(refresh, 0);
    return {el, refresh};
}
