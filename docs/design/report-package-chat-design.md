# The chat in a report someone else opens

> Status: **Ideas, not decided.** A brainstorm on whether a report sent to
> someone could bring the chat with it, so that whoever receives it can ask an
> agent about it. Nothing here is built. It keeps what was considered and why,
> and the questions still open.

## The wish

A report package is sent to someone, mostly by email. They can read it as
they do now, with nothing else. If they want to, they can also open a chat
about it, with the agent they already use, and ask what to fix first, what a
failure means, and so on, as in the lab ([report chat](report-chat-design.md)).

The chat is a tool, not the main thing: the report must stay complete and
readable without it.

## Who receives it

- **Anyone** reads the report. Those who would use the chat are mostly
  developers, sometimes product managers or others.
- They work in the same company, with the same agents the lab uses there:
  **Claude Code** (some have it, others would have to request it),
  **ChatGPT**, and **Microsoft 365 Copilot** and **GitHub Copilot**.
- **Corporate laptops**: executable programs cannot be installed, but packages
  from npm can (the lab itself is installed that way). Scripts that are
  double-clicked (`.cmd`, `.command`) may or may not run.
- The aim is the least technical knowledge possible: no terminal, no commands.
  Where that fails, a colleague can help, and the documentation must make the
  steps simple for someone without a technical profile. Whoever does not
  manage it still has the report.
- What they change in their copy is their own business.

## Why the chat needs a server today

The chat in the lab works through the lab's server, not the page:

- **Claude Code** is the command installed and signed in on the computer,
  started by the server for each message (`src/server-side/agent/claude-code.js`).
  A page cannot start a program or read its sign-in.
- **ChatGPT**'s sign-in needs an address on this computer to come back to, and
  its token is kept by the server (`chatgpt-login.js`).
- The **tools** (`list_findings`, `read_finding`, `look_at`…) run on the
  server, and the **skills** are files it reads (`lab-library/`).

The tools are plain JavaScript over the report's digest and could run
anywhere. The sign-in is what ties the chat to something running on the
computer.

## What was considered

### A chat inside the HTML, with an API key

The page calls the provider directly, with the tools bundled into it.

- For: the full chat, links to findings included, from the file alone.
- Against: it needs an **API key**, billed apart from a plan, which few have,
  and typing a key is itself a technical step. Neither provider lets a page
  like this use a Claude or ChatGPT plan. A key typed into a file that is
  forwarded is a risk; the sender must never put theirs in. The agent loop
  would be written twice. It is not known whether the APIs accept calls from
  a page opened from disk (origin `null`).

### A report made for agents

The zip holds an `AGENTS.md`, the report's skills (`prioritise-fixes`,
`explain-results`) and a short Markdown outline of the report, so that it can
be opened with Claude Code or Codex, or uploaded to a Claude project.

- For: nothing to run, any agent, the recipient's own plan.
- Against: they leave the report to ask; without the tools the agent reads
  the JSON itself and can miscount; no links to findings.

### A file to upload to an AI chat

An **Ask an AI about this report** button downloads one file (outline,
failures, and the skills as plain guidance: quote counts from the report,
say what is opinion), to upload to the AI the company allows. A prompt can be
prefilled in a link to Claude or ChatGPT; a whole report does not fit in one.

- For: no install at all; works with **Microsoft 365 Copilot** in Teams or
  Edge, ChatGPT or Claude; the company already approved that AI for its data.
- Against: no tools, no links back, upload size limits.

### A hosted viewer

A static page (GitHub Pages, for instance) where the zip is dropped and read
in the browser, as the Open report tab already does, with the chat in the page.

