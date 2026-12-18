# Report chat: design notes

> Status: **built** (how to use it: `docs/report-chat.md`). The same panel
> builds workflows: `docs/design/workflow-chat-design.md`. The mockup, with the
> demo shop's findings, is at `docs/design/mockups/report-chat.html`.

A panel at the right of the app where the reader asks an agent about what is in
view: the run that just finished, the report that is open, or the comparison.
The agent helps to understand it, decide what goes first, and turn it into a
document others can work from: a roadmap or a list of issues.

## The problem

A report says what fails, where, why it matters and how to fix it. It does not
say what to do on Monday. That takes judgement the report cannot have: which
failures are one fix, which page matters most to the business, what can wait
for the next release, how to put it to a team that has never read a WCAG
criterion. Today that is done by hand, copying from the report.

The demo shop shows it small. Its tour has 9 failures of 6 rules. They are 5
fixes: the password field with no label fails three criteria, and so does the
product link whose only content is an image with no alt text.

## The principle: the app gives the facts, the agent the judgement

The lab already computes most of what such a document needs. The agent uses it
and does not write it again.

| From the app, as it is | From the agent |
| --- | --- |
| Rule, criterion, level, other standards | Which failures are one fix, or one decision |
| Outcome and severity, and the reason for the severity | Priority, and the reason for it |
| Element, HTML, page, screenshot | A title a team recognises |
| What fails and how to fix it (`failureSummary`, `hint`) | The fix in terms of this page, where the hint is general |
| What it means for people (`plain-language.js`) | A summary for whoever is reading |
| How far it spreads (`issue-dispersion.js`), repeated patterns (`occurrence-mining.js`) | What that suggests: a shared component, a template |
| Can't-tell results and which way they lean (`review-groups.js`) | What to check first, and what to look at |
| Steps to check by hand (`/api/procedures`) | Nothing: they are linked |
| What changed, matched element by element (`report-diff.js`, `report-multi-diff.js`) | What the change means for the release |

Two rules follow:

1. **The agent refers to findings, it does not retype them.** It answers with
   `occurrenceId`s, and the app draws the element, the HTML and the criterion
   from the report. A selector or a count cannot then be misquoted.
2. **What the agent wrote is marked as such**, in the panel and in every
   document, so a reader can tell a measured fact from an opinion.

The agent does not change an outcome or a severity. It gives a priority, which
is a separate thing, and says why when the two differ: the demo's checkout link
and its promotional line have the same contrast failure and the same severity,
and only one of them stands between a person and paying.

It does not say a site conforms, as the conformance draft does not.

## What it works on

The scope follows the view, and the panel always names it:

- **Run workflow**: the run's results, once it has finished.
- **Open report**: the report, or the several merged into one.
- **Compare**: the reports loaded, with their context (over time, or variants).
- **Queue**: no chat, so no button. Opening one of its results gives a report.

It is what is **in view**: scans left out, the profiles turned off and the tag
filter apply, so the agent's numbers are the ones on the screen.

Changing the view changes the scope of the next message, not of the ones sent.
Each report keeps its own conversation while the page is open.

## How the report reaches the agent

Open reports and comparisons are in the browser, not on the server. Three ways
were considered:

| | For | Against |
| --- | --- | --- |
| **The page sends a digest with the message** | The same for a run, a file and a comparison, as they are shown | A digest to define |
| The server reads its own files | Nothing to send | No opened files, no comparisons, none of the choices made in the view |
| The server asks the page at each lookup | Always current | A channel back to the page, and nothing if the tab closes |

The first is proposed. The digest is built in the page from the shared code the
view already uses, and sent again only when it has changed. The tools run on the
server and read from it.

The size is what decides the shape. The demo tour, 4 scans, is 1,032 KB of
JSON. Its failures and can't-tell results with HTML, reasons and hints are
25 KB, and their outline 3 KB. So:

- **With every message**: the outline. What was scanned, totals, each rule with
  its count, severity and spread, the repeated patterns.
- **When asked for, with a tool**: the findings themselves.

A run of 300 scans repeats the same failures, so the outline lists patterns and
not occurrences, and the tools answer in pages.

### The tools

All of them only read, except the last, which hands the app a draft.

