# Design notes

This document records the visual decisions and the reasons for them. It is
written as prose, because the reasons matter more than the rules.

## The idea: a shadow board

A workshop shadow board is a pegboard where every tool has a place and a
painted outline shows the shape of the tool that belongs there. One look tells
you what is there and what is missing.

That is the whole product in one image. LendLoop shows which tools on your
street are free and which are out. So the board is not decoration around a
list. It is the list:

- A tool that is free to borrow hangs on the board as a **paper tag** on a
  yellow peg.
- A tool that is on loan leaves its **outline** on the board, with the date it
  is due back. The peg stays.

The public page opens directly on the board, with the live tags, because the
most convincing thing LendLoop can show a visitor is that a neighbor has a
drill hanging there right now. A visitor sees only the tools that are free, so
the public board has no outlines. The outlines are on the board of a member.
The section that explains how a loan works uses the same three states of one
tag (hanging, outline, hanging again), so the explanation also teaches the
visual language of the app.

The boldness is spent in that one place. Everything around the board is quiet:
the loan pages are plain ledgers with hairlines, and the admin page is plain
tables. A person who approves a request or looks for an overdue loan needs
speed, not atmosphere.

## Palette

The colours are the colours of a workshop wall.

| Token          | Value     | Use                                                                       |
| -------------- | --------- | ------------------------------------------------------------------------- |
| `board`        | `#1c4a40` | The painted pegboard. The header of the signed-in pages is a strip of it. |
| `board-deep`   | `#123229` | Peg holes, the dialog backdrop                                            |
| `board-shadow` | `#25584c` | The fill of the outline of a tool on loan                                 |
| `chalk`        | `#e2ebe1` | Text on the board, and the line of an outline                             |
| `signal`       | `#f4c20d` | Safety yellow: pegs, the primary button, the Trusted Lender mark          |
| `signal-deep`  | `#d6a800` | The primary button under the pointer, and a message that is on its way    |
| `paper`        | `#f1f4ee` | The page: a cool off-white, like a workshop wall                          |
| `surface`      | `#fbfcf8` | Tags and dialogs: paper against the board                                 |
| `ink`          | `#12261f` | Text                                                                      |
| `muted`        | `#50625a` | Secondary text                                                            |
| `line`         | `#cbd4ca` | Hairlines                                                                 |
| `alert`        | `#b3361f` | Overdue, errors, and destructive actions: the red of a tool handle        |
| `alert-soft`   | `#f8e3dd` | The background of an error message in a form                              |

Yellow is the signal colour. It marks the peg of every tag, the main action,
the page you are on, and the mark that vouches for a lender. Red marks a
problem: something is late, an action failed, an input is wrong, or an action
cannot be undone. Status never depends on colour alone. Every status is also a
word, and an on-loan tag differs from a free tag by its fill, its missing
shadow, and its words, not only by hue.

All text and background pairs meet a 4.5 to 1 contrast ratio. The Clerk sign-in
forms use the same tokens, and white for the input fields. A unit test fails
if the Clerk theme uses any other colour.

## Type

Two families, both from the tradition of American shop signage.

- **Big Shoulders** for headlines and for the lettering on the tags. It is a
  condensed gothic that was drawn from the sign painting of Chicago. Set in
  capitals at heavy weights, it reads like a stencil on a tool crate. Its
  narrow width also has a practical use: a long tool name fits on a small tag.
- **Libre Franklin** for everything else. Franklin Gothic is the workhorse of
  hardware-store flyers and parts catalogues. It is plain, sturdy, and very
  readable at small sizes.

Capitals are for the display face only: headlines and tag names. They are set
with CSS, so the text in the page stays in sentence case for screen readers
and for search. Running text is sentence case and 16 px or larger, with lines
of about 62 characters. Labels, hints, table cells, and the small lines on a
tag are 13 to 15 px.

The headline on the public page is sized from the width of its container, so
each of its two sentences keeps one line from tablet width up.

## Layout

- One content column of 76 rem at most, in the middle of the window. The
  content in it is left-aligned. A few small things are centred: the sign-in
  form, an empty state, a dialog, a toast, and the button that loads more
  tools.
- The tags hang in a grid that fills the board. Each tag has a small, fixed
  tilt that comes from its name. The board looks hung by hand, and a tag never
  changes its angle between visits.
- Loan pages are ledgers: one line for each loan, with the tool, the other
  party, the dates, the status, and what the automation sent. The date column
  is at the same position in every row.
- On a phone the tags hang two to a row and the navigation scrolls sideways.

## Motion

There is one animation that nobody asked for: when the public page loads, the
tags swing onto their pegs, one after another. The first 17 tags come 45
milliseconds apart, and the rest come with the last of them. It is the first
impression and it explains what the tags are.

Every other motion answers an action: a dialog rises when you open it, a tag
lifts under the pointer if you can open it. With "reduce motion" set in the
operating system, each animation and transition lasts one millisecond, so
nothing moves on its own.

## Words

The interface uses the words a neighbor would use. You "list a tool", "ask to
borrow" it, and the lender "approves" or "declines". A button says what it
does, and the confirmation says the result, often with the same word:
**Approve** produces "Approved. Sam is told."

An empty list that the person can fill says what belongs there and how to add
it. Another empty list says so in one line. An error says what happened and
what to do. When a Convex function refuses an action, the interface shows the
text of that function, so the two cannot disagree about a rule. The forms also
check the input in the browser first, for a faster answer. The date check uses
the same messages as the server, and the listing form has short ones of its
own.

## Accessibility

- Every control works with the keyboard and has a visible focus ring: dark on
  paper, yellow on the board. A skip link is the first stop on every page. It
  shows as a yellow block when it has the focus.
- Dialogs use the native `<dialog>` element. The browser supplies the focus
  trap and the Escape key.
- Each button in a list names its target for a screen reader, for example
  "Delete Cordless drill" and "Approve Sam's request for Cordless drill".
- Form errors are connected to their fields and announced. Confirmations are
  announced through a live region that exists before the first message.
- Icons are decorative and hidden from assistive technology. The category is
  always written next to its icon.
- Dates use the native date input, which every platform already makes
  accessible.

## What was left out on purpose

- **No dark mode.** The board is already the dark surface of the design. A
  second theme would need its own decisions, not an inversion.
- **No photos of tools.** Uploads bring moderation and storage questions. A
  name, a category, and a condition are what a neighbor needs to decide.
- **No component library.** The app has about thirty small components. Writing
  them kept the look specific and the bundle small.
