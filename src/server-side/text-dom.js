'use strict';

/**
 * Just enough of a document for the report guide's renderer to draw into
 * outside a browser (src/shared/report-guide-page.js): elements, text, a fragment, a
 * tag selector, and HTML out, escaped as a browser serializes it.
 */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const escapeText = (text) => text.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttribute = (text) => text.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/"/g, '&quot;');

class TextNode {
    constructor(data) { this.data = String(data); }
    get textContent() { return this.data; }
    get outerHTML() { return escapeText(this.data); }
}

class Fragment {
    constructor() { this.childNodes = []; }
    append(...items) { this.childNodes.push(...nodesOf(items)); }
}

const nodesOf = (items) => items.flatMap((item) => (item instanceof Fragment ? item.childNodes : [typeof item === 'string' ? new TextNode(item) : item]));

class Element {
    constructor(tag) {
        this.localName = String(tag).toLowerCase();
        this.tagName = this.localName.toUpperCase();
        this.childNodes = [];
        this.attributes = new Map();
    }

    append(...items) { this.childNodes.push(...nodesOf(items)); }
    get children() { return this.childNodes.filter((node) => node instanceof Element); }
    setAttribute(name, value) { this.attributes.set(String(name), String(value)); }
    getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
    get id() { return this.getAttribute('id') ?? ''; }
    set id(value) { this.setAttribute('id', value); }
    get className() { return this.getAttribute('class') ?? ''; }
    set className(value) { this.setAttribute('class', value); }
    get href() { return this.getAttribute('href') ?? ''; }
    set href(value) { this.setAttribute('href', value); }
    get textContent() { return this.childNodes.map((node) => node.textContent).join(''); }
    set textContent(value) { this.childNodes = [new TextNode(value)]; }

    /** Elements under this one, in document order, whose tag is one of a selector list of bare tags. */
    querySelectorAll(selector) {
        const tags = new Set(String(selector).split(',').map((s) => s.trim().toLowerCase()));
        if ([...tags].some((tag) => !/^[a-z][a-z0-9]*$/.test(tag))) throw new Error(`text-dom selects by tag only: "${selector}"`);
        const found = [];
        const walk = (node) => {
            for (const child of node.children) {
                if (tags.has(child.localName)) found.push(child);
                walk(child);
            }
        };
        walk(this);
        return found;
    }

    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }

    get outerHTML() {
        const attributes = [...this.attributes].map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`).join('');
        if (VOID.has(this.localName)) return `<${this.localName}${attributes}>`;
        return `<${this.localName}${attributes}>${this.childNodes.map((node) => node.outerHTML).join('')}</${this.localName}>`;
    }
}

function createTextDocument() {
    return {
        createElement: (tag) => new Element(tag),
        createDocumentFragment: () => new Fragment(),
        createTextNode: (data) => new TextNode(data),
    };
}

module.exports = { createTextDocument };