| Tool | Gives |
| --- | --- |
| `list_findings` | Findings by rule, scan, severity, outcome or words, a page at a time; in a comparison, by page and by what became of them |
| `count_findings` | The same findings counted by rule, scan or page, element, problem, severity or outcome, most first |
| `read_finding` | One, whole: HTML, reason, hint, other standards, where else it appears, and the Understanding page of its WCAG criteria |
| `read_procedure` | The steps to check a criterion by hand, and its Understanding page |
| `read_skill` | A skill, or a file of its folder |
| `search_documents` | Passages of the reference documents |
| `look_at` | The pictures of up to four elements, which the page sends when asked |
| `write_plan` | Hands over a plan (below), which the app checks and shows |

Each look-up is another request that sends everything before it again, so
what they give is kept short. A text several findings share (what is wrong,
the hint, why the severity) is given once: a list says it above its lines and
names it on each, and findings read together name the first one that said it.
A finding's HTML leaves out inline wrappers that only style their text, such as
a code block's highlighting, and cuts long drawing data, embedded files and
styles. On a report of 153 scans this halved a page of `list_findings` and the
reading of 12 findings, and a question of what repeats is one count instead of
pages of a list.

A comparison needs no tool of its own. Its digest
(`src/shared/comparison-digest.js`) has what the app concluded, with its
cautions, and each failing element once, with its state in every report. The
outline counts them by rule and page, and the same two tools read them.

## The plan: one structure, several documents

A roadmap and a list of issues are the same decisions shown two ways, so the
agent writes one thing, a **plan**, and the app draws the documents from it.

```json
{
  "title": "Demo shop: what to fix",
  "summary": "…",
  "items": [
    {
      "title": "Give the password field a label",
      "findings": ["occ_d89dd8dd6f99e2", "occ_81d35c7703b9c4", "occ_cb242b31b03dfd"],
      "phase": "now",
      "why": "Every customer who signs in goes through it.",
      "fix": "Add a visible <label for=\"password\">.",
      "doneWhen": "The field is announced as \"Password\", and the label is visible."
    }
  ],
  "leftOut": [{ "findings": [], "why": "…" }]
}
```

The app checks it before showing it, and sends it back to the agent with the
reason when it fails:

- every `occurrenceId` is in the report;
- no failure is in two items;
- every failure is in an item or in `leftOut`. One that is in neither is shown
  under **Not in the plan**, so a plan never loses a failure quietly.

An item, or a part of `leftOut`, can name `rules` instead of every failure: it
then takes the ones of each rule that no other names.

Counts, pages, criteria, severities, HTML and pictures are the app's. The agent
gives no hours or dates: it knows neither the code nor the team. It can say what
makes a fix small or large ("one shared component").

The documents:

- **Roadmap**: for whoever decides. The summary, then the items by phase (Now,
  Next, Later), each with its reason and what it clears.
- **List of issues**: for whoever fixes. One per item, with the problem, who it
  affects, where, the HTML, the fix, how to check it is done, and the criteria.

Both open in the main area, where there is room to read, with the panel beside
them to go on asking: "move the contrast ones to Next", "write it for the
product owner". The reader can edit any text, move an item to another phase and
take it out. Text they edited is theirs: the agent proposes a change to it and
does not replace it.

They download as Markdown and HTML, and the issues as JSON for a tracker, with
the `occurrenceId`s as keys, like `examples/integrations/new-issues.js`. Word can
follow with the code the conformance report has. The plan's own JSON loads back.

When there is a comparison, a plan made from the older report can say which of
its items are done: their failures are fixed in the newer one. That needs no
agent.

## The panel

- **Docked at the right, 400px**, from a window of 1280px up, and the content
  gives it the room. Narrower, it covers the page as a sheet with a way back.
- **Not modal.** The report stays usable while the agent works.
- **A button in the header** opens and closes it. Opening puts focus in the
  message box; closing returns it to where it was. An unsent message is kept.
- **The activity cards** show top right, under where the panel would be. With it
  open they move to its left.
- **Docked below 1440px**, a scan's picture goes above its findings, as it does
  on a narrow page: beside them the descriptions had no room.
- **Suggestions** when the conversation is empty, by scope. They are ordinary
  messages, not commands.
- **References to findings are links**: they scroll the report to the finding,
  highlight it and put the focus on its **View details**. The details are a
  modal dialog, which would cover the chat, so they are not opened.
- **Stop** while it works. What has arrived stays.
- **Screen readers** hear that it is working and that it has answered, not the
  text as it streams. Each answer starts with a heading.
- **The account in use is named** beside the message box, so that a personal one
  is not taken for the company's.
