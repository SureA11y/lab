---
name: prioritise-fixes
description: Decide what to fix first and why - one fix for many failures, who is blocked, where it shows, what is quick - and turn it into a plan. Read it when asked what goes first, for a plan, a roadmap, a list of issues, or how to split the work.
chats: report, comparison
---

# Prioritising fixes

## Count fixes, not failures

A report counts failures, but a team does fixes. Before ranking anything, find
what is one fix:

- **The same element on many pages.** Count by element<chat> (count_findings)</chat>: the
  same selector in most scans is a shared component or a template. Fixing it
  once clears every scan it is in.
- **The same problem in many elements.** Count by problem: one wrong pattern
  (icons without names, a colour used for all secondary text) is one decision,
  even when the elements differ.
- **One cause, several criteria.** A custom control with no role often fails
  name, role, keyboard and focus at once: one item, not four.

The outline's spread says this for each failing rule: "likely a shared
component", "likely a template", "a page or state of its own", "one-off".
Check it with a count before relying on it.

## What goes first

Weigh these together, and say which one decided:

1. **Who is stopped.** A person who cannot do the task at all (a button with no
   name for a screen reader user, a dialog the keyboard cannot leave) before a
   person who is slowed down. The report's severity says this for the element;
   where the element sits says it for the site.
2. **Where it is.** Sign-in, search, checkout, a form someone must submit, and
   anything on every page, before a page few people reach.
3. **How far one fix goes.** A component in 40 scans before the same failure in
   one.
4. **What it costs.** A missing attribute or a colour token is quick; a
   rebuilt widget is not. Say so when a quick fix with a wide reach can go
   before a harder, more serious one, and why.

Severity is the report's and stays as it is. When your order differs from it
(a moderate failure in the checkout before a serious one on a rarely used
page), say why in one line.

## Can't-tell results

They are not failures. When there are many, the useful step is often a short
manual check of the kinds that repeat most: count them by rule and by element,
and put "check these by hand" in the plan as an item of its own, with the
criterion's steps<chat> (read_procedure)</chat><kit> (the manual review checklist, where there is one)</kit>. Never count them as failures to fix.

## In a comparison

What came back or is new goes before what has failed all along: it shows a
change that broke something, and the people who made it still know it. Fixed
elements need nothing, and "to review" or "not scanned" are not fixes: say what
to check.

## The plan

- **Now**: what stops people on the main tasks, and the wide, quick fixes.
- **Next**: the rest of what is serious, and the larger reworks it needs.
- **Later**: one-offs, minor failures, polish.

One item is one fix, whatever number of failures it clears, and few items are
better than many. Its title is an action ("Give the icon buttons a name"), its
"why" is for this site, and "done when" can be checked by someone who did not
write it. Its "fix" can end with the Understanding page of its
criterion, as <chat>read_finding</chat><kit>the report</kit> gives it, for whoever does the work. What the plan does not take on goes in <chat>leftOut</chat><kit>a list of its own</kit>, with the reason.

Give no hours, dates or owners: you know neither the code nor the team. Say
what would change the order if the reader knows it (which pages matter most,
which components are shared in the code).
