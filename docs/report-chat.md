# The chat: reports and workflows

A chat at the right of the app, where an agent builds workflows with you, and
answers about the report or the comparison in view: what to fix first, which failures are one fix, how to check what needs a
person, how to put it to someone new to accessibility. It works from what the
report already says, and links to the findings it names.

## Set it up

It is on by default, with its button in the header. It uses the plan you already have, with no key to set:
either Claude Code, installed and signed in on your computer, or your ChatGPT
account, signed in to from the chat settings.

If the agent is not installed or not signed in, the panel says what to do.

To turn the chat off:

```
A11Y_AGENT=0 npm start
```

It works only while the server listens on this computer (`HOST` left as it
is): the server has no login, so anyone who could reach it could use your plan.

## Ask

Run a workflow, open a report or compare some, then open the chat. The line
under its title says what it is about. It reads what is in view: scans left out of the report
are left out of the answers. The Queue section has no chat: open one of its results
to ask about it. In the Saved section it is about [what is saved](#about-what-is-saved).

- **Enter** sends, **Shift+Enter** starts a new line, **Escape** closes the
  panel and keeps the conversation.
- **A link in an answer** goes to that finding in the report, or to its row in
  the comparison.
- **A link to a WCAG criterion** goes to the W3C's Understanding page for it,
  whose address the lab gives the agent. The agent itself has no access to the
  web, and does not open or quote it.
- **Stop** ends an answer; what has arrived stays.
- Each report and each comparison has its own conversation. Reloading the page ends them all.

Counts, criteria and severities come from the report. Priorities, groupings and
advice are the agent's opinion, and can be wrong: check them before acting on
them. It does not see the page, only what the report says and, when the HTML
cannot settle something, the pictures of the elements it asks for.

### About a comparison

The answers go by what became of each failing element: new, still failing,
back again, fixed, stopped failing but needing a person, or on a page the last
report did not scan. So they can name a new failure that the comparison counts
under a rule that was already failing. Between variants, they say where each
one fails, with no better or worse.

Elements are matched by rule, page and selector, as in the comparison: one
whose markup moved reads as fixed and new.

### About what is saved

The agent looks in the [Saved section](app.md#saved-results-and-workflows) only when
you let it, in one of two ways:

- **Look in saved**, above the message, in any conversation: a project, the
  entries with none, or everything. It starts at **Nothing** in each new
  conversation.
- **Ask about these**, in the Saved section, with up to 50 entries ticked: the chat is
  about those alone.

It can then find entries, read their results and their workflows, and compare
them as Compare does: "what keeps failing in this project?", "did 3.2 fix what
3.1 had?", or, in Run Workflow, "one like my saved Checkout, for the account
page".

It sees nothing outside what you chose, so a question about one project does not
send another's results. Each answer lists the entries it read. A link to an entry
goes to its row; one to a finding opens its report, asking first when another is
open. It cannot save, change, delete or run an entry, look at the pictures of a
saved result, or write a plan from the Saved section: open the report for those.

### A plan of what to fix

Ask for a plan, a roadmap or a list of issues. The agent decides what goes
together, in what order and why; the counts, pages, elements and criteria are
the report's. Every failure is in an item, or listed as left out.

**Open the plan** shows it in the page, with the chat beside it to go on
asking ("move the contrast ones to Next"). As a **Roadmap** it is for whoever
decides, and as a **List of issues** for whoever fixes, with where, the fix and
how to tell it is done. **Edit** changes any text or phase. What you wrote
stays when the agent writes the plan again: its new text is shown beside yours.

It downloads as Markdown, HTML, or JSON with one issue per item for a script
that files them. **The plan, to open later** saves it whole: with a newer
report or a comparison in view, **Open a saved plan** in an empty chat says
which of its failures are fixed. One that is gone counts as fixed only when its
page was scanned.

## Build a workflow

In the **Run Workflow** section, say what the workflow has to do, with the
selectors, texts and addresses you know:

> Create a custom step that opens a section of the menu by its name and scans
> it on desktop and mobile, and use it for Account, Cart and Help. The links are
> inside #main-menu.

It knows every kind of step, and uses the custom steps you have before it adds
others. It can also shorten a workflow that repeats, add an input to a custom
step and to its calls, or explain what one needs. It works on the steps, the
custom steps and the [batch](app.md#batches-and-the-queue) together: "run this
for each release from 21 to 23" puts a variable in the steps and a row for each
in the Batch section. How it chooses is in
[Choosing steps](choosing-steps.md).

- **The proposal** lists what it adds, changes and removes. Nothing changes
  until **Apply to the workflow**. **Undo** then puts back the steps, the
  custom steps and the batch together, as long as nothing else has changed since.
- **What it was not told** it asks for, in a box of the proposal. It has not
  seen the site, and does not make up a selector. Left empty, it stays marked in
  its step, or in the Batch section when it is a row's, and the run waits for it.
- It is **checked** as a run checks it before you see it. A problem it could not
  put right is listed.
- **Passwords** are not sent: you type them in their step or batch row. One that
  is already there stays when only what is around it changes. You type it again
  when the proposal moves or changes its step, sends its row to another site,
  writes all the rows anew, or goes to a site that the workflow did not have,
  which the proposal names.
- **After a run or a dry run that failed**, ask what went wrong: it has the
  steps that failed and why.

With results in the section, **Workflow** and **Results** at the top of the panel
choose what to talk about, each with its own conversation.

It does not start runs, or change the starting address or the run settings.

## Settings

The button beside **Close** opens them. They are saved as you change them, on
this computer.

- **Agent**: Claude or ChatGPT. One that is not signed in does not take over
  until it is. Changing agent in the middle of a conversation sends the new one
  what was said so far.
- **Model** and **Effort**, kept for each agent. A smaller model is faster and
  uses less of the plan. A lower effort does too where a question needs
  thinking, and changes little in a short report.
- **What goes with every message**, and which of your skills and documents are
  there to be read when a question needs them, with roughly how many tokens
  each takes.

### What an answer takes

Under each answer, a line such as "Read 8,400 tokens (7,200 reused), wrote 650
· 1 step, 7 s", as the agent reports it. A token is a piece of a word. What is
**reused** was sent shortly before and counts for much less; what is
**written** counts for the most, and includes the agent's thinking. Each
**step** is a request of its own, which sends everything again. How it counts
towards your plan depends on the plan.

To use less:

- Start a **New chat** for a new subject: the conversation goes with every
  message. The earlier ones stay above, folded, with their buttons working, and
  are no longer sent. **Undo new chat** goes back, until you send something.
- Leave out of the report the scans you are not asking about.
- Keep `instructions.md` short, as it always goes. What only matters sometimes
  belongs in a skill.

## What is sent

Nothing until you send a message. Then the agent's provider gets your message,
the conversation so far, an outline of the report and the findings the agent
looks up, with their HTML and the pictures it asks for. For a workflow, it
gets its name and starting address, the steps, with their selectors, addresses
and texts, the batch rows, with their names, addresses and variables, the
batch's run name, the run settings, and the times and errors of the last run.
Passwords, and tokens in addresses, are left out where the lab can tell them by
the step or the name. A report can hold personal data or a client's work:
the line under the panel's title names the agent, and opened, the account in use:
check it is the right one. With ChatGPT, OpenAI is asked not to store the messages; a personal account
may have its content used for training, which its Data controls turn off.

Of what is saved, it gets what it reads in the entries you let it look in, with
their names, projects and notes.

The agent can only read what is in view, those entries and the folder below, and propose. It has no
access to your other files, a shell or the web.

Who can use the chat, what is sent and kept, and what it does not protect from:
[Security](../SECURITY.md#the-chat).

## Skills, instructions and documents

Every chat reads one folder in the lab, `src/server-side/agent/lab-library/`.
What is in it comes with the lab:

```
src/server-side/agent/lab-library/
  instructions.md              always given: who it writes for, tone, priorities
  skills/
    design-custom-steps/
      SKILL.md                 read when the question fits its description
      notes.md                 other .md or .txt files the skill can point to
  references/
    policy.md                  searched when a question needs it
```

The lab has no `instructions.md` and no documents yet. Its skills for
reports are in `src/shared/report-guide/` instead, the guide a report's
download carries, so the chat and the download say the same
([design](design/report-guide-design.md)). Its skills:

| Skill | Chats | For |
| --- | --- | --- |
| `prioritise-fixes` | report, comparison | What goes first and why, what is one fix, and the plan |
| `explain-results` | report, comparison | Putting the results to a given reader, and what they cannot say |
| `how-a-run-works` | workflow | What a run does: order, page, variables, loops, scans, report, rows |
| `design-custom-steps` | workflow | Custom steps, their inputs and places |
| `repeat-over-data` | workflow | Lists, elements of a page, links and batch rows |
| `tidy-a-workflow` | workflow | Shortening a workflow without changing what it does |
| `speed-up-runs` | workflow | Fast and steady runs: loops at once, balanced loops, waits |
| `sign-in-and-state` | workflow | Logging in, banners, and a known state between scans |
| `scan-well` | workflow | What to scan, and how |

A `SKILL.md` starts with its name, when to use it, and which chats it is for:

```markdown
---
name: release-gate
description: When asked whether a release can ship.
chats: report, comparison
---

No critical failure may ship. Serious ones need an owner.
```

`chats` takes `report` (a report or its results), `comparison` and `workflow`.
Left out, the skill goes to every chat. Each chat is told only of its own, so a
skill for workflows costs nothing in a chat about a report.

### A folder of your own

`A11Y_AGENT_DIR` names another folder, laid out the same way, which is read
after the lab's: its `instructions.md` is given after the lab's, its documents
are searched with the lab's, and a skill with the name of one of the lab's is
used in its place. Keep there what does not belong in the lab's repository,
such as a client's documents or a team's own way of working.

```
A11Y_AGENT_DIR=~/my-team/agent npm start
```

Both folders are read at each message, so a change applies to the next one.
Only Markdown and text are read: convert a PDF first. An answer says which
skills and documents it used, and **Settings** lists what the chat in view has,
with what it costs.

## Environment variables

`A11Y_AGENT`, `A11Y_AGENT_DIR` and `A11Y_AGENT_CLAUDE`: see
[Configuration](configuration.md).
