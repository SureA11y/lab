# Saved Library — Design Notes

> Status: **built** (§14). Open points are in §13.
> The user's guide is `docs/app.md`, "Saved results and workflows".
>
> A **saved** tab where reports, batches, workflows and comparisons are kept
> on purpose, found again, opened, run again and managed in bulk, without
> going through files on disk.

## 1. Motivation

Nothing in the app is kept on purpose today:

- a run started from the form lives in the page, and its pictures and
  evidence are deleted after `A11Y_RUN_FILES_HOURS` (24 by default);
- the queue keeps the newest 100 batches and deletes the rest;
- everything else is a download, which the user has to name, file and load
  back by hand.

Two needs follow. **Results are looked up later**, for a given project: what
did this page look like in March? And **the same workflow is run again**, on
the next version of a site, sometimes with one step changed. Moving files in
and out of the browser serves both badly, and is limited in some environments
(a remote machine, a VPN, a locked-down laptop).

## 2. Goals

- **G1** Save what the app exports and can open again, and keep it until the
  user deletes it.
- **G2** Find a result by project, name, date, workflow or page.
- **G3** Run a saved result's workflow again, as it was or edited first.
- **G4** Wherever the app loads a file from disk, load it from Saved too.
- **G5** Let the user choose the folder, outside the app's own.
- **G6** Keep download and upload as they are. Saved is another way, not a
  replacement.

## 3. The model

**The queue is history, Saved is a library.** The queue holds every batch,
until newer ones push it out. Saved holds what someone chose to keep, under a
name they gave it.

There are four kinds of entry:

| Kind | Holds | Saved from |
| --- | --- | --- |
| Report | the report, its pictures, its review and the configuration it ran | run workflow, open report, a queue row, a run of a saved batch |
| Batch | every run's active result, their shared pictures, and the batch's configuration with its rows | a finished batch in the queue |
| Workflow | a configuration, with its Batch section if it has one | run workflow, a saved report or batch |
| Comparison | the comparison's arrangement, and a copy of its reports | compare |

Only what the app can open again is saved. HTML pages, conformance reports
and checklists are made from a report when asked for: saving them would keep
copies that go stale when its review changes.

A saved comparison carries its own reports, as its zip does today, so
deleting a saved report never breaks one.

### 3.1 What an entry says of itself

- **Name**, required and prefilled (the scenario or batch name).
- **Project**, optional. Nothing in a report says which project it belongs
  to, and one project can have several addresses (staging, production). The
  field suggests the projects already used.
- **Note**, optional.
- **When it ran** and **when it was saved**, apart: a report opened from a
  file can be months older than its save.
- **Summary**, by kind: scans, pages, failures and can't tell, as the queue's
  rows count them; for a batch, its runs and their totals; for a workflow,
  its steps and address.
- **Size** on disk.
- **Run again from**: the id of the entry a result was re-run from, if any
  (§6). It costs one field now, and lets later versions group by origin or
  compare with the previous result without guessing whether an edited
  workflow is still the same one.

## 4. The tab

One flat list, newest first. Above it: search, a kind filter (All, Reports,
Batches, Workflows, Comparisons), a project filter, a date filter and a sort
(date, name, failures, size). Search covers name, project, note, workflow
name and page addresses.

```
 [ Search…            ]  Kind: All ▾   Project: All ▾   Date: Any ▾   Sort: Newest ▾

 [ ] Report      Checkout, release 3.2        Shop      18 Dec, 17:13    12 failures · 4 scans     ⋯
 [ ] Batch       Components, all versions     Library   17 Dec, 09:40    10 runs · 84 failures     ⋯
      ▸ Show runs
 [ ] Workflow    Checkout                     Shop      saved 12 Dec     14 steps                  ⋯
 [ ] Comparison  Release 3.2 against 3.1      Shop      18 Dec, 17:20    2 reports                 ⋯

 Saved in /Users/me/surea11y-saved · 14 entries · 1.2 GB
```

