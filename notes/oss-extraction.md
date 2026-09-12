# Exploratory: extracting the UI layer

**Read this first.** This file is a parked conversation, not a plan. Nothing here has been decided,
scheduled, or approved. Do not design for it, do not leave seams for it, do not mention it in code
comments, and do not let it influence a single decision in this repo. The CLI is the product; the
UI layer exists to serve it and should be shaped only by what the CLI needs. If a refactor here
would be wrong for the CLI but convenient for a hypothetical package, it is wrong. Come back to
this file only if Joe reopens it by name.

Written 2026-09-11, after the components were finished.

## The question

Whether the Ink components built here could be contributed back — to Ink's "useful components"
list, or as a package of their own.

## Context that changes the answer

Joe works for Laravel and maintains `laravel/prompts`. So the framing is not "contribute to Ink"
and not "compete with `@inkjs/ui`". It is: **the JS sibling of `laravel/prompts`**.

`@inkjs/ui` is a component kit. `laravel/prompts` is a vocabulary — `text()`, `select()`,
`confirm()`, `spin()`, `task()`, `table()`, `note()`. Shipping that vocabulary in JS means a
Laravel developer writing a Node CLI learns nothing new. That is a stronger position than a
generic headless hooks library, and the shape is already proven once in PHP.

It also settles the theming objection. Deleting the theme layer _in this app_ was right — this app
is the product, and mirroring the PHP's re-skinning machinery was pure overhead. But
`laravel/prompts` has a theme seam and this CLI is a consumer of it: `AppServiceProvider` registers
20 renderers under a `cloud` theme. At package level the seam is the correct structure, with
Cloud's timeline as one theme on top. That is not the same decision as the one that was reversed.

## What is coupled to this app

Roughly 70% generic logic in 30% Laravel Cloud identity. The chrome sits in three places and every
component touches all three:

- `Gutter` — the timeline rail. A product decision, not a component.
- `glyphs.tsx` — `RAIL_COLOR`, the glyph set, the colour table (cyan active, green value).
- `output.tsx` — `writeBlock`, the `╭`/`╰` caps, `scheduleClose`, the `answered()` collapse.

Every prompt opens with `{glyph.bar}` and wraps itself in `<Gutter isBox>` + `<TitledBox>`.

## What is already free-standing

These import nothing from Ink and would move unchanged. This is the part no JS TUI library has
packaged, and the part worth the most to anyone else:

| module                   | what it knows                                                                                                                                                        |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `keys.ts`                | one stdin callback carries several keystrokes; a control character only parses into `key.ctrl` when it arrives alone; a pty sends CR+LF so `key.return` goes missing |
| `edit.ts`                | line editing — arrows, ctrl-a/e/b/f/w, grapheme-correct                                                                                                              |
| `wrap.ts`                | word wrap where every line is an exact slice, so cursor offset to row and column is subtraction rather than the arithmetic Prompts needs                             |
| `scroll.ts`              | viewport window and scrollbar thumb                                                                                                                                  |
| `column-widths.ts`       | the P90 column algorithm                                                                                                                                             |
| `truncate.ts`, `cell.ts` | display-width clipping and padding                                                                                                                                   |
| `validate.ts`            | the required/validate/transform ladder                                                                                                                               |
| `task-log.ts`            | reporting from work in flight, via `useSyncExternalStore`                                                                                                            |

Two findings that are not code but belong in any such package: call `waitUntilRenderFlush()` before
`clear()`, because Ink throttles renders and a pending one repaints what you just erased; and
`cleanup()` rather than `unmount()`, because unmount leaves the instance registered and the next
`render()` reuses a dead one.

## Parity gap against `laravel/prompts`

Built here: text, password, number, textarea, autocomplete, select, multiselect, confirm, datatable,
table, note, spinner, task.

Missing: search, multisearch, suggest, pause, progress, notify, clear, grid, callout, title, and
`FormBuilder`/`FormStep`. Several are an afternoon between them — `pause`, `clear`, `title`,
`callout`. `search` and `suggest` were built and reverted here because this CLI has one call site
for `search` and none for `suggest`; they would come back for a package.

## The real cost

Parity maintenance, and there is already evidence it bites. `cloud-cli`'s
`app/Prompts/TaskRenderer.php` has diverged from the official one — different message indentation,
no horizontal rule. That fork got ported here by mistake before Joe pointed at `~/Dev/prompts`. Two
implementations of the same prompts in two languages will drift unless someone owns it, and a
behaviour difference between PHP and JS is worse than a missing feature, because nobody notices
until it is wrong.

## Order of work, if it ever happens

1. Extract the pure modules above.
2. Split each component into logic and presentation. The reducers are already pure and fold
   keystrokes, which is the hard half.
3. Add the theme seam and a default theme.
4. Close the parity gap.
5. Tests. This is the gap that actually blocks publishing: they have been paused throughout, and
   the one UI test file still asserts the pre-redesign `Gutter`.

Peer range would be narrow — `useAnimation`, `renderToString` and `waitUntilRenderFlush` are Ink 7
only.
