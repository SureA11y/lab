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

## Links to follow

`crawlQueue` visits pages and finds more. Its steps run on each page; what it
knows of the page is `{var:crawl_url}`, `{var:crawl_depth}`. Set `maxPages`, and
`include` or `exclude` patterns, so it ends.

## A report for each

When each item should have a report of its own (a site, a country, a customer),
it is the Batch section's rows and not a Repeat: each row has a name, a URL and
variables read as `{var:name}`. Rows are set in the Batch section by the person.
