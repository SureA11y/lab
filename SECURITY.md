# Security

## What the lab trusts

The lab is a tool for people checking sites they work on. Its server assumes
that whoever can reach it may use it:

- **It has no login.** Anyone who can reach its port can start runs, read the
  reports it keeps, and delete them. What is saved in the saved section
  (`A11Y_SAVED_DIR`) is included, and stays until deleted: pictures taken
  behind a login too.
- **It opens any http or https page it is given,** in a real browser, from the
  machine it runs on. Reachable by others, it is a way into whatever that
  machine can reach: internal sites, cloud metadata addresses.
- **Workflows run what they say.** A workflow clicks, types and navigates as
  told; a custom CSS step injects what it is given into the page. Run
  workflows you trust, against sites you are allowed to test.

What it does keep out is the web: a page open in your browser cannot use the
lab, though the lab runs on your machine.

- **Other web pages are refused.** A browser names the page behind a request
  it sends to another site (its origin). The server answers only its own
  pages, the browser extension, and the origins listed in
  `A11Y_ALLOWED_ORIGINS`. Scripts and tools, which send no origin, are not
  affected.
- **Other names are refused.** A page can also reach the server through a
  name of its own that it points at your machine (DNS rebinding). The server
  answers only to `localhost`, IP addresses, the `HOST` it listens on, and
  the names listed in `A11Y_ALLOWED_HOSTS`. Behind a reverse proxy with a
  name of its own, add that name.

So:

- The server listens on `127.0.0.1` unless `HOST` says otherwise. Keep it
  there, or put it behind something that authenticates (a reverse proxy, a VPN,
  a gateway), on a network where the pages it can reach are ones it should.

## The chat

On unless `A11Y_AGENT=0` ([how it works](docs/report-chat.md)).

### Who can use it

It uses the plan of the account signed in on the computer, so it works only
while the server listens on `127.0.0.1` or `localhost`, and answers only the
lab's own page, not the extension or `A11Y_ALLOWED_ORIGINS`.

That keeps other web pages and other computers out. It does not keep out:

- **Other programs and users of the same computer.** The server has no login
  and a script sends no origin, so whatever can open the port can use the plan
  and see the account's name.
- **What comes through a reverse proxy or a tunnel on the same computer**, when
  it passes the request on as `localhost` or `127.0.0.1`.

Start with `A11Y_AGENT=0` on a shared computer, and behind a proxy or a tunnel.

### What leaves the computer

Nothing goes to a model until a message is sent. Opening the app asks the
agent whether it is signed in, which for Claude runs its installed command.

Then these go to the agent's provider:

- **For a report**: the message, the conversation so far, an outline of the
  report and the findings the agent looks up, HTML and pictures included.
  Names, emails or client data on a scanned page go as they are.
- **For a workflow**: its steps, with their addresses, selectors and texts, its
  batch rows, with their names, addresses and variables, the batch's run name,
  the workflow's name and starting address, the run settings, and the times and
  error messages of its last run. Of a saved workflow's rows, only their names,
  or the address of one with no name, and the names of their variables.
- **From the Saved section**, only in a conversation where it is let: the names,
  projects, notes and counts of the entries chosen, and what the agent reads of
  them, as for a report or a workflow. The server refuses any other entry.
- **From your folder**: `instructions.md`, the names of the skills and documents,
  and what the agent reads of them.

Secrets in addresses are replaced with `{hidden}` before they are sent, in a
report, a comparison or a workflow: the password before a host, and the
parameters named like a secret (`token`, `key`, `code`, `sig`, `session` and
others, in `src/shared/url-secrets.js`). So are sign-in tokens that a text shows
(JWT, `Bearer`), in all but a workflow's steps and custom steps, the names and
addresses of its batch rows and the batch's run name, and any of the workflow's
own secrets, of four characters or more, in the errors of its last run.

A secret hidden in an address goes back, when a proposal is applied, only in an
address of the same site. In any other it is asked for.

A password stays, when a proposal is applied, only in a step that the proposal
leaves alone, or in a batch row that it keeps on the same site. It has to be
typed again in a step that it adds, moves or changes, in a row that it adds or
sends to another site, and in every row when it writes them all anew.
When the proposal brings an address of a site that the workflow did not have,
the card says which, and every password has to be typed again, with the ones
read from environment variables.

Passwords in a workflow are replaced too: the ones in **Set
password value** steps, in fields whose selector names a password, secret,
token or key, and in variables, inputs, batch rows and data that reach one or
are named like one. It goes by those names, so these **are sent**:

