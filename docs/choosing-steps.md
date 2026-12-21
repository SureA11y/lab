# Choosing steps

How to pick between the steps that could do a job. What each step does, with
every field, is in the [step reference](step-definitions.html).

## Finding the element

- **Click by text** when the text is what identifies it, with a selector to
  narrow where to look. **Click** with a selector when the text changes, repeats
  or is in several languages.
- A selector goes by an id, a role, a name or a data attribute before a class,
  and by a class before a position in the page.
- Something that shows only sometimes, such as a cookie banner, goes inside a
  **Condition** on *This element is on the page*. `optional: true` also goes on without it,
  but hides a click that broke.

## Waiting

- **Wait for selector** on something that is there only when the page is ready:
  the content, not its container. **Wait** for a number of milliseconds only
  when there is nothing to wait for, such as an animation.
- After a click that opens or loads something, wait before the next step that
  needs it. A scan can do its own waiting with *Wait for an element*.

## Choosing a branch

- **Condition**: whether an element is there, or what a variable holds.
- **URL condition**: one part of the address.
- **Switch**: one value against three cases or more.
- **Skip iteration**: in a loop, to leave an item out without wrapping all its
  steps in a condition.

## Repeating

| What you have | Use |
| --- | --- |
| A list you know: names, sizes, languages, addresses | **Repeat** with *Or once for each line* |
| A number of times | **Repeat** with *Times to repeat* |
| Elements the page has, however many | **Iterate** (`forEachElement`), with `:ctx` for the current one |
| Pages found by following links | **Crawl queue** |
| The same workflow for several sites or users, a report each | **Batch** rows, outside the workflow's steps |

In a Repeat's list each line is an item. A line of plain text is read as
`{var:value}`. A line such as `{"name": "Cart", "url": "/cart"}` is read as
`{var:item.name}` and `{var:item.url}`: never `{var:name}`.

## Variables

- Set by **Set variable**, **Get text** and **Count elements**, and read as
  `{var:name}` in any text field.
- What is set inside a Group, a Condition, a URL condition, a Switch, a Repeat,
  an Iterate or a Crawl ends with it, even when it changes a variable from
  outside. Set it before, or outside.
- A custom step reads its inputs, and also the variables of whoever calls it.
  Rely on the inputs: the call then says what the custom step needs.
- A custom step that works out a value for its caller says so: list it in the
  call's *Variables to pass back*.

## Group, custom step or copy

- **Group**: steps that belong together and run in one place.
- **Custom step**: steps used twice or more, or with a purpose of their own
  that another workflow would want.
- **An input**: what changes from one call to another. What never changes stays
  in the custom step.
- **A place for steps** (`slots`): when a call needs steps of its own in the
  middle, and not just another value.
- **Repeat around one call**, rather than many calls that differ in a value.

## Scans

- One scan for each view worth a report: a page, or a state of it, such as a
  menu open or a form with its errors showing. Give it a name a reader knows.
- **Merged scan** around the scans of the same view in several contexts (sizes,
  light and dark): the report counts the view once.
- *Context* checks one part of the page, so shared headers and footers are not
  found again in each scan. Scan the whole page at least once.