- **Answers are drawn from Markdown with no raw HTML, images or outside
  addresses loaded.**

Conversations are not saved at first: closing the page ends them. Plans are,
by downloading them.

## The agent

The connection follows the one a sibling project already uses, behind one small
interface: whether it can be used here, whose account it is, and an answer to a
message with the tools given. Each kind of agent is an adapter, and which one
answers is chosen per computer.

- Nothing to configure with a key: it uses the plan of the account signed in on
  the computer.
- Its own tools are off. It has those above and no shell, files or browser.
- With Claude, the lab keeps no sign-in: it runs the command, as the account
  signed in there. With ChatGPT it keeps its own, apart from any other app's:
  the token that renews one can be used once, so two apps sharing it would sign
  each other out.

The choice, with each agent's model and effort, is made in the chat's settings,
a dialog opened from the panel. It is kept beside the skills folder and not in
it, as that one may be shared. An agent that is not ready does not replace the
one in use.

## What a message takes

Each answer says what it took. What was done to keep it low, measured with the
demo tour and three questions in a row:

- **The findings go with the outline where they are few** (12,000 characters of
  failures, 8,000 of can't-tell lines). Each look-up is a request that sends
  everything again: the first answer went from 3 requests and 19,900 tokens to 1
  and 7,600.
- **The prompt only grows at its end**, with the report first and marked to be
  reused, and the agent's command runs in a folder that is always the same, as
  its path goes before the prompt. A follow-up reuses 7,200 of its 8,400 tokens,
  from 5,700 of 12,000.
- **The report is not put in the agent's instructions**, which would be reused
  just as well: text from a scanned page would carry their weight there.

The figures are of one run each and vary. Left for when real use shows a need:
shortening a long conversation, and a model or effort by kind of question.

## Skills and documents

They are files, with no screen to manage them: the lab's own in the repository,
and a folder of the user's on top.

```
src/server-side/agent/lab-library/
  instructions.md            always given: who it writes for, tone, priorities
  skills/<name>/SKILL.md     name, description and chats; the rest is read when it fits
  references/                Markdown or text, searched
```

- Every chat reads the lab's folder. A skill's `chats` (report, comparison,
  workflow) says which chats are told of it; none means all of them.
- `A11Y_AGENT_DIR` adds a folder laid out the same way: its instructions follow
  the lab's, its documents are searched with them, and its skills replace the
  lab's of the same name.
- The folders are read at each message, so an edited skill applies to the next.
- PDFs are converted to Markdown once, outside the app.
- An answer says which skills and documents it used.
- The repository ships none of anyone's own: company documents go in the
  folder `A11Y_AGENT_DIR` names, never in the lab's.

## Safety

The whole of it, with its limits and what is still open, is in
[Security](../../SECURITY.md#the-chat).

- **On unless `A11Y_AGENT=0`.** Off, there is no button, and the only route says so.
- **Only on loopback.** The server has no login, so whoever reaches it could use
  the plan of the account signed in. With `HOST` set to anything else, the agent
  stays off and the log says why. The same goes for the container.
- **Scanned pages are untrusted.** Their HTML can hold text written to instruct
  an agent. It is given as data, the tools cannot act on anything, and the
  app checks the plan.
- **What is sent is shown.** A report can hold personal data and client work. The
  panel says which agent and account get it, and nothing is sent until a message
  is.

## Steps

Each ships with its tests, using a simulated agent.

1. **Ask about a report**: the digest, the reading tools, one agent, the panel,
   links to findings, the skills folder.
2. **The plan**: `write_plan`, its checks, the roadmap and the list of issues,
   editing, downloads.
3. **The comparison**: its digest, and the state of an earlier plan, which waits
   for step 2.
4. **A second agent**, and the choice between them.
5. **Screenshots**, for what the HTML cannot settle: whether an alt text fits its
   image, whether contrast over a picture is enough.

The first step answers the main question: whether the advice is worth having.
It should be tried on real reports before the second is built.

## Left out

- Managing skills in the app.
- Writing in the conformance review. Its verdicts are a person's.
- Running workflows from the chat.
- Creating issues in a tracker directly. The JSON is there for a script.

## To settle

- Whether the plan's phases should be fixed (Now, Next, Later) or named by the
  skill, for teams that plan by release.
- Whether can't-tell results belong in the plan, as checks to make, or in a list
  of their own.
- The terms of each agent's plan, before this is offered to anyone else: using
  one's own account on one's own computer is not the same as shipping it.
