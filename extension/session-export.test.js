'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { toCsv, toHtml, csvCell, csvRows } = require('./session-export.js');

const payload = {
    scans: [{
        label: 'Products',
        url: 'https://shop.example/products',
        profile: { id: 'wcag22-aa', label: 'WCAG 2.2 AA' },
        canonical: {
            findings: [
                {
                    outcome: 'fail', severity: 'serious', ruleId: 'wcag-1.1.1-non-text-content',
                    title: 'Non-text content', wcag: { sc: ['1.1.1'] }, helpUrl: 'https://www.w3.org/WAI/WCAG22/Understanding/non-text-content',
                    occurrences: [
                        { target: ['img.bag'], html: '<img src="bag.svg">', failureSummary: 'No alt', hint: 'Add an alt attribute.' },
                        { target: ['img.shoe'], html: '<img src="shoe.svg">', failureSummary: '=HYPERLINK("x")' }
                    ]
                },
                { outcome: 'cantTell', severity: 'moderate', ruleId: 'wcag-2.4.7-focus-visible', title: 'Focus visible', occurrences: [{ target: ['a'] }] },
                { outcome: 'pass', ruleId: 'wcag-2.4.2-page-titled', title: 'Page titled', occurrences: [] }
            ]
        }
    }]
};

describe('session export: CSV', () => {
    test('one row per element of the failures and the questions, none for passes', () => {
        const rows = csvRows(payload);
        assert.deepEqual(rows.map((r) => [r.outcome, r.element]), [['Failure', 'img.bag'], ['Failure', 'img.shoe'], ['Needs review', 'a']]);
        assert.equal(rows[0].profile, 'WCAG 2.2 AA');
        assert.equal(rows[0].howToFix, 'Add an alt attribute.');
    });

    test('a header, a byte-order mark, and CRLF lines', () => {
        const csv = toCsv(payload);
        assert.ok(csv.startsWith('﻿Scan,Page,Checked against,Outcome,Impact,Why this impact,Rule,Title,WCAG,Element,HTML,What is wrong,How to fix\r\n'));
        assert.equal(csv.trim().split('\r\n').length, 4);
    });

    test('each element its own impact where its rule grades them, and why; the rule\'s otherwise', () => {
        const why = 'The word can usually still be read.';
        const rows = csvRows({ scans: [{ url: 'https://shop.example/', canonical: { findings: [{
            outcome: 'fail', severity: 'serious', ruleId: 'text-spacing-content-loss', title: 'Text spacing',
            occurrences: [
                { target: ['p.cut'], severity: 'moderate', severityBasis: { key: 'wordEnd', why } },
                { target: ['p.lost'], severity: 'critical', ruleSeverity: 'moderate', severityBasis: { key: 'wordEnd', why } },
                { target: ['p.other'] }
            ]
        }] } }] });
        assert.deepEqual(rows.map((r) => [r.element, r.severity, r.severityWhy]), [
            ['p.cut', 'Moderate', why],
            ['p.lost', 'Critical', ''],
            ['p.other', 'Serious', '']
        ]);
    });

    test('quotes what needs quoting and keeps a formula as text', () => {
        assert.equal(csvCell('a,b'), '"a,b"');
        assert.equal(csvCell('say "hi"'), '"say ""hi"""');
        assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
        assert.match(toCsv(payload), /"'=HYPERLINK\(""x""\)"/);
    });
});

describe('session export: HTML', () => {
    const html = toHtml(payload, { generatedAt: new Date('2026-11-29T10:00:00Z') });

    test('is one document, its counts and findings in it', () => {
        assert.match(html, /^<!doctype html>/);
        assert.match(html, /<html lang="en">/);
        assert.match(html, /<strong>2<\/strong>|<strong>1<\/strong>/);
        assert.match(html, /Non-text content/);
        assert.match(html, /Focus visible/);
        assert.doesNotMatch(html, /Page titled/, 'passes are counted, not listed');
    });

    test('escapes what the page gave it', () => {
        assert.match(html, /&lt;img src=&quot;bag\.svg&quot;&gt;/);
        assert.doesNotMatch(html, /<img src="bag\.svg">/);
    });

    test('links only to http(s) and embeds only image data', () => {
        const hostile = toHtml({ scans: [{ url: 'javascript:alert(1)', screenshot: { dataUrl: 'javascript:x' }, canonical: { findings: [] } }] });
        assert.doesNotMatch(hostile, /href="javascript:/);
        assert.doesNotMatch(hostile, /src="javascript:/);
    });

    test('says what automated checks cannot', () => {
        assert.match(html, /not a claim that it conforms/);
    });
});

describe('session export: in the results language', () => {
    const I18N = require('../src/shared/ui-i18n.js');
    const catalog = require('./locales/de.json');
    const de = I18N.createI18n({ locale: 'de', catalogs: { de: catalog } });

    test('the report\'s own words, its lang and its date, in German; the findings as they are', () => {
        const html = toHtml(payload, { generatedAt: new Date('2026-05-04T10:00:00Z'), i18n: de });
        assert.match(html, /<html lang="de">/);
        assert.match(html, /<title>Barrierefreiheitsbericht, 2026-05-04<\/title>/);
        assert.match(html, />Fehler</);
        assert.match(html, />Zu prüfen</);
        assert.match(html, /1 Seite gescannt · 1 Fehler/);
        assert.doesNotMatch(html, /Needs review|Learn more|How to fix/);
    });

    test('the spreadsheet\'s column names and outcomes in German', () => {
        const csv = toCsv(payload, { i18n: de });
        assert.ok(csv.startsWith('﻿Scan,Seite,Geprüft nach,Ergebnis,Auswirkung,Warum diese Auswirkung,Regel,Titel,WCAG,Element,HTML,Was falsch ist,So beheben Sie es\r\n'));
        assert.match(csv, /,Nicht erfüllt,Schwerwiegend,/);
    });

    test('without a translator, English, as before', () => {
        assert.match(toHtml(payload), /<html lang="en">/);
    });
});

describe('session export: each element\'s own impact', () => {
    test('the report lists the elements of most impact first, each with its impact and why, in the file\'s language', () => {
        const graded = JSON.parse(JSON.stringify(payload));
        graded.scans[0].canonical.findings[0].occurrences[1] = {
            ...graded.scans[0].canonical.findings[0].occurrences[1], severity: 'serious', severityBasis: {key: 's', why: 'It names a product.'}
        };
        const html = toHtml(graded);
        assert.ok(html.indexOf('img.shoe') < html.indexOf('img.bag'), 'the graded element first');
        assert.match(html, /<code class="sel">img\.shoe<\/code><span class="pill sev-serious"><span class="visually-hidden">Impact: <\/span>Serious<\/span>/);
        assert.match(html, /<div class="node-detail node-severity"><strong>Why this impact:<\/strong> It names a product\.<\/div>/);
        const I18N = require('../src/shared/ui-i18n.js');
        const de = I18N.createI18n({ locale: 'de', catalogs: { de: require('./locales/de.json') } });
        assert.match(toHtml(graded, { i18n: de }), /Warum diese Auswirkung:<\/strong> It names a product\./);
    });
});
