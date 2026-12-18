---
name: scan-well
description: Decide what to scan and how - views and states, sizes and color schemes, merged scans, context and exclude, names and tags. Read it when a workflow's scans are the question.
chats: workflow
---

# Scanning well

## What deserves a scan

Each page, and each state a person meets on it: a menu or dialog open, results
shown, a form with its errors, an empty list. A state nobody scans is where
problems stay. The same view twice, with nothing changed, is noise.

## Several contexts of one view

Sizes, and light and dark, are contexts of a view. Inside a **Merged scan** the
report counts the view once, and each failure says in which contexts it shows:

```json
{ "actions": [{ "type": "mergedScan", "label": "Cart", "actions": [
  { "type": "a11yScan", "label": "Desktop" },
  { "type": "setViewport", "preset": "mobile" },
  { "type": "a11yScan", "label": "Mobile" },
  { "type": "setViewport", "preset": "default" },
  { "type": "setColorScheme", "colorScheme": "dark" },
  { "type": "a11yScan", "label": "Dark" },
  { "type": "setColorScheme", "colorScheme": "default" }
] }] }
```

## Names and tags

- The label is what the reader of the report sees: "Cart, with an error", not
  "scan 3". In a loop, put the item in it: `"label": "{var:value}"`.
- Tags are for filtering: a size, a language, a part of the site. Use the same
  words everywhere.

## Ready to scan

- `waitForSelector` in the scan, on content that loads late.
- `context` for one part of the page, such as a dialog. A context that matches
  nothing scans nothing.
- `exclude` for what is not yours to fix, such as a third party's widget.
- Leave `profile` out unless asked: it is WCAG 2.2 AA. Leave the other fields
  out when their default will do.
