---
name: how-a-run-works
description: How a workflow runs - the order of steps, the page each step finds, variables and where they end, loops one at a time or several at once, custom steps, merged scans, what fails and what goes on, the run settings and Batch rows, and the report it makes. Read it to explain what a workflow will do, to judge a design before it runs, or when a step does not do what the reader expected.
chats: workflow
---

# How a run works

## Steps and the page

- Steps run one after another on one page, starting at the starting address
  with the run settings: viewport, colors, language and the rest. A step finds
  the page as the steps before it left it: what they opened stays open, what
  they scrolled stays scrolled.
- `navigate` to an address that differs only after `#` does not reload the
  page; `refresh` does. CSS from `injectCss` lasts until the page loads again.
- A step that fails stops the run, unless it is `optional`. In a loop,
  `continueOnIterationError` ends only that item and goes on to the next.

## Variables

- `{var:name}` reads a variable when the step runs. Batch rows, `getText`,
  `getCount` and `setVar` set them.
- A variable set inside a loop item, a branch of a Condition, or a Group ends
  with it. Set what later steps need before, or outside.
- A custom step sees the caller's variables, and its inputs over any of the
  same name. What it sets ends with it, except what the call's `exportVars`
  name.

## Loops

- `forEachElement` collects what `targetSelector` matches, then runs its steps
  for each; `:ctx` is the current element. `repeat` goes over a list or a count;
  `crawlQueue` follows links.
- With `concurrency` above 1, items run that many at once, each on a page of its
  own that opens the loop's starting page as it was: session, size, colors,
  injected CSS. Each item has its own variables. Items must be found again on a
  fresh page; items inside an outer loop's item run one at a time anyway. The
  run lasts as long as the slowest worker.

## Scans and the report

- Each `a11yScan` is one scan in the report, named by its `label`. A
  `mergedScan` makes the scans inside it one scan with a context each, such as
  desktop and mobile.
- The report lists scans in the order of the steps and loop items, as if every
  loop ran one item at a time, whichever finished first: runs of two versions
  of a site line up for comparison.
- Expected scans, in the run settings, only drives the progress estimate. It
  counts the scans the steps make, before merging.

## Batch rows

- Each row is a run of its own, with its name, its address and its variables,
  and a report of its own. Rows run at the same time in the queue, each with
  its own loop workers: three rows with `concurrency` 8 are 24 pages.

## When it does not do what was expected

- A selector that matches nothing in a loop gives no items, not a failure.
- `waitForSelector` waits for the first element its selector matches to be
  visible. When that one is hidden (a link in a closed group of a menu), it
  waits its whole timeout and fails, even if others are on screen: wait for a
  visible one, or set `visible: false` to wait only for it to be there.
- A label with a `{var:…}` that was never set shows it empty.
- A wait of a fixed time is too short on a slow day and too long on a fast one.
  Wait for what the page needs instead.