- a secret typed by another step into a field with another name, such as `#pin`
- a secret in a batch row's variable whose name does not tell, such as `pin`,
  unless a password field reads it or it looks like a sign-in token
- a token in an address's path, or in a parameter whose name does not tell
- a secret in an error message that the workflow does not hold, such as the
  value of an environment variable, or one it held when it ran and no longer does
- a secret elsewhere on a scanned page, such as the value of a hidden field
- a secret written in a message to the chat

Use **Set password value**, or an environment variable (`{"$env": "NAME"}`), of
which only the name is sent.

What the provider keeps depends on the account. OpenAI is asked not to store the
messages, but a personal account may have its content used for training unless
its settings say otherwise. Check the account and its terms before asking about
a client's report.

### What is kept on the computer

- A sign-in to ChatGPT, in `~/.config/surea11y-lab/chatgpt.json` (`%APPDATA%` on
  Windows). It is not encrypted: on macOS and Linux only your user can read it,
  and on Windows it has the permissions of its folder. Keep it out of backups and
  dotfiles that are shared. **Sign out** removes it, and ends it at OpenAI when
  that can be reached.
- No sign-in to Claude: its command has its own.
- The choice of agent, model and effort, in `chat.json` beside it.
- No conversation: each lasts until the page is reloaded.

### Text that tries to instruct the agent

A scanned page can hold text written to instruct an agent. The agent is told to
treat it as data, which lowers the risk and does not remove it. What limits the
harm is what it can do:

- Its tools only read the report in view and your folder, or hand over a plan or
  a proposal. It has no shell, web or other files. The ones its command comes
  with are turned off.
- Its tools are offered on `127.0.0.1`, with a token made for each message.
- A proposal changes nothing until it is applied, and it cannot start a run.
- Answers are drawn with no HTML, pictures or outside links, so one cannot send
  data out by being shown.

What is left to the reader: an answer or a plan can be wrong or steered, and a
proposal can hold an address, a step or a batch row nobody asked for. Read its
steps and rows before applying them, and again before a run.

`instructions.md`, skills and documents are trusted. Anyone who can change the
lab's `src/server-side/agent/lab-library/` or `src/shared/report-guide/`, or
write in a folder shared with `A11Y_AGENT_DIR`, can direct the agent.

### When changing the chat

Keep these true, or change this page with them:

- It stays off when `HOST` is not this computer (`offReason` in
  `src/server-side/agent/chat-routes.js`).
- Nothing is sent to a model before the reader sends a message.
- No tool runs a command, opens an address, writes a file or starts a run. One
  that did would turn a hostile page's text into actions.
- Every agent added has its own tools off and gets only the lab's.
- Workflows go through `hideSecrets` (`src/shared/workflow-edits.js`) before they
  are sent, and everything else through `scrubAll` (`src/shared/url-secrets.js`).
  A new kind of step that holds a secret is covered there, with a test.
- A secret from an address is never put back in another site's, and a password
  never in a step or a batch row that a proposal wrote, nor in a row that it
  sends to another site (`applyProposal` in `src/shared/workflow-edits.js`).
- Answers are never drawn through `innerHTML` (`src/shared/markdown.js`).

### Still open

- The terms of each agent's plan for an app that others install. The chat is on
  by default, so settle it before a public release.
- A login for the chat's calls, which would keep out other programs and proxies.
- A proposal can still change where an untouched password is typed without a new
  address: with a click on a link before it, or by going to another site that the
  workflow already has. The same goes for a step that reads a variable holding
  one, for passwords that come from the Batch rows, and for a proposed step that
  names an environment variable the workflow did not read. The reader sees the
  steps first, and nothing else stops it.

## Secrets

A password typed in a **Set password value** step is never saved: not in an
exported configuration, a report, a log, the queue's files or the runner's
results. One typed by hand in a runner's spec stays in that spec. A password read
from the environment (`{"$env": "NAME"}`) is given to the browser only;
everything written keeps the variable's name. Pages scanned while logged in
can still show personal data in their screenshots and HTML: scan with test
accounts.

## Reporting a vulnerability

Please report it privately, not in a public issue: use the repository's
**Security** tab, **Report a vulnerability**
(https://github.com/SureA11y/lab/security/advisories/new).
Say what is affected, how to reproduce it, and what it lets someone do. You
will get an answer within a week, and credit in the fix if you want it.