**A batch is one entry** and has to read as one at a glance: an icon and the
word "Batch", its number of runs, and a disclosure that shows them. The kind
is always written, never carried by the icon or its colour alone. Each run
can be opened, downloaded, sent to Compare, or saved as a report of its own,
which copies it and leaves the batch whole.

### 4.1 Actions

| Action | Report | Batch | Workflow | Comparison |
| --- | --- | --- | --- | --- |
| Open | open report tab | shows its runs | run workflow tab | compare tab |
| Download | zip | zip | configuration | zip |
| Send to Compare | yes | all its runs | | |
| Re-run | yes | yes | Run | |
| Edit and re-run | yes | yes | Open does it | |
| Edit details (name, project, note) | yes | yes | yes | yes |
| Delete | yes | yes | yes | yes |

An action that cannot be used says why: Re-run on a report with no
configuration, Send to Compare past its limit of 24 reports.

### 4.2 Bulk actions

Selecting rows shows a bar with the count and what applies to all of them:
**Download** (one zip holding each entry's own, so each opens in the app
once unpacked), **Send to Compare**, **Set
project** and **Delete**. "Select all" takes the rows the filters show, and
says so. A selected row that a filter then hides is deselected, so nothing
out of sight is deleted.

Delete asks once, naming how many entries and how much space. There is no
bin.

Bulk re-run is left out (§12).

### 4.3 Accessibility

The list is a table with a header row, a checkbox per row named after its
entry, and row actions named the same way. The selection count is announced.
After a delete, focus goes to the next row, else to the list's heading. Focus
and scroll survive a refresh, as they do in the queue.

## 5. Saving

**Save** sits beside **Download** and opens a small dialog: name, project,
note, one button. It is on the report's bar (run workflow and open report), a
queue batch and each of its runs, the configuration's menu, and Compare. A
running batch cannot be saved until it ends. The activity panel shows a slow
save, with Cancel.

**Saved entries can change, results cannot.**

- **Save** on an opened entry asks whether to save over it or as a new one.
  Saying **Unsaved changes** before that is not built.
- A workflow can be saved over entirely.
- A report can be saved over in its review, name, project and note only: the
  app sends those, never the scans.
  Anything that changes which scans it holds (merging, leaving scans out)
  offers **Save as new** alone, so a saved result stays the record of what
  was found that day.
- A comparison can be saved over in its name, annotations and arrangement.

Two browser tabs can hold the same entry. Each entry counts the times it was
saved over, sent back with a save. An older count is refused, and the app offers Save as
new.

**The command-line runner** saves with `--save`, off by default so that a
schedule does not fill the library. Its entry has the workflow it ran, without
the passwords a spec can hold, and `runner`, which stands for its store and
scenario: the runs that share it share an origin, so each has a previous one.
A spec read from the library is the origin itself. Named baselines stay the
runner's own: they are replaced on purpose and gate a build, and an entry can
be renamed or deleted from the app.

## 6. Running again

**Run again** asks which of the two:

