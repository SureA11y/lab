'use strict';

(function (global) {
    // The interface's words in its language (ui-i18n.js), English the key.
    function t(key, values) {
        const i18n = global.A11Y_I18N || (global.A11Y_UI_I18N && global.A11Y_UI_I18N.fallback);
        return i18n ? i18n.t(key, values) : key;
    }

    function createScreenshotDialog() {
        const dialog = document.createElement('dialog');
        dialog.className = 'src-dialog screenshot-dialog';
        dialog.setAttribute('aria-labelledby', 'screenshot-dialog-title');

        dialog.innerHTML = `
            <div class="src-dialog-header">
                <div>
                    <h2 id="screenshot-dialog-title" class="src-dialog-title">Screenshot preview</h2>
                    <p class="src-dialog-meta" hidden></p>
                </div>
                <button type="button" class="src-dialog-close" aria-label="Close screenshot preview">Close</button>
            </div>
            <div class="src-dialog-body screenshot-dialog-body">
                <img class="screenshot-dialog-image" alt="">
            </div>
            <div class="src-dialog-footer">
                <span class="instances-meta">Press Escape to close</span>
                <button type="button" class="src-dialog-close">Close</button>
            </div>
        `;

        // Its words in the interface's language, set as text.
        dialog.querySelector('.src-dialog-title').textContent = t('Screenshot preview');
        dialog.querySelector('.instances-meta').textContent = t('Press Escape to close');
        dialog.querySelectorAll('.src-dialog-close').forEach((b) => { b.textContent = t('Close'); });
        dialog.querySelector('.src-dialog-header .src-dialog-close').setAttribute('aria-label', t('Close screenshot preview'));

        document.body.appendChild(dialog);

        const titleEl = dialog.querySelector('.src-dialog-title');
        const metaEl = dialog.querySelector('.src-dialog-meta');
        const imgEl = dialog.querySelector('.screenshot-dialog-image');
        const closeButtons = dialog.querySelectorAll('.src-dialog-close');

        let lastFocused = null;

        function close() {
            if (dialog.open) dialog.close();
            if (lastFocused && typeof lastFocused.focus === 'function') {
                lastFocused.focus();
            }
        }

        function open({ src = '', alt = '', title = 'Screenshot preview', meta = '' } = {}) {
            lastFocused = document.activeElement;
            titleEl.textContent = title;
            metaEl.textContent = meta || '';
            metaEl.hidden = !meta;
            imgEl.src = src;
            imgEl.alt = alt || title;

            if (typeof dialog.showModal === 'function') {
                dialog.showModal();
            } else {
                dialog.setAttribute('open', '');
            }

            if (closeButtons[0]) closeButtons[0].focus();
        }

        closeButtons.forEach((btn) => btn.addEventListener('click', close));

        dialog.addEventListener('click', (event) => {
            if (event.target === dialog) close();
        });

        dialog.addEventListener('cancel', () => {
            if (lastFocused && typeof lastFocused.focus === 'function') {
                setTimeout(() => lastFocused.focus(), 0);
            }
        });

        return { dialog, open, close };
    }

    global.A11Y_SCREENSHOT_DIALOG = { createScreenshotDialog };
})(globalThis);
