# Workflow chat: design notes

> Status: **steps 1 to 3 are built** (how to use it: `docs/report-chat.md`).
> Finding the values on a page is proposed. It is the report chat's panel,
> agents, settings and skills folder (`docs/design/report-chat-design.md`).

A chat that helps to build a workflow. The reader says what it has to do and
gives the selectors, texts and addresses; the agent does the abstraction: which
steps, what becomes a custom step, its inputs, what calls what. It is for the
workflows that are hard to write by hand, where custom steps take inputs, call
other custom steps and run inside a loop.

It does not look at the site. What it was not given it asks for, or leaves
empty and says so.

## What it is asked

- **Build**: "A custom step that opens a menu by its name and scans it, then
  use it for Account, Cart and Help."
- **Abstract**: "These twelve steps repeat with another selector. Make them one
  custom step."
- **Change**: "Give the login an input for the language, and pass it from every
  call."
- **Explain**: "What does this custom step need, and who calls it?"
- **Mend**: "The search button is now `#find`. Change it wherever it is used."

## An example

> Scan each section of the menu on desktop and mobile. The sections are
> Account, Cart and Help.

The agent has the names but not the menu's button, so it asks for it, or
proposes the steps with that gap:

```json
{
  "customSteps": [
    {
      "id": "scan-at-size",
      "name": "Scan at a size",
      "inputs": [{ "name": "size", "required": true }, { "name": "label", "required": true }],
      "actions": [
        { "type": "setViewport", "preset": "{var:size}" },
        { "type": "a11yScan", "label": "{var:label}, {var:size}" }
      ]
    },
    {
      "id": "scan-menu-section",
      "name": "Scan a menu section",
      "inputs": [{ "name": "section", "required": true }, { "name": "menuButton", "required": true }],
      "actions": [
        { "type": "click", "selector": "{var:menuButton}" },
        { "type": "clickByText", "labelText": "{var:section}" },
        {
          "type": "repeat", "itemsText": "desktop-lg\nmobile",
          "actions": [
            { "type": "runCustomStep", "customStepId": "scan-at-size", "argsJson": { "size": "{var:value}", "label": "{var:section}" } }
          ]
        }
      ]
    }
  ]
}
```

The workflow then has one Repeat over the three sections that calls
`scan-menu-section`. The gap is one value in one place, `menuButton`, and not a
selector missing from six steps.

## Knowing the steps

Its worth depends on knowing every step as well as someone who uses the lab
daily: which one fits, how its fields work together, what is already there to
reuse. A model does not know this lab's steps, and guesses names that sound
right. So it is given them, in three parts.

**1. Every step kind and every field, always.** Written out from
`src/workflow/action-definitions.js`, with the descriptions, defaults and
options, they are about 44,000 characters. That fits in what goes with every
message, at the start, where it does not change and is reused from one message
to the next. The agent never has to guess that a step or a field exists, and a
step added to the lab is known to it the same day. The examples of a kind (81
in all) come with a tool.

**2. How to choose.** The definitions say what each step does, and little on
when to prefer it. A guide has to be written, short and by decision:

| To decide | Such as |
| --- | --- |
| Which of several steps | Click by text or by selector; wait for an element rather than for a time; If, If URL or Switch |
| Which way to repeat | A Repeat over a list when the values are known, For each element when the page has them, a crawl when they are links to follow, batch rows when each is a report of its own |
| What to reuse | A Group, a custom step, a custom step with inputs, or one with a place for the call's steps |
| How values travel | Inputs, variables, `exportVars`, what a custom step can read of its caller |
| What to scan | When a Merged scan is right, what to wait for first, the scan's context and tags |

It is written for people too: `docs/choosing-steps.md`.

The guide that goes with every message stays at a page. What takes longer to
explain is a **skill**, read when the task calls for it:

| Skill | For |
| --- | --- |
| `how-a-run-works` | What a run does: order, page, variables, loops, scans, report, batch rows |
| `design-custom-steps` | Where to cut, naming, inputs and defaults, places, `exportVars`, one custom step calling another |
| `repeat-over-data` | Lists, elements of the page, crawls and batch rows, and passing each value down |
| `tidy-a-workflow` | Finding what repeats, and moving it to custom steps without changing what runs |
| `speed-up-runs` | Fast and steady runs: loop items at once, balanced loops, waits |
| `sign-in-and-state` | Logging in, cookie banners, waiting, going back to a known page between scans |
| `scan-well` | What to wait for, context, tags, sizes and color schemes, merged scans |

These come with the lab, in `src/server-side/agent/lab-library/skills/`, which
every chat reads; their `chats: workflow` keeps them to this one. A folder that
`A11Y_AGENT_DIR` names is read as well, and a skill there with the same name is
used in place of the lab's, so a team can have its own way. Each
one's examples are run through the checks in the tests, so a change to a step
cannot leave a skill teaching something that no longer works.

A skill is written when the requests below show the agent needs it, and stays
only if they go better with it.

**3. The workflow it is working on**: a line per step with its number, kind,
title and main field; each custom step whole when few, or with its inputs, its
places and who calls it; the variables set and read; the batch, with its rows
whole while they fit. So it can say "you already
have `log-in`, it only needs an input for the language".

