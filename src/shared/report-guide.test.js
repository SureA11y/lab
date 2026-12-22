'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');

const { GUIDE_FOLDER, MARKS, PLACES, READERS, forReader, readGuide } = require('./report-guide');
const { libraryTools, procedureTool, reportTools } = require('../server-side/agent/report-tools');
const { readLabLibrary } = require('../server-side/agent/library');

const FILES = fs.readdirSync(GUIDE_FOLDER).filter((file) => file.endsWith('.md'));
const digest = { version: 1, kind: 'report', totals: {}, scans: [], rules: [], findings: [], texts: [] };
const CHAT_TOOLS = [...reportTools(digest, readLabLibrary()), procedureTool(), ...libraryTools(readLabLibrary())].map((tool) => tool.name);

test('each reader keeps its own text, inline or on lines of its own, and not the other\'s', () => {
    const text = 'Count <chat>with count_findings</chat><kit>by rule</kit>.\n<chat>\n- In the panel.\n</chat>\n<kit>\n- In the files.\n</kit>\nEnd.';
    assert.equal(forReader(text, 'chat'), 'Count with count_findings.\n- In the panel.\nEnd.');
    assert.equal(forReader(text, 'kit'), 'Count by rule.\n- In the files.\nEnd.');
    assert.throws(() => forReader(text, 'app'), /No reader "app"/);
});

test('the kit keeps what is for where it is read, a zip or a single file, marks inside marks too', () => {
    const text = '<kit>Open <zip>`agent/`</zip><single>the zip</single>.</kit>';
    assert.equal(forReader(text, 'kit'), 'Open `agent/`.');
    assert.equal(forReader(text, 'kit', 'single'), 'Open the zip.');
    assert.equal(forReader(text, 'chat', 'single'), '');
    assert.throws(() => forReader(text, 'kit', 'folder'), /No place "folder"/);
});

test('every file of the guide leaves no marks for either reader', () => {
    for (const file of FILES) {
        const raw = fs.readFileSync(`${GUIDE_FOLDER}/${file}`, 'utf8');
        for (const who of MARKS) assert.equal((raw.match(new RegExp(`<${who}>`, 'g')) || []).length, (raw.match(new RegExp(`</${who}>`, 'g')) || []).length, `${file}: <${who}>`);
        for (const reader of READERS) for (const where of [...PLACES, ['zip', 'ordered'], ['zip', 'variants']]) assert.doesNotMatch(readGuide(file, reader, where), /<\/?(chat|kit|zip|single|ordered|variants)>/, `${file} for ${reader} in ${where}`);
    }
});

test('the kit names none of the chat\'s tools or its panel', () => {
    assert.ok(CHAT_TOOLS.includes('count_findings') && CHAT_TOOLS.includes('write_plan'));
    for (const file of FILES) {
        const kit = readGuide(file, 'kit');
        for (const name of [...CHAT_TOOLS, 'leftOut', 'panel']) assert.ok(!kit.includes(name), `${file} names ${name}`);
    }
});

test('the chat reads the guide\'s skills from the lab\'s library', () => {
    const lab = readLabLibrary();
    for (const id of ['explain-results', 'prioritise-fixes']) {
        const skill = lab.skills.find((s) => s.id === id);
        assert.deepEqual(skill.chats, ['report', 'comparison']);
        assert.match(lab.readSkill(id), /^# /);
        assert.ok(readGuide(`${id}.md`, 'chat').endsWith(`${lab.readSkill(id)}\n`));
    }
});