- **Run now** starts at once with the configuration the result ran.
- **Edit it first** loads that configuration into the run workflow tab,
  Batch section included, which says what it came from ("From *Checkout,
  release 3.2*") until another workflow replaces it. The user changes the
  step and presses Run.

The result is **a new result, never an overwrite**, and is not saved by
itself. When saved, its project is prefilled from the origin and it keeps the
origin's id.

**Compare with the previous** puts a result beside the latest earlier one that
shares its origin, whether that is a workflow or a result. The queue offers it
too, before the new result is saved. A batch's runs share one origin and are
different subjects, so they need the same workflow name; a batch of several is
matched with one of several, and compared run by run. When the entry two
results came from is deleted, they are still matched by its id and their name;
a result further up the chain is no longer found.

Re-run goes through the queue, a single report as a batch of one. That leaves
whatever is in the editor alone and keeps the result on the server if the
page is closed. The queue runs one batch at a time, so while one runs, Re-run
is unavailable and says so.

**Passwords are never saved**, as in any configuration. Re-run asks for the
hidden values first, with the dialog Resume uses. References to the server's
environment (`{"$env": "NAME"}`) work as they do today.

**Later: a value to change per run.** If what changes between runs is always
one value, such as a version in an address, the workflow could mark it as
something to ask for, and Re-run would show that field alone. Batch rows
already carry variables, so the parts exist. Edit and re-run covers the need
until then.

## 7. Loading from Saved

Each place that takes a file gets **From saved…** beside it. It opens one
shared picker: the list of §4 with search and filters, showing only what fits.

| Where | Shows |
| --- | --- |
| Load config | workflows, and reports and batches for their configuration |
| Append config | the same |
| Open report | reports, and the runs of batches |
| Compare, Load reports | reports, the runs of batches, comparisons |
| Copy the review of another report | reports with a review |

The Batch section's row file and the grouping file stay files only: neither is
a kind of entry.

## 8. Storage

### 8.1 Layout

A folder per entry, in the formats the app already exports
(`docs/report-package.md`), with no database:

```
<saved folder>/
├── 2026-12-18T17-13-50-checkout-release-3-2/
│   ├── saved.json                  kind, name, project, note, dates, summary, revision, origin
│   ├── Checkout.a11y-report.json
│   ├── Checkout.a11y-config.json
│   └── images/
└── 2026-12-17T09-40-12-components-all-versions/
    ├── saved.json
    ├── batch.json
    ├── …
    └── images/
```

So a folder can be backed up, copied to another machine or read by a script.
The server builds the list from the `saved.json` files, keeps it in memory,
and reads the folder again when the tab opens. A folder without a valid
`saved.json` is ignored, never deleted.

An entry is written in a temporary folder beside the others and renamed when
complete, so a stopped save leaves no half entry. `saved.json` is written
atomically, as the queue's manifest is.

**No automatic deletion.** The tab shows each entry's size and the total. A
batch can take hundreds of megabytes, so the user has to see it. A save that
runs out of disk says so and leaves nothing behind.

### 8.2 How it gets there

- **From the queue**, the server copies the files: they are already a
  package. Only each run's active result is copied, with the pictures it names.
- **From the page**, the app packs the report as Download does and uploads
  the zip. The report on screen can hold a review or merged scans the server
  has never seen, or come from a file, so the page's copy is the one to save.
  The upload is streamed to disk, not sent as a JSON body, which is limited
  to 200 MB.

Pictures are always copied, never linked to `reports/`, where they are swept.

### 8.3 Which folder

`A11Y_SAVED_DIR` sets it when the server starts. The default is
`~/surea11y-saved`: visible, and outside the app's folder, so updating or
removing the app does not take the library with it. In the container the
default is under `/lab`, to be mounted as a volume, and `docs/container.md`
has to say that without one the library goes with the container.

The tab shows the folder in use. Another folder starts using that one and
**moves nothing**.

Changing it from the app is left for later: anyone who could reach the server
could choose where it writes, so it would need the rule the chat has (only
while the server listens on this computer, and only for the lab's own page).

`A11Y_REPORTS_ROOT` already moves runs and batches, and stays separate: those
files come and go, these stay.

## 9. API

Built: `/saved` (the list), `/saved/search`, `/saved/reports`, `/saved/workflows`,
`/saved/from-queue`, `/saved/entries/<id>/…` (runs, details, files, download),
`/saved/project`, `/saved/delete` and `/saved/download.zip`. Phase 2 added
`/saved/entries/<id>/workflow` and `/review`, which save over an entry, and
`/masked-fields` and `/rerun`, which run it again.

They are described in `docs/http-api.md` and its schema like the rest. Ids
are matched against the list, never joined to a path as they come.

## 10. Security

- **No login.** Whoever reaches the server can read, change and delete what
  is saved, as with reports today. Saved makes that matter more: the files
  stay, and can hold screenshots taken behind a login. `SECURITY.md` and the
  user guide have to say so.
- **Uploaded packages are data.** The server keeps only the JSON it can
  validate and pictures of the types the app writes. A package's own HTML,
  styles and any other file are dropped: served from the lab's address, a
  page in one would run as the lab. Paths in the zip are checked, and its
  unpacked size is limited.
- **Values typed in plain fields** are saved with the workflow. Only
  password fields and environment references are kept out.

Dropping the HTML means a zip downloaded from Saved opens in the app but has
no page to read, as a queue run's download today. Opening the entry and using
Download report gives the full package.

## 11. The chat

The chat answers about what is in view, with tools that only read. Saved adds
three:

| Tool | Gives |
| --- | --- |
| `search_saved` | Entries by kind, date or words, with their summary |
| `read_saved` | One entry's outline: a report's digest, a batch's runs, what a comparison concluded, a workflow's steps, or the workflow a result ran |
| `compare_saved` | Two to six results compared by the app's own engine, never by the agent from two outlines |

Findings and steps are then read with the tools that exist, given the `entry`
to look in: its id, or `id:2` for a run of a batch or a report of a comparison.
The server builds the digest with the code the page uses. This serves questions
across time ("what keeps coming back in this project?", "did 3.2 fix what 3.1
had?") and reuse ("one like my saved Checkout, for the account page").

- **Only when the user asks.** Either entries are ticked in the tab and
  **Ask about these** opens the chat on them, or **Look in saved**, above the
  message, says where it may look. It is at *Nothing* in each new conversation.
- **One project at a time.** What the agent reads goes to its provider, so a
  question on one project must not send another's results. Everything is a
  choice, never the default. The server holds each message to its scope.
- **Visible.** The chat lists the entries it read, and its answers link to
  them.
- **Read only.** It cannot save, change, delete or run. A workflow it writes
  is a proposal to apply, as today.
- **Outlines first**, findings on request, to keep what an answer takes low.
- **A link never costs work.** One to an entry goes to its row; one to a finding
  opens the report, asking first when another is open.
- **No pictures and no plan** of saved results: both work on what is in view.
- Text in a saved report comes from the pages scanned: it is given as data,
  as the report in view is.

The chat works only while the server listens on this computer, so a lab
reached through a VPN has Saved and no chat.

## 12. Left out on purpose

- **Grouping.** Search, filters and sorting come first. If they fall short, a
  *Group by* menu could offer project, workflow, site and month. Project looks
  the most useful. Workflow needs a rule for edited workflows, which the
  origin (§3.1) prepares.
- **Bulk re-run.** The queue takes one batch at a time, so several would need
  a queue of batches.
- **Saving every run automatically.** That is the queue's job, and a library
  that fills by itself is history again.
- **Workflow versions.** Each result keeps the exact configuration it ran,
  which is the history that matters.
- **Folders, tags, accounts, sharing.** A project and a search cover one
  person or a small team.
- **A database.** 500 entries of 50 pages each are listed in 16 ms the first
  time and about 4 ms after, and searched in 4 ms.

## 13. Open

- **Re-running a report whose scans were merged from several files**: it has
  no single configuration. Proposed: no Re-run, with the reason.

## 14. Phases

Each phase is useful without the next.

1. **The library.** Storage, folder, API, the tab with search, filters, sort
   and bulk actions; saving and opening reports, batches and workflows.
2. **Using it.** *From saved…* in every loader, Re-run, Edit and re-run,
   saving over an entry.
3. **Comparisons.** Saving them, and **compare with the previous one**: a
   result re-run from a saved one opens against it in one click.
4. **The chat.** Attached entries first, then searching the library.
