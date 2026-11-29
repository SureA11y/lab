# Publishing the extension

What the Chrome Web Store, Microsoft Edge Add-ons and Firefox Add-ons (AMO)
ask for, ready to paste. The images are in [images/](images/), made from the
extension itself by `npm run build:store-assets`; the packages by
`npm run package:extension`.

## Before a release

1. Raise `version` in `extension/manifest.json`, `manifest.chrome.json` and
   `manifest.firefox.json` (all three; the packaging stops if they differ).
   A store refuses a version it has already seen.
2. `npm test`, then `npm run package:extension`:
   `dist/surea11y-extension-<version>-chrome.zip` (Chrome and Edge) and
   `dist/surea11y-extension-<version>-firefox.zip` (Firefox).
3. Load each unpacked build (`dist/extension/chrome`, `dist/extension/firefox`)
   and scan a page: the popup, the DevTools panel, highlighting, export.
4. `npm run build:store-assets` if the interface changed.

Firefox reviewers may ask for the source: the extension's own files are
plain, and its bundles (`extension/engines/vendor/*.min.js`) are built by
`npm run build:extension-shared` from the npm packages in `package-lock.json`.

## The listing

**Name** (the manifests' `__MSG_extName__`, from `extension/_locales`): surea11y – Accessibility Checker

**Summary** (132 characters at most; also the manifests' description, `__MSG_extDescription__`):

> Check pages against WCAG 2.2 and EN 301 549, see each problem highlighted on the page, and export a report.

**Category:** Developer Tools

**Language:** English. The listing in German, Spanish, French and Japanese,
the extension's other languages, is in [listing-translations.md](listing-translations.md).

**Description:**

> surea11y checks the page you are on for accessibility problems, against
> WCAG 2.2 (Level A, AA or AAA) and EN 301 549, with RGAA and WAI-ARIA 1.2
> beside them.
>
> FIND PROBLEMS WHERE THEY ARE
> • Each finding names the criteria it fails, its impact, and the elements it
>   is on.
> • Hover a finding to see its elements highlighted on the page; pin it, or
>   highlight them all, to keep them there while you fix them.
> • Open a finding for each element's selector, markup, picture, what failed
>   and how to fix it.
>
> HONEST ABOUT WHAT A MACHINE CANNOT DECIDE
> • Where a check cannot decide, the finding says "needs review", which way
>   the evidence leans, and the steps to check it by hand. It does not guess.
> • Checked against the W3C's own test cases for accessibility rules (ACT).
>
> WORK THE WAY YOU TEST
> • In the popup, or in its own DevTools panel beside Elements, in light or
>   dark.
> • Scan a whole journey: each page or state joins the session.
> • Export it as an HTML report anyone can open, a spreadsheet with one row
>   per element, or a file for the surea11y lab, which compares runs over time.
> • In English, German, Spanish, French or Japanese: the interface follows
>   your browser's language, and the findings follow the interface, or each
>   one you choose.
> • Move through the findings from the keyboard: J and K, L to show one on
>   the page, P to keep it highlighted.
> • Scan part of a page, leave parts out, or apply CSS while scanning.
>
> PRIVATE BY DESIGN
> Scans run in your browser. Nothing is sent anywhere unless you choose
> "Open in the lab", which sends the session to the lab on your own machine.
>
> Automated checks cover part of WCAG. A page with no failures is not a claim
> that it conforms: review what the extension marks, and check the rest by hand.

**Screenshots** (1280 × 800), in this order:
`images/screenshot-1.png` … `images/screenshot-5.png`

**Promotional images:** `images/promo-small.png` (440 × 280),
`images/promo-marquee.png` (1400 × 560)

**Homepage:** https://github.com/SureA11y/lab

**Support:** https://github.com/SureA11y/lab/issues

**Privacy policy:** [privacy.md](privacy.md). The repository is public, so
once this file is on `main` its address is
https://github.com/SureA11y/lab/blob/main/docs/store/privacy.md
(GitHub shows it formatted, which the stores accept).

## Chrome Web Store: privacy practices

**Single purpose:**

> Check the accessibility of the web page the user is on, and show and export
> the results.

**Permission justifications:**

| Permission | Why |
|---|---|
| `activeTab` | To scan the tab the user is on when they ask for a scan from the popup. |
| `scripting` | To run the accessibility checks in the page, highlight the elements a finding is on, the element picker, and the CSS a user chooses to apply while scanning. |
| `tabs` | To show which page a scan will check (its title and address), to scan the tab a DevTools panel belongs to, and to capture the visible page as the scan's picture. |
| `storage` | To keep the session's scans and the user's settings in the browser between uses. |
| `debugger` | To capture a picture of the whole page, not only what is visible (the DevTools Protocol's `Page.captureScreenshot`). Attached only for that capture, and detached after it. |
| Host permission `<all_urls>` | The user may scan any page, including from the DevTools panel and after the page navigates, where `activeTab` does not reach. |
| Remote code | None. All code is in the package. |

**Data usage:** the extension collects no user data. Tick none of the data
types, and certify that data is not sold, not used for anything unrelated to
the single purpose, and not used for credit-worthiness or lending.

## Firefox Add-ons

**Validate before uploading:** `npx web-ext lint --source-dir dist/extension/firefox`
(Mozilla's own validator, the one AMO runs). It must report no errors. The
warnings it gives, and what to tell a reviewer who asks:

| Warning | Why it is there |
|---|---|
| `debugger.*` is not supported (`fullpage-screenshot.js`) | Chrome's way to picture a whole page. The code checks for the API first and Firefox never reaches it; the Firefox manifest does not ask for the permission. |
| The Function constructor (`engines/vendor/surea11y.browser.min.js`) | surea11y core turns a custom rule given as text back into a function. The extension gives it no such rule, and core catches a browser that refuses it. |
| Unsafe assignment to `innerHTML` | The results are built as HTML from the scan's findings, every value escaped first (`escapeHtml`/`escapeAttr` in the same files). |
| Unexpected global passed as an argument (`workflow-payload-builder.js`) | A shared module's wrapper passing `globalThis` to itself, so it runs in the extension and in Node. |

The extension evaluates no string as code: what it does in a page it does
with named functions (`page-actions.js`, `page-highlight.js`), injected as
functions in Chrome and as their own source, with JSON data, in Firefox.

**Size:** AMO's validator reads no script over 5 MB. The engine bundle stays
under it because it keeps English alone: the other languages findings can be
written in are core's own message files (`engines/vendor/i18n/*.js`, from
`@surea11y/core`), each loaded in the page only when a scan asks for it
(`build:extension-shared`). A test fails if any script grows past the limit
(`store-readiness.test.js`).

- **Add-on ID:** `surea11y-manual-runner@jorge.dev` (in
  `manifest.firefox.json`; it can never change once listed).
- **License:** PolyForm Strict 1.0.0 is not on AMO's list: choose "Other"
  and link [LICENSE](../../LICENSE).
- **Data collection:** none, also declared in the manifest
  (`data_collection_permissions`), as Firefox asks of new add-ons.
