---
name: repeat-over-data
description: Repeat steps over a list, the elements of a page, links to follow or batch rows, with one loop inside another and values passed down. Read it when something has to happen for each of several things.
chats: workflow
---

# Repeating over data

## A list you know

One item a line. Plain text is `{var:value}`:

```json
{ "actions": [{ "type": "repeat", "itemsText": "en\nes\nfr", "actions": [
  { "type": "navigate", "url": "https://example.com/{var:value}/" },
  { "type": "a11yScan", "label": "Home, {var:value}" }
] }] }
```

Several values an item is an object a line, each value read through `item`:

```json
{ "actions": [{ "type": "repeat", "itemsText": "{\"name\": \"Cart\", \"path\": \"/cart\"}\n{\"name\": \"Help\", \"path\": \"/help\"}", "actions": [
  { "type": "navigate", "url": "https://example.com{var:item.path}" },
  { "type": "a11yScan", "label": "{var:item.name}" }
] }] }
```

## One loop inside another

The inner loop's `{var:value}` and `{var:item.…}` hide the outer loop's. Keep
the outer one in a variable first, or pass it to a custom step as an input:

```json
{ "actions": [{ "type": "repeat", "itemsText": "Account\nCart", "actions": [
  { "type": "setVar", "key": "section", "value": "{var:value}" },
  { "type": "clickByText", "labelText": "{var:section}", "selector": "nav" },
  { "type": "mergedScan", "label": "{var:section}", "actions": [
    { "type": "repeat", "itemsText": "desktop-lg\nmobile", "actions": [
      { "type": "setViewport", "preset": "{var:value}" },
      { "type": "a11yScan", "label": "{var:value}" }
    ] }
  ] }
] }] }
```

## The elements of the page

`forEachElement` goes through what `targetSelector` matches. `:ctx` is the
current element, in `preActions` and `actions`, and not in `iterSetupActions`,
which open what holds the elements. Read what you need from the element in
`preActions`, before a click takes the page away. If the steps leave the page,
come back at the end.

```json
{ "actions": [{ "type": "forEachElement", "targetSelector": ".products h2 a", "limit": 10,
  "preActions": [{ "type": "getText", "selector": ":ctx", "var": "product" }],
  "actions": [
    { "type": "click", "selector": ":ctx" },
    { "type": "waitForSelector", "selector": "#add-to-cart" },
    { "type": "a11yScan", "label": "{var:product}", "context": "main" },
    { "type": "goBack" }
  ] }] }
```

- A list that changes as you go needs `dynamic: true`.
- Leave items out with `skipIteration` at the start, not with a condition around
  everything.
- Always set a `limit` where the number could be large.

## Several items at once

`concurrency` (1 to 8) on a `forEachElement` runs that many items at once, each
on a page of its own. What to know before setting it:

- **Each worker starts as the loop's page.** It opens the address the loop
  started on, with its session, size, color scheme and the CSS `injectCss`
  added. Anything an item changes on its page stays on that worker's page only.
- **Variables.** Values set before the loop reach every item. A value set inside
  an item lasts until the item ends, whether items run one at a time or not:
  set what an item needs inside it, and never count on another item's value.
- **Items must be found again on a fresh page.** A worker opens the loop's page
  and looks for its item there. Links with an `href` are found reliably; items
  that only appear after clicks the loop does not repeat are not. Not with
  `dynamic: true`.
- **One level.** Items found inside an outer loop's item (a `targetSelector`
  starting with `:ctx`) run one at a time even with a `concurrency`: put it on
  the outer loop, or make the list flat.
- **Balance.** The run lasts as long as its longest item. Sections of very
  different sizes leave most workers idle at the end; one flat list of the
  pages themselves keeps them all busy:

```json
{ "actions": [{ "type": "forEachElement", "concurrency": 8, "continueOnIterationError": true,
  "targetSelector": "nav a[href]",
  "actions": [
    { "type": "getText", "selector": "nav > ul > li:has(:ctx) > span", "var": "section" },
    { "type": "getText", "selector": ":ctx", "var": "page" },
    { "type": "getText", "selector": ":ctx", "attr": "href", "var": "pageUrl" },
    { "type": "navigate", "url": "{var:pageUrl}" },
    { "type": "refresh" },
    { "type": "a11yScan", "label": "{var:section} - {var:page}" }
  ] }] }
```

- **A `#` address does not reload the page.** Going to `#/a` and then `#/b`
  keeps whatever the first left open (a menu, a dialog). `refresh` after
  `navigate` starts the page clean; CSS from `injectCss` is gone after it, so
  add it again.
- **Order.** The report lists scans in the order of the loop's items, as if they
  ran one at a time, whichever finishes first, so runs of two versions of a site
  line up.
- **Batches multiply it.** Each batch row running at the same time has its own
  workers: three rows at 8 are 24 pages at once.

## Links to follow

`crawlQueue` visits pages and finds more. Its steps run on each page; what it
knows of the page is `{var:crawl_url}`, `{var:crawl_depth}`. Set `maxPages`, and
`include` or `exclude` patterns, so it ends.

## A report for each

When each item should have a report of its own (a site, a country, a customer),
it is the Batch section's rows and not a Repeat: each row has a name, a URL and
variables read as `{var:name}`. Propose the rows and the steps that read them
together, with `batch` in `propose_changes`:

- Keep in the steps what every run does, and in the rows only what differs.
- Set every variable in every row: one left out is empty in that run.
- A row's `url` is where its run starts. When only part of the address differs,
  a variable in the `navigate` step says it better.
- Give each row a name that tells its report from the others.
