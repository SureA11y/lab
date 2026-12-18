---
name: speed-up-runs
description: Make a run fast and steady without changing what it scans - several loop items at once, balanced loops, waits for something rather than fixed times, pages opened by their address. Read it before designing a loop over many pages or items, when reviewing a workflow, when a run took long, and when asked why it is slow.
chats: workflow
---

# Runs that take long

Use it in two ways. When you design steps, build them this way from the start.
When you read a workflow that is already there, look for what follows; for
what the reader did not ask about, say what it would gain and what it costs,
and propose it only when they want it. Either way, what the run scans, the
names of its scans and their order stay the same.

## What to look for

In the workflow's steps and custom steps, and, when there was a run, in its
message: its time, its scans and its longest steps. A loop that takes most of
the run is where the time is.

- **A loop of independent items running one at a time.** Pages reached by a
  link, products, articles. With `concurrency` (up to 8) that many run at once.
- **A parallel loop whose items differ in size.** Sections of a menu with 3
  pages and with 50: the run lasts as long as the largest, and the other
  workers wait. The loop inside each item (a `targetSelector` with `:ctx`)
  always runs one at a time.
- **Fixed waits.** `wait` of several seconds before every scan adds up over
  hundreds of items. A `waitForSelector` for what the page needs ends as soon
  as it is there.
- **Steps that open what the loop could reach directly.** Clicking through a
  menu to reach each page, when the links have addresses.

## What to propose

**Several at once.** Set `concurrency` on the loop whose items are independent
and found again on a fresh page (see the skill on repeating over data). It is
not for `dynamic: true`, nor for items that only appear after clicks the loop
does not repeat.

**One flat list instead of sections.** Loop over the pages themselves rather
than over the sections and then their pages: every worker stays busy until the
end. What each item read from its section, it reads from the page instead,
such as the section's title through `:has(:ctx)`:

```json
{ "actions": [{ "type": "forEachElement", "concurrency": 8, "continueOnIterationError": true,
  "targetSelector": "nav a[href]",
  "actions": [
    { "type": "getText", "selector": "nav > ul > li:has(:ctx) > span", "var": "section" },
    { "type": "getText", "selector": ":ctx", "var": "page" },
    { "type": "getText", "selector": ":ctx", "attr": "href", "var": "pageUrl" },
    { "type": "navigate", "url": "{var:pageUrl}" },
    { "type": "refresh" },
    { "type": "waitForSelector", "selector": "main h1" },
    { "type": "a11yScan", "label": "{var:section} - {var:page}" }
  ] }] }
```

- The links must be in the page, even in closed groups, for the loop to find
  them all. When a group only adds its links once opened, this does not work.
- A page opened by its address may not look as it does when reached by clicks:
  a menu may keep open what the previous page opened, as `#` addresses do not
  reload. `refresh` starts it clean; add again the CSS an `injectCss` added.
- A wait for something only some pages have (the current item in a menu, after
  a redirect) is `optional`, with a short `timeout`.

**Waits.** Replace a fixed `wait` by a `waitForSelector` of what the scan needs,
and keep a short `wait` only for animations that have no end to wait for.

## What to tell the reader

- The gain, as a rough figure from the run: "the last 15 of its 20 minutes ran
  one section on one page; with a flat list, about 6 minutes".
- What to check after the next run: the same number of scans, the same names,
  nothing in the failures that was not there.
- The cost: more pages at once use more memory, and batch rows multiply it.
