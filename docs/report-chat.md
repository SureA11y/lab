# Asking about a report

A chat at the right of the app, where an agent answers about the report or the
comparison in view: what to fix first, which failures are one fix, how to check what needs a
person, how to put it to someone new to accessibility. It works from what the
report already says, and links to the findings it names.

## Turn it on

It is off by default. It uses the plan you already have, with no key to set:
either Claude Code, installed and signed in on your computer, or your ChatGPT
account, signed in to from the chat settings.

```
A11Y_AGENT=1 npm start
```

A chat button appears in the header. If the agent is not installed or not
signed in, the panel says what to do.

It works only while the server listens on this computer (`HOST` left as it
is): the server has no login, so anyone who could reach it could use your plan.

## Ask

Run a workflow, open a report or compare some, then open the chat. The line under its title
says what it is about. It reads what is in view: scans left out of the report
are left out of the answers. The Queue tab has no chat: open one of its results
to ask about it.

- **Enter** sends, **Shift+Enter** starts a new line, **Escape** closes the
  panel and keeps the conversation.
- **A link in an answer** goes to that finding in the report, or to its row in
  the comparison.
- **Stop** ends an answer; what has arrived stays.
- Each report and each comparison has its own conversation. Reloading the page ends them all.

Counts, criteria and severities come from the report. Priorities, groupings and
advice are the agent's opinion, and can be wrong: check them before acting on
them. It does not see the page or its screenshots, only what the report says.

### About a comparison

The answers go by what became of each failing element: new, still failing,
back again, fixed, stopped failing but needing a person, or on a page the last
report did not scan. So they can name a new failure that the comparison counts
under a rule that was already failing. Between variants, they say where each
one fails, with no better or worse.

Elements are matched by rule, page and selector, as in the comparison: one
whose markup moved reads as fixed and new.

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
  message.
- Leave out of the report the scans you are not asking about.
- Keep `instructions.md` short, as it always goes. What only matters sometimes
  belongs in a skill.

## What is sent

Nothing until you send a message. Then the agent's provider gets your message,
the conversation so far, an outline of the report and the findings the agent
looks up, with their HTML. A report can hold personal data or a client's work:
the account in use is named under the message box, so check it is the right
one. With ChatGPT, OpenAI is asked not to store the messages; a personal account
may have its content used for training, which its Data controls turn off.

The agent can only read the report and the folder below. It has no access to
your other files, a shell or the web.

## Your own skills and documents

Put them in a folder of your own, outside the lab:

```
~/.config/surea11y-lab/agent/
  instructions.md              always given: who it writes for, tone, priorities
  skills/
    release-gate/
      SKILL.md                 read when the question fits its description
      levels.md                other .md or .txt files the skill can point to
  references/
    policy.md                  searched when a question needs it
```

On Windows it is `%APPDATA%\surea11y-lab\agent`. `A11Y_AGENT_DIR` names another
folder.

A `SKILL.md` starts with its name and when to use it:

```markdown
---
name: release-gate
description: When asked whether a release can ship.
---

No critical failure may ship. Serious ones need an owner.
```

The folder is read at each message, so a change applies to the next one. Only
Markdown and text are read: convert a PDF first. An answer says which skills
and documents it used.

## Environment variables

`A11Y_AGENT`, `A11Y_AGENT_DIR` and `A11Y_AGENT_CLAUDE`: see
[Configuration](configuration.md).
