# Arranging the reports in Compare

`src/js/compare-reorder.js`, wired in `src/js/compare-tab.js`; the order is
set with `setArrangement(keys)` in `src/js/report-comparison-controller.js`.

## Why a mode

Each ← or → on a chip used to redraw the whole comparison. With large
reports, putting eleven versions in order meant waiting after every step.
Now the order is arranged as a draft and applied once.

## How it works

- The chips show the order, numbered, with × to remove. With two reports or
  more, a **Reorder** button sits next to *Clear*.
- **Reorder** opens a bar above the chips: what to do, *Quick order* (By
  name, By date, As it was), how many reports are in a new place, *Cancel*
  and *Apply order*. The chips become a dashed panel of draggable cards.
  The Reorder button hides while the mode is open.
- Nothing changes in the comparison until **Apply order**, which redraws it
  once. *Apply order* is off until the draft differs from the order shown.
  **Cancel**, or Escape with the focus in the bar or the chips, closes the
  mode with nothing changed.
- A report applied in a new order is compared as versions. When the
  comparison was over time, the status says so.

## Moving a report

- **Drag** (mouse, touch or pen) from anywhere on a card but its arrows. A
  drag starts after 4 px, so a click is still a click.
  - The card stays in the list as a dashed slot where it will land; a copy
    follows the pointer.
  - The drop place is the card under the pointer: before it in its left
    half, after it in its right half. Between rows, the nearest card counts,
    a row counting more than a column. Over the slot itself nothing moves,
    so the list does not flicker.
  - The other cards slide to their new places, and the copy settles into
    the slot on drop. With reduced motion, neither animates.
  - Near the top or bottom of the window, the page scrolls.
  - Escape during a drag puts the report back and keeps the mode.
- **Keyboard**: each card has a handle (the grip). On it, the arrow keys
  move one place, Home and End to the start or the end. The focus stays on
  the moved report, and a live region says its new place.
- **Arrows** ← → on each card move one place, for those who neither drag
  nor use keys.
- **By name** is natural (v22.2 before v22.10); **By date** is oldest first,
  undated last; **As it was** goes back to the order when the mode opened.
  The button for the order shown is pressed.

Moved cards have their number marked, and the handle's name says where the
report was ("position 1 of 11, was 4").

## While the comparison is busy

The Reorder button and *Apply order* are held while reports load or the
comparison updates. A report loaded or removed while the mode is open joins
the draft at its end or leaves it; with fewer than two left, the mode
closes.
