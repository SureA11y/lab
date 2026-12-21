# Adaptive Load for Batches and Parallel Loops — Design Notes

> Status: **phases 2 and 3 built** (§9), and phase 1 on macOS and Linux:
> the page budget (`src/workflow/engine/page-budget.js`), sized while a batch
> runs by `src/server-side/page-budget-controller.js` unless
> `A11Y_PAGE_BUDGET` fixes it (a number) or turns it off (`off`). Phase 4 and
> phase 1 on Windows are proposed. Extends the run queue's execution
> (workflow-queue-batch-design.md §5), whose §5.1 already names its metrics as
> what an adaptive limit would act on.
>
> A batch and the loops inside its runs each choose how much runs at once on
> their own, and nothing adds the two up. This note proposes one budget for
> the whole server, sized from what the machine it runs on can take, so a
> batch goes as fast as that machine allows and never runs it out of memory.

## 1. Motivation

How much runs at once is set in two places that do not know about each other:

- the queue's concurrency, how many runs go at once (automatic: as many as
  the batch has, up to 8);
- a forEachElement or crawl step's `concurrency`, how many worker pages one
  run opens (up to 8).

They multiply. 8 runs whose loops ask for 8 workers open 8 run pages and 64
worker pages in one Chromium. The governor (§5.2 of the queue design) holds a
run's start while Node's heap is high, but every run of a batch starts at
once while the heap is still low, so it never acts. It also never sees
Chromium, and Chromium is where most of the memory goes.

A real batch is 8 workflows with loops at 8 workers each, run on a Windows
laptop, probably with less memory than the machine measured below. Its exact
memory is not known, so the design does not depend on it.

## 2. Measured

The same workflow (UI-SDK documentation site served locally: 420 scans, two
forEachElement loops at concurrency 8) queued as several copies at once.
macOS, 10 CPUs, 32 GB of RAM, Node heap limit 4.3 GB.

| | 3 at once | 5 at once |
|---|---:|---:|
| Each run | 5.9 min | 9.1-9.6 min |
| The batch | 5.9 min | 9.6 min |
| Scans a minute (`batch:metrics`) | 215.6 | 228.7 |
| A scan itself, median | 0.7 s | 1.6 s |
| Chromium, peak | 15.6 GB, 41 processes | 17.4 GB, 54 processes |
| Node heap, peak | 1.5 GB (35%) | 1.6 GB (38%) |
| Available memory, lowest (free + inactive) | about 14 GB | 10.6 GB |
| Swap used | none | none |
| Load average, peak | 8.2 | 19 |
| Event loop p99, peak / mean | 209 / 50 ms | 1,042 / 114 ms |

- **Past 3, more at once added no throughput.** It made each run and each
  scan slower and stalled the event loop for up to a second. The machine ran
  out of CPU before it ran out of memory.
- **Chromium's memory did not grow in proportion.** From 3 to 5 runs it rose
  12%, not 67%. Why is not known. `ps` RSS on macOS may leave out compressed
  memory; that is unverified.
- **Findings shifted under load.** The 3 copies at 3 at once had identical
  findings. At 5 at once, 2 of the 5 copies had one result go from can't tell
  to pass. The cause is not investigated (§8).
- **The machine decides.** On a 4-core Linux machine (queue design §5.3),
  going from 4 to 8 at once still added throughput. A fixed number cannot be
  right for both.

### 2.1 With the budget

The same workflow, same machine. A run alone: 5.1 min, 82 scans a minute,
Chromium 7.3 GB.

