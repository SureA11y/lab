'use strict';

/**
 * The chat's instructions, skills and reference documents: the lab's own, in
 * lab-library/ beside this file and, for reading reports, in the shared
 * report guide (shared/report-guide/), and those of a folder A11Y_AGENT_DIR
 * names, read again for every message.
 *
 *   instructions.md            given with every message
 *   skills/<name>/SKILL.md     name, description and chats at its head; read when it fits
 *   references/                .md and .txt, searched
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const { GUIDE_FOLDER, readGuide } = require('../../shared/report-guide');

const TEXT_FILE = /\.(md|markdown|txt)$/i;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 500;
const MAX_SKILL_CHARS = 60_000;
const PASSAGE_CHARS = 1_500;

/** The lab's own folder in the person's settings. */
function userFolder(env = process.env, platform = process.platform) {
    const base = platform === 'win32'
        ? env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
        : env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    return path.join(base, 'surea11y-lab');
}

/** The lab's own library, in the repository. */
const LAB_FOLDER = path.join(__dirname, 'lab-library');

/** The folder read after the lab's, or null. */
function extraFolder(env = process.env) {
    return env.A11Y_AGENT_DIR ? path.resolve(env.A11Y_AGENT_DIR) : null;
}

const CHATS = ['report', 'comparison', 'workflow'];

function readText(file) {
    try {
        return fs.statSync(file).size > MAX_FILE_BYTES ? null : fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    } catch {
        return null;
    }
}

/** The files under `folder`, as paths from it with "/", hidden ones and links left out. */
function filesUnder(folder) {
    const out = [];
    const walk = (at) => {
        let entries;
        try { entries = fs.readdirSync(path.join(folder, at), { withFileTypes: true }); } catch { return; }
        for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
            if (entry.name.startsWith('.') || out.length >= MAX_FILES) continue;
            const rel = at ? `${at}/${entry.name}` : entry.name;
            if (entry.isDirectory()) walk(rel);
            else if (entry.isFile()) out.push(rel);
        }
    };
    walk('');
    return out;
}

