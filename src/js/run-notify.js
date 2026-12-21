// Browser notifications when runs finish: a single run from Run Workflow, each
// run of a batch, and the batch itself. One choice for all of them, kept in
// this browser, with a "Notify me when runs finish" switch in Run Workflow's
// bar and in the Queue section; turning one on turns the other on.
//
// A notification only shows while the page is not on screen: when it is, the
// page itself already says the run finished. They share one tag, so a batch
// leaves a single notification that each finished run replaces, and the
// batch's own replaces last.

export const NOTIFY_STORAGE_KEY = 'a11y-queue-notify';
export const NOTIFY_TAG = 'a11y-run-finished';

const browserNotification = () => (typeof Notification === 'function' ? Notification : null);
const browserStorage = () => {
    try {
        return window.localStorage;
    } catch {
        return null;
    }
};

/**
 * @param {object} [opts]
 * @param {Document} [opts.doc]
 * @param {object|null} [opts.notifications] The browser's Notification, for tests.
 * @param {Storage|null} [opts.storage]
 */
export function createRunNotifier({
    doc = (typeof document !== 'undefined' ? document : null),
    notifications = browserNotification(),
    storage = browserStorage(),
} = {}) {
    const toggles = new Set();

    function chosen() {
        try {
            return storage?.getItem(NOTIFY_STORAGE_KEY) === 'on';
        } catch {
            return false;
        }
    }

    function store(on) {
        try {
            storage?.setItem(NOTIFY_STORAGE_KEY, on ? 'on' : 'off');
        } catch {
        }
    }

    /** Whether a finished run would notify now: chosen, allowed, and the page not on screen. */
    function wouldNotify() {
        return !!notifications && chosen() && notifications.permission === 'granted' && !!doc && doc.hidden;
    }

    function syncToggles() {
        const on = !!notifications && chosen() && notifications.permission === 'granted';
        for (const t of toggles) t.checked = on;
    }

    /** Shows one notification, if the page is not on screen and the choice is on. -> whether it showed. */
    function notify(title, body = '') {
        if (!wouldNotify()) return false;
        try {
            // eslint-disable-next-line no-new
            new notifications(title, {body, tag: NOTIFY_TAG});
            return true;
        } catch {
            // A browser that refuses after all: the page and its title still say so.
            return false;
        }
    }

    /**
     * Wires a "Notify me when runs finish" checkbox: hidden where the browser
     * cannot notify, asks the browser when turned on, and says what happened
     * with `say(message, kind)` ('ok' | 'error' | undefined).
     */
    function bindToggle(toggle, say = () => {}) {
        if (!toggle) return;
        const label = toggle.closest('label') || toggle;
        label.hidden = !notifications;
        toggles.add(toggle);
        syncToggles();
        toggle.addEventListener('change', async () => {
            if (!toggle.checked) {
                store(false);
                syncToggles();
                say('No notification when runs finish.');
                return;
            }
            let permission = notifications.permission;
            if (permission === 'default') {
                try {
                    permission = await notifications.requestPermission();
                } catch {
                    permission = 'denied';
                }
            }
            if (permission !== 'granted') {
                store(false);
                syncToggles();
                say('The browser does not allow notifications for this page. You can allow them in its site settings.', 'error');
                return;
            }
            store(true);
            syncToggles();
            say('You will be notified when runs finish while this page is not on screen.', 'ok');
        });
    }

    return {chosen, wouldNotify, notify, bindToggle, syncToggles};
}

let shared = null;

/** The page's one notifier, so both switches and every run share the choice. */
export function getRunNotifier() {
    if (!shared) shared = createRunNotifier();
    return shared;
}