| | Pages | Batch | Scans a minute | Chromium, peak | Node heap, peak | Event loop p99, worst |
|---|---|---:|---:|---:|---:|---:|
| 5 at once | no limit | 9.6 min | 219.7 | 17.4 GB | 38% | 1,042 ms |
| 5 at once | fixed 27 | 10.1 min | 207.3 | 16.5 GB | 35% | 120 ms |
| 5 at once | sized (§5), 10 to 46 | 10.0 min | 209.3 | 16.9 GB | 31% | 145 ms |
| 8 at once | fixed 27 | 18.0 min | 187.0 | 14.8 GB | 50% | 298 ms |
| 8 at once | sized (§5), 10 to 77, one shrink | 16.9 min | 199.3 | 17.8 GB | 49% | 413 ms |
| 5 at once | sized, runs started gradually (§6), 10 to 51 | 10.9 min | 192.7 | 19.7 GB | 28% | 146 ms |
| 8 at once | sized, runs started gradually (§6), 10 to 70 | 15.7 min | 214.2 | 19.5 GB | 40% | 373 ms |
| 5 at once | gradually, growing at once for a waiting run | 9.1 min | 231.0 | 20.6 GB | 43% | 268 ms |
| 8 at once | gradually, growing at once for a waiting run | 16.7 min | 201.1 | 20.4 GB | 55% | 477 ms |
| 5 at once | paced on each run reaching its loop, first-started first | 11.2 min | 186.9 | — | 35% | 300 ms |
| 8 at once | paced on each run reaching its loop, first-started first | 17.5 min | 192.5 | — | 44% | 395 ms |
| 8 at once | paced on speed (§6), half a run's share, settled at 3 runs | 18.9 min | 177.6 | 18.2 GB | 27% | 162 ms |
| 8 at once | paced on speed, a quarter of a run's share, measured again as runs end | 15.7 min | 213.3 | 17.9 GB | 29% | 216 ms |

- No batch swapped; available memory stayed above 7.3 GB.
- Every run finished with the findings of the run alone, but for one copy
  in three of the five batches of 5 or 8 (one result from can't tell to
  pass, §8).
- Sized, the 5-copy batch never met a limit: the machine's processors were
  at most 82% busy, so the budget grew to 46 pages. The 8-copy batch reached
  98%, shrank once, and peaked at 72 pages in use, as many as with no limit.
- Scans a minute stay near 200-220 however many pages or runs, while the
  processors stay below saturation: something the samples do not show
  limits them (the local site's server, Chromium's browser process and Node's
  one thread are all candidates, none checked). The budget cannot back off
  from a limit it does not see, so on this machine it protects without
  finding a best size.
- Runs already going come first (§6) did not lower how many runs were going
  until runs asked for their workers as they started: a batch's runs all
  started before any loop had asked for any. Asking as they start, 8 runs
  started over 5.7 minutes and finished from 5.7 minutes on instead of all
  near the end, the batch took 15.7 minutes instead of 16.9, and the heap
  peaked at 40% instead of 49%. The 5-copy batch took 10.9 minutes instead of
  10.0: the budget grows a tenth every 20 seconds, so it reached the 18 pages
  a second run needs only after 1.7 minutes, with the processors 17% busy.
- In the 8-copy batch started gradually, two copies differed from the run
  alone: one result from can't tell to pass in one, two in the other (§8).
- Every copy that differed did so on pages whose content changes on its own
  timers: the button page's focus check, the carousel's and the spacing
  page's status messages, a notification toast gone before its scan (one
  copy: 60 failures instead of 61). A scan started later under load catches
  another moment of the page. Paced on speed, all 8 copies matched the run
  alone.
- When each run's result came, 8 copies:

  | | First | Average | Last |
  |---|---|---|---|
  | All started at once (sized) | 13.8 min | 15.6 min | 16.7 min |
  | Started gradually, slow growth | 5.7 min | 12.9 min | 15.7 min |
  | Paced on loops, first-started first | 9.5 min | 14.7 min | 17.5 min |
  | Paced on speed, half a share, 3 runs | 5.6 min | 12.3 min | 18.9 min |
  | Paced on speed, a quarter, measured again | 5.4 min | 11.1 min | 15.7 min |

  The last of these held 4 to 5 runs (100, 195, 264, 288 scans a minute for
  1 to 4) and all 8 copies matched the run alone. Its 5-copy batch gave
  results at 5.3, 7.4 and 8.9 minutes before another test suite took the
  processors for its last two; there a fourth run added nothing (264
  against 265), the pacer went back to 3 and tried a fourth again after the
  next run ended.
- With another program's tests taking every processor for nine minutes
  mid-batch, the budget shrank to 1-4 pages, the pacer held 2 runs, and a
  minute after those tests ended the batch was back at 3 runs and 27-30
  pages. The runs that finished matched the run alone.

- Scans a minute by runs going (minute by minute over these batches): 1
  run about 100, 2 about 190, 3 about 220-260, 4 to 5.5 about 280, 6 to 8
  180-250. Past about 4 runs a run added slows the others more than it
  adds. The processors' load does not show that point: they were 60-90%
  busy at it.
- Giving free places to the first-started run did not make it faster: it
  already had every worker its loop asks for, and slowed as others shared
  the machine.

