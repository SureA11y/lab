'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LAB_FOLDER, extraFolder, forChat, readHeader, readLibraries, readLibrary } = require('./library');

let folder;
const put = (name, text) => {
    const file = path.join(folder, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
};
beforeEach(() => { folder = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-library-')); });
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

test('the lab\'s library is read alone, and a folder A11Y_AGENT_DIR names is added to it', () => {
    assert.equal(extraFolder({ XDG_CONFIG_HOME: '/c' }), null);
    assert.equal(extraFolder({ A11Y_AGENT_DIR: folder }), folder);
    const lab = readLibraries({});
    assert.deepEqual(lab.folders, [LAB_FOLDER]);
    assert.ok(lab.skills.some((s) => s.id === 'scan-well'));

    put('instructions.md', 'Be kind.');
    put('skills/scan-well/SKILL.md', '---\nname: scan-well\ndescription: Ours\n---\nOur way');
    put('skills/triage/SKILL.md', '---\nname: triage\ndescription: Priorities\n---\nCheckout first');
    put('references/policy.md', '# Scope\n\nAll products.');
    const both = readLibraries({ A11Y_AGENT_DIR: folder });
    assert.deepEqual(both.folders, [LAB_FOLDER, folder]);
    assert.equal(both.skills.filter((s) => s.id === 'scan-well').length, 1);
    assert.equal(both.readSkill('scan-well'), 'Our way');
    assert.match(both.readSkill('design-custom-steps'), /^# Designing custom steps/);
    assert.equal(both.readSkill('triage'), 'Checkout first');
    assert.match(both.instructions, /Be kind\.$/);
    assert.equal(both.search('scope')[0].name, 'policy.md');
});

test('a skill goes to the chats its header names, and to every chat when it names none', () => {
    put('skills/plan/SKILL.md', '---\nname: plan\ndescription: Plans\nchats: report, comparison\n---\nPlan');
    put('skills/tone/SKILL.md', '---\nname: tone\ndescription: Tone\n---\nTone');
    put('skills/steps/SKILL.md', '---\nname: steps\ndescription: Steps\nchats: workflow\n---\nSteps');
    const library = readLibrary(folder);
    const ids = (chat) => forChat(library, chat).skills.map((s) => s.id);
    assert.deepEqual(ids('report'), ['plan', 'tone']);
    assert.deepEqual(ids('comparison'), ['plan', 'tone']);
    assert.deepEqual(ids('workflow'), ['steps', 'tone']);
    assert.throws(() => forChat(library, 'report').readSkill('steps'), /no skill "steps"/);
    assert.equal(forChat(library, 'workflow').readSkill('steps'), 'Steps');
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
