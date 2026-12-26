'use strict';

// The report kit's guide for people: HOW-TO-READ.html, a page of its own
// beside the report in its package, or a section of a single-file report.
// Its Markdown is the lab's own text, drawn as the chat draws answers, with
// links kept and each heading an anchor.

// Browser: globalThis.A11Y_REPORT_GUIDE_PAGE. Node: module.exports.

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./markdown.js'));
    else root.A11Y_REPORT_GUIDE_PAGE = factory(root.A11Y_MARKDOWN);
}(typeof globalThis !== 'undefined' ? globalThis : this, function ({renderMarkdown}) {

    const STYLE = `
    :root { color-scheme: light dark; --line: #c8ccd2; --muted: #f2f4f6; }
    @media (prefers-color-scheme: dark) { :root { --line: #4a4f57; --muted: #23262b; } }
    body { font: 1rem/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; margin: 0; }
    main { max-width: 46rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
    h1 { font-size: 1.9rem; line-height: 1.2; }
    h2 { margin-top: 2.25rem; padding-top: 1rem; border-top: 1px solid var(--line); }
    h3 { margin-top: 1.5rem; }
    table { border-collapse: collapse; width: 100%; margin: 1rem 0; }
    th, td { border: 1px solid var(--line); padding: .4rem .6rem; text-align: left; vertical-align: top; }
    th { background: var(--muted); }
    code { font-size: .92em; background: var(--muted); padding: .05em .3em; border-radius: 3px; }
    a { color: LinkText; text-underline-offset: .15em; }
    :focus-visible { outline: 3px solid Highlight; outline-offset: 2px; }
    `;

    const slugOf = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

    /** `markdown` drawn into `doc`, its headings `prefix`ed anchors and its links to them following. */
    function guideContent(doc, markdown, {topLevel, prefix = ''}) {
        const linkFor = (address, label) => {
            if (!/^(https?:\/\/|#|[\w.-]+(\/[\w.-]*)*$)/.test(address)) return null;
            const a = doc.createElement('a');
            a.href = address.startsWith('#') ? `#${prefix}${address.slice(1)}` : address;
            a.append(...label);
            return a;
        };
        const holder = doc.createElement('div');
        holder.append(renderMarkdown(markdown, {doc, linkFor, topLevel}));
        const used = new Set();
        for (const heading of holder.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
            let id = `${prefix}${slugOf(heading.textContent) || 'section'}`;
            while (used.has(id)) id += '-';
            used.add(id);
            heading.id = id;
        }
        return [...holder.childNodes];
    }

    /**
     * The guide as a section of a single-file report, its headings a level down
     * and its anchors its own.
     */
    function guideSectionHtml(markdown, {doc = globalThis.document} = {}) {
        const section = doc.createElement('section');
        section.className = 'report-guide';
        section.append(...guideContent(doc, markdown.replace(/^(#{1,5}) /gm, '#$1 '), {topLevel: 2, prefix: 'how-to-read-'}));
        const title = section.querySelector('h2');
        section.id = 'how-to-read';
        if (title) section.setAttribute('aria-labelledby', title.id);
        return section.outerHTML;
    }

    const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    /** The page, as HTML text, for `markdown`; `doc` makes its elements, so a document of text can stand in outside a browser. */
    function guidePageHtml(markdown, {title = 'How to read this report', doc = globalThis.document} = {}) {
        const main = doc.createElement('main');
        main.append(...guideContent(doc, markdown, {topLevel: 1}));
        return `<!DOCTYPE html>
    <html lang="en"><head>
    <meta charset="utf-8">
    <title>${escapeHtml(title)}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>${STYLE}</style>
    </head>
    <body>${main.outerHTML}</body></html>
    `;
    }

    return {guidePageHtml, guideSectionHtml};
}));