## 3. Goals

1. Never run the machine out of memory: not Node's heap, not Chromium, not
   the system.
2. Within that, finish the batch as fast as the machine allows.
3. No numbers to set for a given machine. Anything the design needs is a
   fraction of what the machine has, or is measured while running.
4. A run's results are the same whether it ran alone or in a batch: the
   budget changes when work happens, never what is scanned.
5. A run that has started is never stopped by the budget. It may be slowed.

## 4. The model: one budget of pages

The unit is a **page doing work**: a run's own page, or a worker page of a
forEachElement or crawl step. Every page the server opens for a run takes a
place in one budget, shared by the queue and every loop in every run.

- Every page counts: a run's own page and each worker page, so the budget's
  count is the pages actually open.
- A queued run starts only when a place is free for its page; with nothing
  running it starts anyway, as with the governor. A run started from the Run
  button takes its place whether or not one is free: it is never held.
- A parallel loop asks for its `concurrency` and opens the workers that fit,
  at least one even with no place free, so it always runs as a parallel loop
  and its results do not depend on the budget. More workers join as places
  come free, while it has items left for them.
- A worker gives its place back when it has no item left (it closes its page
  then), and between items while the budget is over its size, as long as
  another worker of the loop goes on (§5).
- A crawl's pages take places the same way: the first always, the others
  while places are free.
- A worker page kept open by `closeWorkerPages: false` gives its place back
  all the same; that option is for looking at the pages afterwards.
- The queue's concurrency setting and a step's `concurrency` become
  **ceilings**: the most a batch or a loop may use, never what it is forced
  to use. This holds when someone set them on purpose too.

Where the code takes places:

- the queue, before it starts a run (`pump`, which already asks the governor);
- forEachElement, where each worker takes its next item (`runWorkerLoop`,
  `nextJob++`) and where workers are opened;
- crawl, where it opens its next page (`active.size < concurrency`).

These are all between items. A worker is never interrupted in the middle of
one.

## 5. Sizing the budget while running

The budget is sized from resource pressure, every 5-second sample, while a
batch runs. Scans a minute were the first idea, but they swing within one run
(a run's time between scans changed by up to 2x from its first scans to its
last in the batches of §2), so a peak in them is hard to tell from noise.

- **Start** at one page per processor core.
- **Grow** by a tenth (at least one page) when the budget is full and
  nothing below holds it.
- **Shrink** by a quarter, at once, when:
  - available memory is below 15% of the machine's;
  - the machine's processors are 95% busy or more.

  Shrinking takes places back as workers finish their current items, so it
  acts within one item's time.
- **Hold**, neither growing nor shrinking, when:
  - Node's heap is at 60% of its limit or more (the governor's hold): the
    heap holds the findings of the runs going, and fewer pages would not give
    it back, only make those runs last longer;
  - the event loop's p99 delay is above 500 ms: saving results at the end of
    runs stalls it for up to a second (queue design §5.3), which pages have
    no part in;
  - the processors are 85% busy or more.
- **Wait** three samples after each change before the next, so a change
  shows in the samples before it is judged.
- **Never below one page.** A run keeps its own page and a loop at least one
  worker, over the budget if need be.
- When the batch ends the budget is unlimited again, so a run from the Run
  button is never held by a batch's size.

The thresholds are shares of the machine and of Node's heap, not GB or page
counts (`BUDGET_DEFAULTS`), and can be tuned without touching the rest.

### 5.1 What is measured, on each system

The 5-second samples (`resource-sampler.js`):

| Signal | macOS | Linux | Windows |
|---|---|---|---|
| Node heap, event-loop delay | have | have | have |
| System CPU busy (`systemCpuPct`, from `os.cpus()` times) | have | have | have, unchecked there |
| Available memory (`availableMemMb`) | have: `vm_stat`, free + inactive | have: `MemAvailable` | `os.freemem()`, unchecked there |
| Chromium's memory | have (`ps`) | have (`ps`) | missing |

The budget does not use Chromium's memory: it did not grow with pages in
§2, so available memory stands for it.

`os.freemem()` cannot stand in for available memory on macOS: in the batches
above it read 62 MB while about 14 GB was available.

On Windows the sampler reports no Chromium memory and no load average today,
and that is where the real batch runs, so Windows comes first. There is no
`ps` there; reading the memory of Chromium's process tree needs another
source, which has to be chosen and checked on Windows itself (§8). The
budget must also work while one signal is missing: it then relies on the
others and grows more cautiously.

