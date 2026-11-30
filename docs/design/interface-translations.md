# Interface translations — design notes

The extension's interface in the language its user reads: its buttons,
labels, messages and dialogs in English, German, Spanish, French or Japanese,
the same five languages its findings come in. Built so that a change to the
interface costs little translation work, a missing translation never breaks a
view, and the lab and the exported report can take it up later without
changing how it works.

## 1. What is translated, and what is not

| Text | Its language |
|---|---|
| The extension's interface: popup, DevTools panel, dialogs, status messages, the labels it draws on the page | **Interface** language (Settings), the browser's own until one is chosen |
| Findings: rule titles, what failed, how to fix it, how to check it | **Results** language (Settings), the interface's until one is chosen. Core writes them (its message files, `engines/vendor/i18n`) |
| A session exported as HTML or CSV | **Results** language: its headings, labels and the CSV's column names, as a document is for its readers |
| The extension's name and description, in the browser and the stores | The browser's language (`extension/_locales`, the browsers' own i18n) |
| Notes on how a scan ran ("the page was still loading") | **Interface** language, from the values the note keeps beside its English message |
| "Where the failures are", in the DevTools panel | **Interface** language |
| The lab session file (JSON) | Data: nothing to translate |
| The lab app and its exported report | English (phase 4, a decision of its own) |
| What the engine measured (`What the engine found:` field names), developer errors under "Technical details" | English: engine data and diagnostics |

Both settings live in the extension's local storage (`uiLanguage`,
`resultsLanguage`), so they outlast a browser restart; the other settings are
kept per browser session.

## 2. How it works

`src/shared/ui-i18n.js`, a shared module like the others (copied to the
extension by `build:extension-shared`, `globalThis.A11Y_UI_I18N` in a page,
`require` in Node):

- **English is the key.** Code says `t('Scan page')`; a language's catalog
  (`extension/locales/<lang>.json`) maps that English to its own. A string a
  catalog lacks shows in English. The code stays readable, and the change to
  existing code is wrapping each string in `t()`.
- **Values by name**: `t('Kept highlighted: {name}.', { name })`.
- **Plurals in ICU MessageFormat's syntax**, the one translation tools know:
  `t('{count, plural, one {# scan} other {# scans}}', { count })`. The
  English key holds English's forms, so English needs no catalog; each
  language's entry holds its own forms, chosen by `Intl.PluralRules`
  (French counts 0 as one; Japanese has one form). Counts are formatted by
  `Intl.NumberFormat` (1,200 / 1.200 / 1 200).
- **Static markup is translated as it loads** (`translateMarkup`): every text
  and every `aria-label`, `title`, `placeholder` and `alt` in `ui.html` is
  looked up by its English. What must stay as written says so with HTML's own
  `translate="no"` (standard names like WCAG 2.2 and EN 301 549, file
  extensions, the language names, the brand); `code`, `kbd` and `svg` are
  left alone. So `ui.html` needed almost no change.
- **`msg('…')`** marks a string kept in a table (impact names, reasons) where
  it is defined; `t()` translates it where it is shown.

In the extension, `ui-loader.js` reads the interface language, loads its
catalog, translates `ui.html` before it is shown (no English flashes first),
sets `<html lang>`, and leaves `globalThis.A11Y_I18N` for the rest of the
interface. Changing the interface language reloads the popup or panel. The
labels drawn on the page run in the page, which has no translations: the
extension passes them in, translated, with the highlight.

## 3. Keeping it complete

- `npm run i18n:check` lists, per language, the strings a catalog lacks, the
  ones the interface no longer shows, and translations whose placeholders
  differ from their English. `-- --add` adds the missing ones, in English, to
  translate in the file.
- `extension/ui-i18n-catalogs.test.js` fails on any of these, on a plural or
  placeholder a translation leaves unresolved, and on a status, label or text
  set from an English literal without `t()`.
- The key extractor (`src/scripts/i18n-extract.js`) reads the markup as
  `translateMarkup` does and every `t('…')`, `tr('…')` and `msg('…')` in the
  scripts.
  Keys are single-quoted literals, so it can find them: a key built at run
  time is invisible to it, and to translators.
- **Pseudo-locale `en-XA`**: every string accented and a third longer,
  `[Ŝçåñ þåĝé ·····]`. Set `uiLanguage` to `en-XA` in the extension's local
  storage: any English left on screen is a string not translated, and what
  overflows or wraps is a layout a longer language breaks. It found the
  dialogs' Close buttons and the page labels in this work, and Close
  wrapping in a narrow header.

## 4. Changing the interface

Wrap new text in `t()` (or `msg()` in a table), in a single-quoted literal,
with values by name and counts in ICU plural form. Write a whole sentence as
one key: word order differs between languages, so a sentence is never built
from translated pieces. Then `npm run i18n:check -- --add` and translate the
new entries, or leave them in English for a translator.

When English wording changes, its key changes: the old translation is
reported as no longer shown, the new string as missing.

## 5. The translations

Written for this change, consistent within each language:

| | Scan | Finding | Session | Failures | Needs review |
|---|---|---|---|---|---|
| de | Scan, scannen | Befund | Sitzung | Fehler | Zu prüfen |
| es | análisis, analizar | hallazgo | sesión | Fallos | Por revisar |
| fr | analyse, analyser | constat | session | Échecs | À vérifier |
| ja | スキャン | 検出結果 | セッション | 不適合 | 要確認 |

German and Japanese should be read by a native speaker familiar with
accessibility testing before a store release; Spanish and French too, if one
is at hand.

## 6. Phases

1. **Done**: the module, the extension's popup and panel, both language
   settings, the pseudo-locale, the checks.
2. **Done**: exports in the results language (`session-export.js` takes a
   translator; without one it writes English, as before); the extension's
   name, description, toolbar title and shortcut description per language
   (`extension/_locales/<lang>/messages.json`, the manifests'
   `__MSG_…__`); the listing in each language
   (`docs/store/listing-translations.md`). The English description was 158
   characters, over the Chrome Web Store's 132: it is now the listing's
   summary.
3. **Done**: the modules shared with the lab.
   - `issue-dispersion-view.js` writes its words with `tr()`: the page's
     translator where there is one (the extension), and otherwise its English
     exactly as before, so the lab, its reports and comparisons are
     unchanged (checked byte for byte on analyses of every pattern). The
     single-report section and its interactions are translated; the
     comparison views are only in the lab and stay English.
   - `scan-notes.js`, and the notes the extension's engine writes, keep
     their values (`params`) beside the English message, which the lab reads
     as before; the extension writes the note from them in the interface's
     language.
   - `a11y-metric-defs.js` is not shown by the extension (it describes the
     metrics the lab computes), so it stays as it is.
4. The lab app and its exported report: thousands of strings, decided on its
   own.
