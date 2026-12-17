'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { libraryFolder, readHeader, readLibrary } = require('./library');

let folder;
const put = (name, text) => {
    const file = path.join(folder, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
};
beforeEach(() => { folder = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-library-')); });
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

test('the folder is the person\'s own unless A11Y_AGENT_DIR names one', () => {
    assert.equal(libraryFolder({ XDG_CONFIG_HOME: '/c' }, 'linux'), path.join('/c', 'surea11y-lab', 'agent'));
    assert.equal(libraryFolder({ A11Y_AGENT_DIR: folder }), folder);
});

test('a folder that does not exist is an empty library', () => {
    const library = readLibrary(path.join(folder, 'none'));
    assert.deepEqual([library.instructions, library.skills, library.references, library.search('x')], ['', [], [], []]);
});

test('a skill has its name, description, text and files', () => {
    put('instructions.md', 'Be kind.');
    put('skills/triage/SKILL.md', '---\nname: triage\ndescription: >\n  When asked\n  what goes first\n---\n\nStart with checkout.');
    put('skills/triage/notes/levels.md', 'Levels');
    put('skills/triage/picture.png', 'x');
    put('skills/empty/readme.md', 'no SKILL.md here');
    const library = readLibrary(folder);
    assert.equal(library.instructions, 'Be kind.');
    assert.deepEqual(library.skills.map((s) => [s.id, s.description, s.files]), [['triage', 'When asked what goes first', ['notes/levels.md']]]);
    assert.equal(library.readSkill('triage'), 'Start with checkout.');
    assert.equal(library.readSkill('triage', 'notes/levels.md'), 'Levels');
});

test('only the files listed with a skill can be read', () => {
    put('skills/triage/SKILL.md', 'Text');
    put('secret.md', 'secret');
    const library = readLibrary(folder);
    assert.throws(() => library.readSkill('triage', '../../secret.md'), /has no file/);
    assert.throws(() => library.readSkill('../..'), /no skill/);
});

test('a search finds the passage, whatever its accents and case', () => {
    put('references/policy.md', '# Scope\n\nAll products.\n\n# Exceptions\n\nCONTRASTE mínimo: ask the owner.\n');
    put('references/other.txt', 'Nothing about it.');
    put('references/scan.pdf', 'contraste');
    const library = readLibrary(folder);
    assert.deepEqual(library.references, ['other.txt', 'policy.md']);
    const [first] = library.search('contraste MINIMO');
    assert.deepEqual([first.name, first.heading], ['policy.md', 'Exceptions']);
    assert.match(first.text, /ask the owner/);
});

test('a criterion number is one word of a search', () => {
    put('references/a.md', '# 1.4.3\n\nContrast.\n\n# 1.4.11\n\nNon-text contrast.');
    assert.equal(readLibrary(folder).search('1.4.11')[0].heading, '1.4.11');
});

test('a long paragraph is split into passages', () => {
    put('references/a.md', `${'word '.repeat(2000)}needle`);
    const found = readLibrary(folder).search('needle');
    assert.equal(found.length, 1);
    assert.ok(found[0].text.length <= 1500);
});

test('a text without a header is all body', () => {
    assert.deepEqual(readHeader('Just text'), { header: {}, body: 'Just text' });
});
