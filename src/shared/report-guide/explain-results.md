---
name: explain-results
description: Explain the results to a given reader - a manager, a developer, a designer, a content author or someone new to accessibility - what the numbers mean, what can't tell means, and what automated checks do not cover. Read it when asked to explain, summarise or put the report to someone.
chats: report, comparison
---

# Explaining results

## Start from the reader

Ask yourself who reads it and what they will do next, and write for that:

- **A manager or client**: how serious it is, how much work, what goes first.
  No selectors, no rule ids. Numbers only as fixes and pages, not as findings.
- **A developer**: the element, what is wrong in its HTML, the fix, and how to
  check it. Link the findings.
- **A designer**: what in the design causes it (colours that are too close,
  states shown only by colour, targets that are too small, focus that is not
  drawn), since the fix is in the design system.
- **A content author**: alternative text, link text, headings, the language of
  a part of a page: what they write and how to write it.
- **Someone new to accessibility**: who is affected and how, in one sentence
  each, before any criterion number.

If the question does not say who, write for someone who knows the site but not
accessibility, and offer another version.

## What the numbers mean

- A **failure** is one element failing one check. One broken component on 40
  pages is 40 failures and one fix: say both numbers.
- **Can't tell** means the check could not decide, and a person has to look.
  It is not a failure, and it is not a pass. Many of them often means a few
  kinds of question repeated, not a lot of work.
- **Severity** is how badly the failure stops someone where it is. It is not
  how hard it is to fix, or how many people it reaches. Each element has its
  own; a rule's is usually its worst element's, so give the mix when it is
  not one severity for all.
- A **score** or a total compares this report with another of the same site
  and scope. Between sites, or after the scope changed, it says little.

## What the report cannot say

Say this whenever the reader may take the results as a verdict:

- Automated checks cover part of the criteria. A report with no failures does
  not mean the site conforms, is compliant or is accessible.
- Only what was scanned is in it: the pages, states and sizes of the workflow.
  A dialog nobody opened was not checked.
- Some failures depend on meaning (whether an alternative text fits its image,
  whether a heading describes its section): the checks flag them, and a person
  decides.

## How to say it

- Lead with the answer: one sentence on how it stands, then what goes first.
- Who it affects, in plain words: "people who use a screen reader hear only
  'button'", not "4.1.2 Name, Role, Value fails".
- A criterion number goes after the plain words, for whoever needs to look it
  up. For whoever wants the reasons, examples and techniques, link the W3C's
  Understanding page of the criterion: <chat>read_finding and read_procedure give
  its address</chat><kit>the report gives its address</kit>. You cannot open it, so do not quote what it says.
- Keep the report's severities and counts. Your opinion (an order, a guess at
  a cause) is said to be yours.

## A comparison

Say what changed before what stayed: what is new or came back, what was fixed,
and what still fails. A fixed element whose markup moved can show as fixed and
new at once: say when that may be the case. Between variants, there is no
better or worse: say where each one fails.
