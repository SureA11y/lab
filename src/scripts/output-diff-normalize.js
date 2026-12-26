'use strict';

/**
 * What output-diff.js compares of a file: its text, laid out line by line,
 * without what changes from one run to the next. Only times, run ids, folders,
 * the payload's size and what a picture shows are left out: everything else is
 * the lab's output. visual:diff compares how things look.
 */

const path = require('path');

const VARYING = [
    [/\b\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, '<time>'],
    [/\brun_[0-9a-f]{16}\b/g, '<run>'],
    [/"(durationMs|totalMs|waitedMs)": \d+(\.\d+)?/g, '"$1": "<ms>"'],
    [/\bcompleted in \d+ms\b/g, 'completed in <ms>'],
    // A picture is named after its bytes, which can differ by a pixel.
    [/\b[0-9a-f]{20}\.(png|jpg)\b/g, '<picture>.$1'],
    [/data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+/g, '<picture data>'],
    [/\((\d+(\.\d+)?) [KM]B\)/g, '(<size>)'],
];

/** `dirs`: the folders the run used, which its paths are given without. */
async function comparable(file, buffer, { dirs = [] } = {}) {
    const ext = path.extname(file);
    let text = buffer.toString('utf8');
    if (ext === '.docx') text = await (await require('jszip').loadAsync(buffer)).file('word/document.xml').async('string');
    for (const dir of dirs) text = text.replaceAll(dir, '<dir>');
    const laidOut = (json) => JSON.stringify(JSON.parse(json), null, 1);
    if (/^\.(json|sarif|jsonld)$/.test(ext)) text = `${laidOut(text)}\n`;
    else if (ext === '.jsonl') text = `${text.split('\n').filter(Boolean).map(laidOut).join('\n')}\n`;
    else if (/^\.(html|docx|xml)$/.test(ext)) text = text.replace(/></g, '>\n<');
    for (const [pattern, name] of VARYING) text = text.replace(pattern, name);
    return text;
}

module.exports = { comparable };
