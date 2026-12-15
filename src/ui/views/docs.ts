import {
  dim,
  edit,
  FRAMES,
  graphemes,
  INTERVAL,
  padEnd,
  paint,
  RAIL_COLOR,
  rule,
  titledBox,
  valueWithCursor,
  type Edit,
  type Key,
  type Lines,
  type View,
} from '@laravel/baton/components'
import { markdownDocument, type MarkdownDocument } from '@laravel/baton/markdown'
import { withoutPreamble, type DocsPage, type DocsResult } from '../../core/docs.js'
import { line, spread } from './line.js'

/**
 * The docs on the whole screen: search as you type, then read a page without leaving the terminal.
 *
 * `deploy:monitor`'s split: the view owns the keys, the layout and when to ask; the caller owns
 * the requests and hands them over as `search` and `read`. A search waits for typing to pause, and
 * an answer to an older query than the one on screen is dropped.
 *
 * Links on a page are followed in place: Tab moves between those on screen, Enter follows one. A
 * page of these docs opens here, an anchor scrolls to its heading, and anything else goes to the
 * browser. Escape walks back through what was followed.
 */

export type DocsViewOptions = {
  query?: string | undefined
  /** Opens straight onto a page, for `docs:read`. Escape then leaves rather than going back. */
  page?: DocsPage | undefined
  search: (query: string) => Promise<DocsResult[]>
  read: (page: string) => Promise<DocsPage | null>
  open: (url: string) => Promise<void>
  /** The page and section a link goes to when it is into these docs, or null. */
  target: (href: string) => { page: string; anchor: string | null } | null
  /** Where the page's own links start, so one that is relative still opens. */
  root: string
}

/** What a person was last looking at when they left, for the command's closing line. */
export type DocsVisit = { query: string; page: DocsPage | null }

type Anchor = { slug: string | null; text: string | null }

type Reading = {
  page: DocsPage
  scroll: number
  /** The heading to open at, by slug or by its text. Settled into `scroll` on the first key. */
  anchor: Anchor | null
  /** The link Tab has landed on, by its place in the page's links. */
  focus: number | null
}

type DocsState = {
  query: Edit
  results: DocsResult[]
  selected: number
  searching: boolean
  /** A failed search, read or link, said until the next one. */
  problem: string | null
  loading: boolean
  reading: Reading | null
  /** The pages and places a followed link left, newest last. */
  history: Reading[]
  /** The last page opened, kept after going back to the results. */
  lastRead: DocsPage | null
  frame: number
}

type Go = { page: string; anchor: Anchor | null }

type DocumentOf = (page: DocsPage, focus: number | null) => MarkdownDocument

/** How long typing has to pause before it costs a request. */
const PAUSE_MS = 250

/** One column short of the edge, for the reason `usable()` in Baton's `screen.ts` gives. */
const MARGIN = 1

/** Prose past this is hard to follow back to the next line's start. */
const MEASURE = 100

const rows = (): number => process.stdout.rows || 24

/** Room kept at the end of the search line for `No results.` */
const STATUS_WIDTH = 12