/** The "name: value" lines between a file's opening "---" lines, and the text after them. */
function readHeader(text) {
    const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
    if (!match) return { header: {}, body: text.trim() };
    const header = {};
    let key = null;
    for (const line of match[1].split(/\r?\n/)) {
        const field = /^([\w-]+):\s*(.*)$/.exec(line);
        if (field) {
            key = field[1].toLowerCase();
            header[key] = field[2].replace(/^[>|][+-]?$/, '').replace(/^(["'])(.*)\1$/, '$2').trim();
        } else if (key && /^\s+\S/.test(line)) {
            header[key] = `${header[key]} ${line.trim()}`.trim();
        }
    }
    return { header, body: text.slice(match[0].length).trim() };
}

const wordsOf = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/\d+(?:\.\d+)+|[\p{L}\p{N}]{2,}/gu) || [];

/** A document's passages: its paragraphs, gathered to about PASSAGE_CHARS, each under its last heading. */
function passagesOf(name, text) {
    const out = [];
    let heading = '';
    let held = '';
    const flush = () => { if (held.trim()) out.push({ name, heading, text: held.trim() }); held = ''; };
    for (const block of text.split(/\r?\n\s*\r?\n/)) {
        const title = /^#{1,6}\s+(.+)/.exec(block.trim());
        if (title) { flush(); heading = title[1].trim(); }
        for (let at = 0; at < block.length; at += PASSAGE_CHARS) {
            if (held.length + Math.min(block.length - at, PASSAGE_CHARS) > PASSAGE_CHARS) flush();
            held += `${block.slice(at, at + PASSAGE_CHARS)}\n\n`;
        }
    }
    flush();
    return out;
}

/** `more`: skills read from elsewhere, each with its text as `body` and no files. */
function readLibrary(folder, more = []) {
    const skillsFolder = path.join(folder, 'skills');
    const referencesFolder = path.join(folder, 'references');
    const skills = [];
    let names = [];
    try {
        names = fs.readdirSync(skillsFolder).filter((name) => !name.startsWith('.')).sort();
    } catch { /* no skills */ }
    for (const id of names) {
        const text = readText(path.join(skillsFolder, id, 'SKILL.md'));
        if (text === null) continue;
        const { header, body } = readHeader(text);
        skills.push({
            id, description: header.description || '', body,
            chats: (header.chats || '').toLowerCase().split(/[\s,]+/).filter((chat) => CHATS.includes(chat)),
            files: filesUnder(path.join(skillsFolder, id)).filter((f) => f !== 'SKILL.md' && TEXT_FILE.test(f)),
        });
    }
    skills.push(...more);
    skills.sort((a, b) => a.id.localeCompare(b.id));
    const references = filesUnder(referencesFolder).filter((f) => TEXT_FILE.test(f));

    /** A skill's text, or one of the files listed with it. */
    function readSkill(id, file) {
        const skill = skills.find((s) => s.id === id);
        if (!skill) throw new Error(`There is no skill "${id}"`);
        let text = skill.body;
        if (file) {
            if (!skill.files.includes(file)) throw new Error(`The skill "${id}" has no file "${file}"`);
            text = readText(path.join(skillsFolder, id, file));
            if (text === null) throw new Error(`"${file}" could not be read`);
        }
        return text.length > MAX_SKILL_CHARS ? `${text.slice(0, MAX_SKILL_CHARS)}\n\n[Cut here: the rest is too long to give]` : text;
    }

    let passages = null;
    /** The passages with most of the query's words, the rarer words counting more, each with its score. */
    function scored(query) {
        passages ??= references.flatMap((name) => passagesOf(name, readText(path.join(referencesFolder, name)) || ''))
            .map((p) => ({ ...p, words: new Set(wordsOf(`${p.name} ${p.heading} ${p.text}`)) }));
        const words = [...new Set(wordsOf(query))];
        const weight = new Map(words.map((w) => {
            const n = passages.reduce((sum, p) => sum + (p.words.has(w) ? 1 : 0), 0);
            return [w, n ? Math.log(1 + passages.length / n) : 0];
        }));
        return passages
            .map((p) => ({ p, score: words.reduce((sum, w) => sum + (p.words.has(w) ? weight.get(w) : 0), 0) }))
            .filter((x) => x.score > 0)
            .map(({ p, score }) => ({ name: p.name, heading: p.heading, text: p.text, score }));
    }

    return {
        folders: [folder], instructions: (readText(path.join(folder, 'instructions.md')) || '').trim(), skills, references, readSkill, scored,
        search: (query, limit) => best(scored(query), limit),
    };
}

const best = (found, limit = 6) => [...found].sort((a, b) => b.score - a.score).slice(0, limit).map(({ score: _score, ...passage }) => passage);

/** `base` with `top` read after it: both instructions, both documents, and top's skill in place of base's of the same name. */
function combine(base, top) {
    const kept = base.skills.filter(({ id }) => !top.skills.some((s) => s.id === id));
    const ownerOf = (id) => (top.skills.some((s) => s.id === id) ? top : base);
    const scored = (query) => [...base.scored(query), ...top.scored(query)];
    return {
        folders: [...base.folders, ...top.folders],
        instructions: [base.instructions, top.instructions].filter(Boolean).join('\n\n'),
        skills: [...kept, ...top.skills].sort((a, b) => a.id.localeCompare(b.id)),
        references: [...base.references, ...top.references],
        readSkill: (id, file) => ownerOf(id).readSkill(id, file),
        scored,
        search: (query, limit) => best(scored(query), limit),
    };
}

/** The report guide's files that are skills for the chat (a name and chats at their head), as the chat reads them. */
function guideSkills() {
    return fs.readdirSync(GUIDE_FOLDER).filter((file) => file.endsWith('.md')).sort().flatMap((file) => {
        const { header, body } = readHeader(readGuide(file, 'chat'));
        if (!header.name || !header.chats) return [];
        return [{ id: header.name, description: header.description || '', body, files: [],
            chats: (header.chats || '').toLowerCase().split(/[\s,]+/).filter((chat) => CHATS.includes(chat)) }];
    });
}

/** The lab's own library: its folder and the report guide's skills. */
const readLabLibrary = () => readLibrary(LAB_FOLDER, guideSkills());

/** The lab's library, and the folder A11Y_AGENT_DIR names on top of it. */
function readLibraries(env = process.env) {
    const extra = extraFolder(env);
    const lab = readLabLibrary();
    return extra ? combine(lab, readLibrary(extra)) : lab;
}

/** What one chat (report, comparison or workflow) is given: the skills whose "chats" name it, or name none. */
function forChat(library, chat) {
    const skills = library.skills.filter((s) => !s.chats.length || s.chats.includes(chat));
    return {
        ...library, skills,
        readSkill(id, file) {
            if (!skills.some((s) => s.id === id)) throw new Error(`There is no skill "${id}"`);
            return library.readSkill(id, file);
        },
    };
}

module.exports = { LAB_FOLDER, combine, extraFolder, forChat, readHeader, readLabLibrary, readLibraries, readLibrary, userFolder };