- For: nothing to install, the report never leaves the computer.
- Against: the same sign-in limit as the HTML (API key; whether "Sign in with
  ChatGPT" is allowed from a hosted page is unknown); a company may block
  unknown sites or forbid client data in tools it has not approved.

### "Open it in the lab"

The package already holds the JSON: anyone with the lab opens it there and has
the full chat. Costs nothing to say in the report; helps only those with the lab.

### A light lab in the package (the idea preferred so far)

The lab has everything in place, so the package brings a very light version
of it: a server that only shows this report and runs the chat.

```
Checkout.zip
├── Checkout.html               the report, as now
├── styles/  images/
├── Checkout.a11y-report.json
├── Checkout.a11y-config.json
└── chat/
    ├── Start chat (Mac).command
    ├── Start chat (Windows).cmd
    ├── server.js               one file, its modules bundled in
    ├── skills/                 the report skills
    └── README.html             how to start it, for anyone
```

- **The report stays the report.** Opened from disk it is what it is today.
  Opened through the light server, its own script (`report.min.js`, already in
  every exported HTML) finds the server and adds the chat panel, whose code the
  server serves, so the plain report carries nothing heavy.
- **It is light.** What the chat needs on the server is the agent folder, the
  shared code and Express (which Node's own `http` could replace). Not
  Puppeteer, the scanning engine or `sharp`, which are the parts with native
  binaries. Bundled into one plain JavaScript file it is the same on every
  system, small, and not an executable: Node runs it.
- **Starting it**: a double-click on the script for the system, which runs
  Node on `server.js`, listens on this computer only, and opens the report in
  the browser. On a Mac a Terminal window stays open while it runs; the README
  says that is normal and that closing it stops the chat. If the double-click
  does not work: install Node, or type `node chat/server.js`, or open the
  package in the lab, each explained step by step.
- **The agents** are those of the lab, with the same settings and sign-in.
  ChatGPT needs only a browser sign-in; Claude Code has to be installed and
  signed in; GitHub Copilot is being tried (below).
- **Each package carries its own copy**, so an old report keeps the chat it
  was sent with: nothing to update and no versions to match, but improvements
  do not reach reports already sent.
- **Requesting access**: a setting in the lab could hold the company's words
  for getting an agent ("To get Claude Code, request it at …"), which every
  package would show in the panel and the README.

Rejected forms of it:

- **A self-contained executable in every package** (Node SEA, Bun, Deno):
  60–100 MB for each system, blocked by email, stopped by Gatekeeper on macOS
  unless signed and notarised, warned about by SmartScreen on Windows, not
  allowed on corporate laptops, and it would teach clients to run programs
  that come with documents, which is what phishing relies on.
- **A viewer app installed once** (like a PDF reader): better than a program
  per report, but still an installation of an executable, which corporate
  laptops do not allow.

## How each agent would reach a recipient

| They have | What they get |
|---|---|
| Nothing | The report, as now |
| Microsoft 365 Copilot | The file to upload, nothing to install |
| ChatGPT | The full chat, signed in from the browser |
| GitHub Copilot | The full chat, once its CLI is installed from npm and signed in (being tried) |
| Claude Code | The full chat, as in the lab |

- **GitHub Copilot**: its CLI (`npm install -g @github/copilot`) can be run
  once per message with only the given tools, like Claude Code. A connector
  was built in audit-assistant to try it, on branch `copilot-agent`, with the
  trial in its `docs/design/copilot-test.md`; the trial is paused. What it
  showed: without an account the CLI still answers, anonymously, on a model the
  company has not chosen, so a connector must refuse to send then. Its SDK
  (`@microsoft/copilot-sdk`) embeds about 270 MB for each system, too heavy
  for a package.
- **Microsoft 365 Copilot**: its Chat API (Microsoft Graph,
  `/beta/copilot/conversations`) is in preview, needs an app registered by the
  company with seven delegated permissions (mail, chats, meeting transcripts
  and others) and admin consent, a Microsoft 365 Copilot licence, and has no
  tools. A local app cannot use it as an agent; it fits only as the file to
  upload.

## Points that hold for any of them

- **Privacy**: a report holds a client's work and the HTML of the pages
  scanned. Today whoever runs the scan decides what goes to a provider; once
  the report is forwarded, the recipient does. The package must say so, as the
  lab's chat does.
- **Facts and opinions**: the lab's principle is that the app gives the facts
  and the agent the judgement. An agent reading raw files keeps the judgement
  but loses that guarantee, so its instructions must say to quote counts from
  the report and never estimate them.
- **Tampering**: instructions in a package can be changed before it is passed
  on. As decided, that is the recipient's risk.
- **The conformance report** (HTML and Word) stays without a chat: it is a
  formal document that gets signed.
- **On this computer only**: the light server listens on this computer, as the
  lab does. Reports carry HTML from sites nobody vetted; the chat's tools only
  read, which limits what that HTML can make the agent do.

## Open questions

1. **Email**: do the company's mail filters strip a zip that holds `.cmd`,
   `.command` or `.js` files, even between colleagues? To find out, send one to
   yourself and to a colleague. If they do: the lab offers the package with or
   without `chat/`, or `chat/` is shared once on a shared drive or Teams, the
   same for every report, and the README in the package points to it.
2. **Node**: which recipients have it, and in which version. The lab needs 24;
   the light server could ask for less.
3. **Double-click**: whether the corporate laptops run `.cmd` and `.command`
   files that came by email or download.
4. **GitHub Copilot**: the result of the paused trial, signed in, on the
   corporate laptop.
5. **Where it starts**: a first experiment could be a view-only mode of the
   lab's own server that serves one unpacked package and the chat routes, and
   the exported HTML adding its panel when it finds that server, before
   deciding how to bundle it.