## 6. How many runs go at once

A batch is most useful when its runs finish one after another at close to
the speed of a run alone, rather than all together at the end (§2.1). Past
the point where one more run adds speed, it only slows the others, and that
point depends on the machine, the site and the workflow.

- **Built: runs started on what they add.** A run, as it starts, asks for
  the most workers its parallel loops and crawls open at once (read from its
  workflow; a concurrency known only at run time counts as the most
  allowed), until its first parallel loop asks for itself. While a run is on
  its way to that loop, no other starts. Once it is there, the queue
  measures the batch's scans a minute (`run-pacer.js`: 15 seconds to settle,
  then 45 seconds) and starts the next run only if the last one added at
  least a quarter of an average run's share. When one adds less, it goes
  on, but is not replaced when it ends. After each run ends the batch is
  measured again and one more run tried, so the count follows a machine
  that gets busier or freer. A run with nothing running always starts.
- **Built: a new run starts only with room for its page and its workers**
  in the page budget, beside what runs going ask for; a run kept waiting
  counts toward the budget's growth, which goes straight to what it needs.
- **Built: free places go to the run that started first** (its loops'
  workers before a later run's; a later run's workers give theirs back
  between items while an earlier run asks). It costs nothing, but the
  measurements did not show it making the first run faster (§2.1).
- **The settings are upper limits.** The queue's concurrency and a step's
  `concurrency` stay, as the most a batch or loop may use, for what the
  queue cannot measure: a site that does not take many pages at once, an
  account that allows one session, room left on a machine in use.
- **Not proposed:** pausing a run between its own steps (a held page can
  lose a signed-in session), or slowing Chromium itself (it changes how
  pages behave while scanned).

## 7. What the user sees

Built: a loop or crawl that opens fewer workers than its `concurrency` says
so once in the run's log; each `metrics.jsonl` sample carries `pages`
(`{ size, used, wanted }`, `size` null when unlimited), and each change of
size is a `budget` record with its reason; each measurement of what a run
added is a `pace` record (`runs`, `rate`, `before`, `limit`, `decision`).
`GET /queue` carries `pages` with the last change, and `pace` (`limit`,
`measuring`, `waiting`). The queue section says why runs wait ("3 runs at once:
more would not make this batch faster on this server, so the next starts
when one ends").

- The queue section says how many pages the budget allows at the moment and why
  it last changed ("Fewer pages at once: memory is short"), beside the
  existing hold message.
- A run whose loop got fewer workers than its step asks for says so in its
  log once, with the number it got.
- `metrics.jsonl` records each change of the budget and its reason, so
  `batch:metrics` can show why a batch ran at the pace it did.

## 8. Open

- **Windows signals.** How to read Chromium's memory and the available
  memory there, and whether they are cheap enough to take every 5 seconds,
  is to be found out on a Windows machine. Whether the laptop's security
  software slows Chromium or blocks reading its processes is not known.
- **Findings shifting under load** (§2.1): pages with content on timers.
  Fewer runs at once avoided it in the batch measured; whether such pages
  need their own handling in workflows is not decided.
- **What limits scans a minute on this machine** (§2.1): Chromium's GPU
  process ran at up to 1.8 cores and the renderers at about 3 while system
  CPU stayed below saturation; no single process was at its limit.
- **Other workflows and machines.** The pacer was measured on one workflow
  and one machine.
- **Chromium's memory growing less than in proportion** (§2): whether `ps`
  under-reads it on macOS. This decides how much the Chromium signal can be
  trusted there.

## 9. Phases

1. Measure: system CPU and available memory on every system, Chromium's
   memory on Windows, all in `metrics.jsonl`. **Built on macOS and Linux**;
   Windows to be checked on the laptop with a small batch.
2. **Built.** The page budget with its places, and the queue's starts and the loops'
   workers taking places, at a fixed size. Check: 3, 5 and 8 copies of the
   UI-SDK workflow, with identical findings to a run alone.
3. **Built.** Sizing the budget while running (§5), and runs already going
   before new runs (§6). Check: the same batches reach at least the scans a
   minute of the best fixed size, and never swap.
4. **Built.** How many runs go at once (§6). Check: when each result
   appears and the heap's peak, against phase 3.
