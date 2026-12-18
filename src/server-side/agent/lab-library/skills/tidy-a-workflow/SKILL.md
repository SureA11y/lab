---
name: tidy-a-workflow
description: Shorten or reorganise a workflow that has grown, without changing what it does. Read it when asked to simplify, clean up, refactor, find repetition, or split a workflow into custom steps.
chats: workflow
---

# Tidying a workflow

The result has to do the same, in the same order, with the same scans and the
same names in the report. Anything that would change that is a suggestion to
make in words, not part of the proposal.

## What to look for, in this order

1. **Runs of steps that are the same but for a value.** Read them whole before
   calling them the same: a timeout, an `optional` or a scan's context that
   differs is a difference. Next to each other, they are a Repeat. Apart, a
   custom step with an input for each value that changes.
2. **A custom step that already does it.** Its steps may be written out again in
   the workflow.
3. **Long stretches with one purpose.** A Group with a title is enough to read
   them, and changes nothing but where variables end.
4. **Custom steps nothing calls, and steps that are off.** Say they are there.
   Remove them only if asked.

## What breaks when steps move

- **Variables.** Steps moved into a Group, a Condition, a loop or a custom step
  may set one that a later step reads. Find each `{var:…}` after the stretch.
  Out of a custom step it needs `exportVars`; out of the others, set it outside.
- **`{var:value}`, `{index}` and `{var:item.…}`** mean the loop around them.
  Inside a custom step, take them as an input.
- **`:ctx`** means the element of the loop around it.
- **The page.** A Repeat starts each turn where the last one ended. If the
  steps went back by address before, keep that inside the loop.
- **Passwords.** Leave their steps where they are when you can. One that moves
  to another place or a custom step keeps `{hidden}`, and the person types it
  again: say so.

## The proposal

- Keep titles, labels and tags as they are.
- Count before and after in the reason: "18 steps become 7 and one custom
  step".
- A small change that removes most of the repetition is better than a perfect
  one that touches everything.
