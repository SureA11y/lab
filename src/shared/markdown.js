'use strict';

// markdown.js (shared): draws an answer's Markdown as elements, never through innerHTML: its text
// comes from outside, and repeats what scanned pages say. Pictures and raw
// HTML stay as text, and so does a link, with its address beside it, unless
// `linkFor(address)` gives an element for it.
// Browser: globalThis.A11Y_MARKDOWN. Node: module.exports.

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.A11Y_MARKDOWN = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

    const INLINE = /(`+)([\s\S]+?)\1(?!`)|\*\*([\s\S]+?)\*\*(?!\*)|\*(?!\s)([^*]+?)\*|!?\[([^\]]*)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/;
    const LIST_ITEM = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/;
    const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/;
    const FENCE = /^\s*(```+|~~~+)/;
    const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
    const TABLE_LINE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

    function renderMarkdown(text, {doc = globalThis.document, linkFor = () => null, topLevel = 3} = {}) {
        const el = (tag, ...children) => {
            const node = doc.createElement(tag);
            node.append(...children);
            return node;
        };

        function inline(source) {
            const out = [];
            let rest = source;
            for (let match = INLINE.exec(rest); match; match = INLINE.exec(rest)) {
                const [whole, ticks, code, strong, em, label, address] = match;
                if (match.index) out.push(rest.slice(0, match.index));
                if (ticks) out.push(el('code', code.trim()));
                else if (strong !== undefined) out.push(el('strong', ...inline(strong)));
                else if (em !== undefined) out.push(el('em', ...inline(em)));
                else if (whole.startsWith('!')) out.push(whole);
                else out.push(linkFor(address, inline(label)) || el('span', ...inline(label), address && !address.startsWith('#') ? ` (${address})` : ''));
                rest = rest.slice(match.index + whole.length);
            }
            if (rest) out.push(rest);
            return out;
        }

        const cellsOf = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replaceAll('\\|', '|'));

        function list(lines) {
            const [, indent, marker] = LIST_ITEM.exec(lines[0]);
            const ordered = /\d/.test(marker);
            const node = el(ordered ? 'ol' : 'ul');
            if (ordered && parseInt(marker, 10) !== 1) node.setAttribute('start', String(parseInt(marker, 10)));
            let item = null;
            for (const line of lines) {
                const match = LIST_ITEM.exec(line);
                if (match && match[1].length <= indent.length) {
                    item = {lines: [match[3]]};
                    node.append(item.node = el('li'));
                    item.width = match[0].length - match[3].length;
                    (node.items ??= []).push(item);
                } else {
                    // What is under an item, without the item's indent.
                    item.lines.push(line.slice(Math.min(item.width, line.search(/\S|$/))));
                }
            }
            for (const {node: li, lines: held} of node.items) {
                const parts = blocks(held);
                // An item of one paragraph is its text, without a box of its own.
                if (parts[0]?.tagName === 'P') parts.splice(0, 1, ...parts[0].childNodes);
                li.append(...parts);
            }
            delete node.items;
            return node;
        }

        function blocks(lines) {
            const out = [];
            let at = 0;
            const startsBlock = (line) => !line.trim() || HEADING.test(line) || FENCE.test(line) || LIST_ITEM.test(line) || RULE.test(line) || /^\s*>/.test(line);
            while (at < lines.length) {
                const line = lines[at];
                const heading = HEADING.exec(line);
                const fence = FENCE.exec(line);
                if (!line.trim()) {
                    at += 1;
                } else if (fence) {
                    let end = at + 1;
                    while (end < lines.length && !lines[end].trim().startsWith(fence[1])) end += 1;
                    out.push(el('pre', el('code', lines.slice(at + 1, end).join('\n'))));
                    at = end + 1;
                } else if (heading) {
                    out.push(el(`h${Math.min(6, Math.max(topLevel, heading[1].length))}`, ...inline(heading[2])));
                    at += 1;
                } else if (RULE.test(line)) {
                    out.push(el('hr'));
                    at += 1;
                } else if (/^\s*>/.test(line)) {
                    let end = at;
                    while (end < lines.length && /^\s*>/.test(lines[end])) end += 1;
                    out.push(el('blockquote', ...blocks(lines.slice(at, end).map((l) => l.replace(/^\s*>\s?/, '')))));
                    at = end;
                } else if (line.includes('|') && TABLE_LINE.test(lines[at + 1] || '') && lines[at + 1].includes('-')) {
                    let end = at + 2;
                    while (end < lines.length && lines[end].trim() && lines[end].includes('|')) end += 1;
                    const head = el('tr', ...cellsOf(line).map((c) => {
                        const th = el('th', ...inline(c));
                        th.setAttribute('scope', 'col');
                        return th;
                    }));
                    const rows = lines.slice(at + 2, end).map((l) => el('tr', ...cellsOf(l).map((c) => el('td', ...inline(c)))));
                    const box = el('div', el('table', el('thead', head), el('tbody', ...rows)));
                    box.className = 'chat-table';
                    out.push(box);
                    at = end;
                } else if (LIST_ITEM.test(line)) {
                    const indent = LIST_ITEM.exec(line)[1].length;
                    const ordered = /^\s*\d/.test(line);
                    let end = at + 1;
                    for (; end < lines.length; end += 1) {
                        const next = lines[end];
                        if (!next.trim()) {
                            // A blank line ends the list unless the list goes on after it.
                            const after = lines.slice(end).find((l) => l.trim());
                            if (after && (LIST_ITEM.test(after) ? /^\s*\d/.test(after) === ordered || after.search(/\S/) > indent : after.search(/\S/) > indent)) continue;
                            break;
                        }
                        const own = next.search(/\S/);
                        const item = LIST_ITEM.exec(next);
                        if (own <= indent && item && /^\s*\d/.test(next) !== ordered) break;
                        if (own <= indent && !item && (startsBlock(next) || !lines[end - 1].trim())) break;
                    }
                    out.push(list(lines.slice(at, end)));
                    at = end;
                } else {
                    let end = at + 1;
                    while (end < lines.length && !startsBlock(lines[end])) end += 1;
                    out.push(el('p', ...inline(lines.slice(at, end).map((l) => l.trim()).join(' '))));
                    at = end;
                }
            }
            return out;
        }

        const fragment = doc.createDocumentFragment();
        fragment.append(...blocks(String(text || '').replace(/\r\n?/g, '\n').split('\n')));
        return fragment;
    }

    return { renderMarkdown };
}));