| Tool | Gives |
| --- | --- |
| `read_steps` | Steps or a custom step, whole |
| `read_batch_rows` | Batch rows that the outline leaves out for their length |
| `read_examples` | The examples of a kind of step |
| `propose_changes` | Hands over a proposal, which the app checks and shows |

`read_skill` and `search_documents` stay, so a team's conventions (how custom
steps are named, which profile a scan uses) and its own good examples can go in
the skills folder.

### Knowing whether it knows

A set of requests with what a good answer has, run with the real agent when the
guide, the model or the steps change. Not the exact steps, which can be right in
several ways, but what can be checked:

- it passes the checks at the first try, and after being told its mistakes;
- it uses the step expected (a Repeat and not three copies, For each element
  and not a list of made-up names);
- it reuses the custom step that is there;
- it asks for what was left out, and makes up no selector;
- it leaves alone a workflow that needs no custom step.

They are in `src/server-side/agent/workflow/trial-requests.js`, and `trial.js`
beside it runs them on the account signed in.

## A proposal

`propose_changes` carries edits and not a whole workflow, so what it does not
name stays as it was:

- custom steps to add, to replace by id, or to remove;
- steps to insert, replace, move or remove, or whose fields to change, by their
  number in the outline;
- the batch: rows to add, change by number, remove or write anew, the run name
  and whether it is on;
- one or two sentences on what the whole proposal does and why.

**What is missing** is not a part of its own: the app finds each `{ask:…}` in
the result ([Gaps](#gaps)).

The app applies it to a copy and checks the result before showing anything:

1. The run spec schema in its strict form, and the checks every run passes
   (`src/server-side/step-check.js`).
2. What those do not look at, so that it only shows when a run gets there:
   - custom steps that call each other in a circle;
   - a call without a required input, or with it empty, or with one the custom
     step does not have;
   - a `{var:name}` nothing sets;
3. The batch, as the Batch section checks it: names that repeat, addresses,
   variables that a loop or a step would hide, and ones only some rows set.

These would help a workflow written by hand too, so they belong in the shared
checks and not in the chat.

Problems go back to the agent, twice at most. What is left is shown with the
proposal.

## Gaps

A missing value is never made up. The agent asks when the answer changes the
shape of the steps ("Is the menu opened by a button, or always there?"), and
leaves a gap when it is only a value.

A gap is written `{ask:what it is}` in the field, as a variable is
`{var:name}`, so it can be part of a longer value. The proposal lists each once,
with a box to fill it there. Those still empty when the steps are added show as
an error on their step, or in the Batch section, and the run waits for them.

## Suggesting custom steps

It suggests one when:

- the same steps, or the same but for a value, are there twice or more;
- a group has a purpose of its own that another workflow would want: log in,
  accept the cookies, open a menu;
- a custom step that exists already does it, perhaps with one input more. This
  goes before adding another.

It does not for steps used once with nothing to vary: a Group says what they
are and is easier to read. It prefers a Repeat over a list to many calls that
differ in a value, and no more than two custom steps deep unless asked.

Changing a custom step changes all its calls, so the proposal lists them, and
updates those that need a new input.

## In the panel

The Run workflow section has two things to ask about, so the panel has a switch at
its top there: **Workflow** and **Results**, each with its own conversation. It
goes to Results when a run ends, unless something is being written.

A proposal is a card in the conversation: what it adds, changes and removes, as
an outline with the custom steps first, the gaps to fill, and any problem left.
**Apply to the workflow** does it; **Discard** leaves everything as it was.
The first new step is brought into view, and focus stays in the card, on
**Undo**.

If the workflow was edited after the agent read it, the card says so and asks
for a new proposal instead of writing over the edit.

**Undo takes back a whole proposal.** The workflow and the custom steps keep
separate histories, and the batch has none, so the card has an undo of its own
that restores the three, while none has changed since.

## Limits

- It changes nothing until the proposal is accepted, and never starts a run or
  a dry run.
- A password's value is not sent where the step, the field or the name tells it
  is one ([what that misses](../../SECURITY.md#what-leaves-the-computer)): the
  outline says the step has one. The same
  goes for an input or variable passed to one. The agent adds the step and the
  reader types the value, or it reads it from an environment variable.
- A secret in an address is hidden too, and goes back only in an address of the
  same site.
- Addresses, selectors, texts and titles in the workflow, and its batch rows
  with their variables, are sent to the agent's provider, and the panel says so.

## Steps

1. **The checks** between custom steps, for every workflow.
2. **Build, abstract and change**: the definitions, the guide, the skills, the
   outline, the tools, the proposal with its gaps, adding and undoing it, the
   switch in the panel.
3. **Mend from a run**: the steps that failed in a run or a dry run, and why,
   go to the agent with the workflow.
4. **Finding the values**, if it turns out to be needed: the lab opens a page
   and the agent looks for the selector. It needs rules of its own on which
   sites it may open and what of a page is sent.

Step 2 starts with the definitions, the guide and the set of requests, tried
from the command line, before any of the panel: if the steps it writes are not
good, nothing around them matters.

## Left out

- Starting runs, or saving a configuration.
- Sharing custom steps between workflows: loading and appending a configuration
  does it.