export function docsView(options: DocsViewOptions): View<DocsState, DocsVisit> {
  // The view's keys reach the request loop through these, which `start` points at the real ones.
  let search = (): void => {}
  let go = (_to: Go): void => {}

  // Keys need the width the page was last drawn at, since that is where its links and headings
  // landed; `render` is the only thing told it.
  let width = 80

  // Drawing a page is the costly part of a frame, and the spinner redraws every 80ms.
  let drawn:
    | { page: DocsPage; measure: number; focus: number | null; document: MarkdownDocument }
    | undefined

  const documentOf: DocumentOf = (page, focus) => {
    const measure = bodyWidth(width)

    if (drawn?.page !== page || drawn.measure !== measure || drawn.focus !== focus) {
      // The header carries the title and stays put while the page scrolls, so the page's own goes.
      const body = withoutPreamble(page.markdown).replace(/^# .*\n/, '')

      drawn = {
        page,
        measure,
        focus,
        document: markdownDocument(body, {
          width: measure,
          root: options.root,
          focus: focus ?? undefined,
        }),
      }
    }

    return drawn.document
  }

  /** A reading with its anchor turned into the scroll it opened at, to come back to. */
  const settled = (reading: Reading): Reading => ({
    ...reading,
    scroll: scrollOf(reading, documentOf(reading.page, reading.focus)),
    anchor: null,
  })

  const initial = options.query ?? ''

  return {
    state: {
      query: { value: initial, cursor: graphemes(initial).length },
      results: [],
      selected: 0,
      searching: initial !== '',
      problem: null,
      loading: false,
      reading:
        options.page === undefined
          ? null
          : { page: options.page, scroll: 0, anchor: null, focus: null },
      history: [],
      lastRead: options.page ?? null,
      frame: 0,
    },

    render: (state, columns) => {
      width = columns - MARGIN

      return state.reading === null
        ? searchScreen(state, width, rows())
        : pageScreen(state, state.reading, width, rows(), documentOf, options.page !== undefined)
    },

    keypress: (state, input, key, done) => {
      if (state.reading !== null) {
        return readingKey({
          state,
          here: settled(state.reading),
          input,
          key,
          done,
          options,
          documentOf,
          go,
        })
      }

      if (key.escape) {
        done(visitOf(state))

        return state
      }

      if (key.upArrow || key.downArrow) {
        const step = key.upArrow ? -1 : 1
        const last = Math.max(0, state.results.length - 1)

        return { ...state, selected: Math.min(last, Math.max(0, state.selected + step)) }
      }

      if (key.return) {
        const chosen = state.results[state.selected]

        if (chosen === undefined) {
          return state
        }

        go({
          page: chosen.page,
          anchor: { slug: options.target(chosen.url)?.anchor ?? null, text: chosen.title },
        })

        return { ...state, loading: true, problem: null }
      }

      const next = edit(state.query, input, key)

      if (next === null || next.value === state.query.value) {
        return next === null ? state : { ...state, query: next }
      }

      search()

      return { ...state, query: next, searching: next.value.trim() !== '', problem: null }
    },

    start: ({ state, update }) => {
      let pause: NodeJS.Timeout | undefined
      let asked = 0

      const spinner = setInterval(() => {
        update((current) =>
          current.searching || current.loading ? { ...current, frame: current.frame + 1 } : current,
        )
      }, INTERVAL)

      search = () => {
        clearTimeout(pause)
        pause = setTimeout(() => {
          const query = state().query.value.trim()
          const ticket = ++asked

          if (query === '') {
            update((current) => ({ ...current, results: [], selected: 0, searching: false }))

            return
          }

          options.search(query).then(
            (results) => {
              if (ticket === asked) {
                update((current) => ({ ...current, results, selected: 0, searching: false }))
              }
            },
            (error: unknown) => {
              if (ticket === asked) {
                update((current) => ({ ...current, searching: false, problem: messageOf(error) }))
              }
            },
          )
        }, PAUSE_MS)
      }

      go = (to) => {
        options.read(to.page).then(
          (page) => {
            update((current) => {
              if (page === null) {
                return { ...current, loading: false, problem: `No page \`${to.page}\`.` }
              }

              // From a page, the page left is where Escape returns; from the results, Escape
              // returns to them, so nothing is kept.
              const history =
                current.reading === null ? [] : [...current.history, settled(current.reading)]

              return {
                ...current,
                loading: false,
                history,
                lastRead: page,
                reading: { page, scroll: 0, anchor: to.anchor, focus: null },
              }
            })
          },
          (error: unknown) => {
            update((current) => ({ ...current, loading: false, problem: messageOf(error) }))
          },
        )
      }

      if (initial.trim() !== '') {
        search()
      }

      return () => {
        clearTimeout(pause)
        clearInterval(spinner)
      }
    },
  }
}

function readingKey(context: {
  state: DocsState
  here: Reading
  input: string
  key: Key
  done: (visit: DocsVisit) => void
  options: DocsViewOptions
  documentOf: DocumentOf
  go: (to: Go) => void
}): DocsState {
  const { state, here, input, key, done, options, documentOf } = context

  if (input === 'q') {
    done(visitOf(state))

    return state
  }

  if (key.escape || key.backspace) {
    const previous = state.history.at(-1)

    if (previous !== undefined) {
      return { ...state, reading: previous, history: state.history.slice(0, -1), problem: null }
    }

    if (options.page !== undefined) {
      done(visitOf(state))

      return state
    }

    return { ...state, reading: null, problem: null }
  }

  if (input === 'o') {
    void options.open(here.page.url)

    return state
  }

  const document = documentOf(here.page, here.focus)
  const height = bodyHeight(rows())
  const last = Math.max(0, document.lines.length - height)
  const { scroll } = here

  if (key.tab) {
    const visible = document.links
      .map((link, index) => ({ line: link.line, index }))
      .filter((link) => link.line >= scroll && link.line < scroll + height)
      .map(({ index }) => index)

    const at = here.focus === null ? -1 : visible.indexOf(here.focus)
    const next = key.shift
      ? at <= 0
        ? visible.at(-1)
        : visible[at - 1]
      : at === -1 || at === visible.length - 1
        ? visible[0]
        : visible[at + 1]

    return { ...state, problem: null, reading: { ...here, focus: next ?? null } }
  }

  if (key.return) {
    const link = here.focus === null ? undefined : document.links[here.focus]

    return link === undefined ? state : follow({ ...context, href: link.href, document })
  }

  const moved =
    key.upArrow || input === 'k'
      ? scroll - 1
      : key.downArrow || input === 'j'
        ? scroll + 1
        : key.pageUp || input === 'b'
          ? scroll - height
          : key.pageDown || input === ' ' || input === 'f'
            ? scroll + height
            : key.home || input === 'g'
              ? 0
              : key.end || input === 'G'
                ? last
                : null

  if (moved === null) {
    return state
  }

  const top = Math.min(last, Math.max(0, moved))
  const focused = here.focus === null ? undefined : document.links[here.focus]
  // A focused link scrolled out of sight is no longer what Enter would follow.
  const stillShown = focused !== undefined && focused.line >= top && focused.line < top + height

  return {
    ...state,
    problem: null,
    reading: { ...here, scroll: top, focus: stillShown ? here.focus : null },
  }
}

/** An anchor scrolls this page; a page of the docs is read here; anything else opens outside. */
function follow(context: {
  state: DocsState
  here: Reading
  href: string
  document: MarkdownDocument
  options: DocsViewOptions
  go: (to: Go) => void
}): DocsState {
  const { state, here, href, document, options, go } = context

  const target = href.startsWith('#')
    ? { page: here.page.page, anchor: decodeURIComponent(href.slice(1)) }
    : options.target(href)

  if (target === null) {
    void options.open(href)

    return state
  }

  if (target.page !== here.page.page) {
    go({ page: target.page, anchor: { slug: target.anchor, text: null } })

    return { ...state, loading: true, problem: null }
  }

  const heading = document.headings.find((candidate) => candidate.slug === target.anchor)

  if (heading === undefined) {
    return { ...state, problem: `No section \`#${target.anchor ?? ''}\` on this page.` }
  }

  return {
    ...state,
    problem: null,
    history: [...state.history, here],
    reading: { ...here, focus: null, scroll: Math.max(0, heading.line - 1) },
  }
}

export const visitOf = (state: DocsState): DocsVisit => ({
  query: state.query.value.trim(),
  page: state.lastRead,
})

/** Where a page opens: at the heading an anchor names, by slug, then by its text. */
function scrollOf(reading: Reading, document: MarkdownDocument): number {
  if (reading.anchor === null) {
    return reading.scroll
  }

  const { slug, text } = reading.anchor
  const heading =
    document.headings.find((candidate) => slug !== null && candidate.slug === slug) ??
    document.headings.find(
      (candidate) => text !== null && candidate.text.toLowerCase() === text.trim().toLowerCase(),
    )

  return heading === undefined ? reading.scroll : Math.max(0, heading.line - 1)
}

function searchScreen(state: DocsState, width: number, height: number): Lines {
  const inner = width - 4
  // The prompt's glyph turns into a spinner while a search or a page is on its way, so the
  // results never move for it.
  const busy = state.searching || state.loading
  const glyph = busy
    ? paint(FRAMES[state.frame % FRAMES.length] ?? '◆', { color: 'cyan' })
    : paint('◆', { color: 'cyan' })

  const status =
    !busy && state.query.value.trim() !== '' && state.results.length === 0 && state.problem === null
      ? dim('No results.')
      : ''

  const prompt = spread(
    `${glyph} ${valueWithCursor({
      value: state.query.value,
      cursor: state.query.cursor,
      placeholder: 'Search the Laravel Cloud docs',
      maxWidth: inner - 2 - STATUS_WIDTH,
    })}`,
    status,
    inner,
  )

  // The box's borders, the prompt, the blank under it and the key line.
  const room = Math.max(2, height - 1 - 2 - 2 - 2)
  const shown = Math.floor(room / 2)
  const first = Math.min(
    Math.max(0, state.selected - shown + 1),
    Math.max(0, state.results.length - shown),
  )

  const body = state.results.slice(first, first + shown).flatMap((result, offset) => {
    const isSelected = first + offset === state.selected
    const marker = isSelected ? paint('›', { color: 'cyan' }) : ' '

    return [
      `${marker} ${line([[result.title, isSelected ? { color: 'cyan', bold: true } : {}]], inner - 2)}`,
      `  ${line([[`/${result.page}`, { dim: true }]], inner - 2)}`,
    ]
  })

  const problem = state.problem === null ? [] : [paint(state.problem, { color: 'red' })]
  const keys = hints(['↑↓', 'navigate'], ['enter', 'read'], ['esc', 'quit'])

  const content = [prompt, '', ...body]
  const padding = Math.max(0, height - 1 - 2 - content.length - 2 - problem.length)

  return titledBox(
    [...content, ...Array.from({ length: padding }, () => ''), ...problem, '', keys],
    { title: 'Laravel Cloud Docs', width, closed: true },
  )
}

function pageScreen(
  state: DocsState,
  reading: Reading,
  width: number,
  height: number,
  documentOf: DocumentOf,
  standalone: boolean,
): Lines {
  const measure = bodyWidth(width)
  const document = documentOf(reading.page, reading.focus)
  const { lines } = document
  const scroll = scrollOf(reading, document)
  const room = bodyHeight(height)
  const indent = ' '.repeat(Math.max(0, Math.floor((width - measure) / 2)))
  const shown = lines.slice(scroll, scroll + room)
  const bar = scrollbar(lines.length, room, scroll)

  const position = state.loading
    ? dim(`${FRAMES[state.frame % FRAMES.length] ?? ''} Opening...`)
    : dim(
        lines.length <= room
          ? 'All'
          : `${Math.round(((scroll + shown.length) / lines.length) * 100)}%`,
      )

  const header = spread(
    line([[reading.page.title, { bold: true }]], width - 20),
    dim(`/${reading.page.page}`),
    width,
  )

  // Escape goes back while there is somewhere to go back to: a page followed from, or the results.
  const leaves = state.history.length === 0 && standalone

  const keys = hints(
    ['↑↓', 'scroll'],
    ['tab', 'links'],
    ...(reading.focus === null ? [] : [['enter', 'follow'] as const]),
    ['o', 'browser'],
    leaves ? ['q', 'quit'] : ['esc', 'back'],
  )

  const footer = state.problem === null ? keys : paint(state.problem, { color: 'red' })

  return [
    header,
    rule(width),
    ...Array.from({ length: room }, (_, row) => {
      const text = shown[row] === undefined ? '' : `${indent}${shown[row]}`

      return bar === null ? text : `${padEnd(text, width - 1)}${bar(row)}`
    }),
    rule(width),
    spread(footer, position, width),
  ]
}

/**
 * The data table's scrollbar, a cyan thumb on a gray track at the right edge, but with the thumb
 * as tall as the share of the page on screen: a page is read to its end, so how much is left
 * matters as much as where you are. Null when the whole page fits.
 */
function scrollbar(total: number, room: number, scroll: number): ((row: number) => string) | null {
  if (total <= room) {
    return null
  }

  const size = Math.max(1, Math.round((room * room) / total))
  const last = total - room
  const top = Math.round((Math.min(scroll, last) / last) * (room - size))

  return (row) =>
    row >= top && row < top + size
      ? paint('┃', { color: 'cyan' })
      : paint('│', { color: RAIL_COLOR })
}

/** The header, its rule, the footer's rule, the footer, and the row kept clear at the bottom. */
const bodyHeight = (height: number): number => Math.max(1, height - 5)

const bodyWidth = (width: number): number => Math.min(MEASURE, width - 4)

const hints = (...pairs: (readonly [string, string])[]): string =>
  pairs.map(([key, label]) => `${key} ${dim(label)}`).join(dim(' • '))

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)
