import { paint, width as widthOf, type Style, type View } from '@laravel/baton/components'
import { printable, raw } from '@laravel/baton/utils'
import type { Cloud } from '../../core/daydream.js'

/**
 * The organization's environments as clouds drifting over a field, until `q`.
 *
 * Only two numbers move: `tick`, the clock, and `drift`, how far the wind has carried the sky.
 * Every position is worked out from them, so a frame is the same however it was reached. They are
 * apart because a gust moves the clouds without hurrying the rain or the stars. Clouds sit in lanes
 * that drift at different speeds, and a lane is wider than the screen when it holds more than fit,
 * so every environment comes past eventually.
 */

export type DaydreamOptions = {
  initial: readonly Cloud[]
  read: () => Promise<readonly Cloud[]>
}

type DaydreamState = {
  tick: number
  drift: number
  /** Environment id to the tick its rainbow fades on. */
  rainbows: Readonly<Record<string, number>>
  clouds: readonly Cloud[]
  night: boolean
  /** Set once `n` has chosen day or night, so a refresh doesn't take it back to the clock. */
  pinned: boolean
  /** The tick a gust dies down on. */
  gust: number
  /** The tick a shower stops on. */
  shower: number
}

const TICK_MS = 100
const REFRESH_MS = 30_000

/** About nine seconds: long enough to notice, short enough to stay a surprise. */
const RAINBOW_TICKS = 90

const GUST_TICKS = 30

/** How many times its usual pace the wind carries the sky as a gust starts. */
const GUST_STRENGTH = 7

const SHOWER_TICKS = 60

/** One column short of the edge, for the reason `usable()` in Baton's `screen.ts` gives. */
const MARGIN = 1

const rows = (): number => process.stdout.rows || 24

const isNight = (now: Date): boolean => now.getHours() < 6 || now.getHours() >= 19

export function daydream({ initial, read }: DaydreamOptions): View<DaydreamState, void> {
  return {
    state: {
      tick: 0,
      drift: 0,
      rainbows: {},
      clouds: initial,
      night: isNight(new Date()),
      pinned: false,
      gust: 0,
      shower: 0,
    },
    render: (state, columns) => scene(state, columns - MARGIN, rows() - 1),
    keypress: (state, input, key, done) => {
      if (input === 'q' || key.escape) {
        done()

        return state
      }

      if (input === ' ') {
        return { ...state, gust: state.tick + GUST_TICKS }
      }

      if (input === 'r') {
        return { ...state, shower: state.tick + SHOWER_TICKS }
      }

      if (input === 'n') {
        return { ...state, night: !state.night, pinned: true }
      }

      return state
    },
    start: ({ update }) => {
      const clock = setInterval(() => {
        update(advance)
      }, TICK_MS)

      const refresh = setInterval(() => {
        // A screensaver that dies on a network blip is worse than one that is a little stale.
        read().then(
          (clouds) => {
            update((state) => clearedUp(state, clouds))
          },
          () => {},
        )
      }, REFRESH_MS)

      return () => {
        clearInterval(clock)
        clearInterval(refresh)
      }
    },
  }
}

/** One tick, with a gust's push fading as it dies down. */
function advance(state: DaydreamState): DaydreamState {
  const left = Math.max(0, state.gust - state.tick) / GUST_TICKS

  return { ...state, tick: state.tick + 1, drift: state.drift + 1 + (GUST_STRENGTH - 1) * left }
}

/** New weather, with a rainbow over every cloud that was raining and no longer is. */
function clearedUp(state: DaydreamState, clouds: readonly Cloud[]): DaydreamState {
  const was = new Map(state.clouds.map((cloud) => [cloud.environmentId, cloud.weather]))
  const rainbows = { ...state.rainbows }

  for (const cloud of clouds) {
    const before = was.get(cloud.environmentId)

    if ((before === 'drizzle' || before === 'storm') && cloud.weather === 'clear') {
      rainbows[cloud.environmentId] = state.tick + RAINBOW_TICKS
    }
  }

  return { ...state, clouds, rainbows, night: state.pinned ? state.night : isNight(new Date()) }
}

type Ink =
  | 'blank'
  | 'cloud'
  | 'storm'
  | 'faded'
  | 'flash'
  | 'rain'
  | 'bolt'
  | 'star'
  | 'twinkle'
  | 'sun'
  | 'moon'
  | 'bird'
  | 'hill'
  | 'name'
  | 'failing'
  | 'environment'
  | 'zzz'
  | 'footer'
  | 'wisp'
  | 'plane'
  | 'banner'
  | 'meteor'
  | 'firefly'
  | 'tree'
  | 'windmill'
  | 'red'
  | 'yellow'
  | 'green'
  | 'blue'

const INKS: Record<Ink, Style> = {
  blank: {},
  cloud: { color: 'white', bold: true },
  storm: { color: 'gray', bold: true },
  faded: { color: 'gray', dim: true },
  flash: { color: 'yellow', bold: true },
  rain: { color: 'blue' },
  bolt: { color: 'yellow', bold: true },
  star: { dim: true },
  twinkle: { color: 'white', bold: true },
  sun: { color: 'yellow', bold: true },
  moon: { color: 'white' },
  bird: { dim: true },
  hill: { color: 'green', dim: true },
  name: { color: 'white' },
  failing: { color: 'red' },
  environment: { dim: true },
  zzz: { color: 'cyan', dim: true },
  footer: { dim: true },
  wisp: { color: 'gray', dim: true },
  plane: { color: 'white' },
  banner: { color: 'cyan' },
  meteor: { color: 'white', bold: true },
  firefly: { color: 'yellow', bold: true },
  tree: { color: 'green' },
  windmill: { color: 'white', dim: true },
  red: { color: 'red' },
  yellow: { color: 'yellow' },
  green: { color: 'green' },
  blue: { color: 'blue' },
}

type Cell = { character: string; ink: Ink }

type Canvas = { cells: Cell[][]; width: number; height: number }

function canvas(width: number, height: number): Canvas {
  const cells = Array.from({ length: height }, () =>
    Array.from({ length: width }, (): Cell => ({ character: ' ', ink: 'blank' })),
  )

  return { cells, width, height }
}

function put(target: Canvas, x: number, y: number, character: string, ink: Ink): void {
  const column = Math.round(x)
  const row = Math.round(y)

  if (row < 0 || row >= target.height || column < 0 || column >= target.width) {
    return
  }

  target.cells[row]![column] = { character, ink }
}

/**
 * Text from the API, one cell per character.
 *
 * `printable` takes out anything a terminal would obey, and a character that is not one column
 * wide becomes `?`, since the canvas is a grid and a wide one would push the rest of its row over.
 */
function write(target: Canvas, x: number, y: number, text: string, ink: Ink): void {
  let column = x

  for (const character of printable(text)) {
    put(target, column, y, widthOf(character) === 1 ? character : '?', ink)
    column += 1
  }
}

/** Runs of one ink painted together, so a frame is not an escape sequence per cell. */
function toLines(target: Canvas): string[] {
  return target.cells.map((row) => {
    let out = ''
    let run = ''
    let ink: Ink = 'blank'

    for (const cell of row) {
      if (cell.ink !== ink) {
        out += paint(raw(run), INKS[ink])
        run = ''
        ink = cell.ink
      }

      run += cell.character
    }

    return out + paint(raw(run), INKS[ink])
  })
}

/**
 * Clouds by size, smallest first, a few outlines each. Spaces inside the outline are cloud and
 * cover what is behind; spaces outside it on either end are sky.
 */
const SHAPES: readonly (readonly (readonly string[])[])[] = [
  [
    ['   .--.   ', ' _(    )_ ', '(________)'],
    ['  .-~~-.  ', ' (      ) ', "  `-..-'  "],
    ['    _  _    ', '  _( )( )_  ', ' (        ) ', "  `------'  "],
    [' .-.  .-. ', "(   `'   )", " `-.__.-' "],
  ],
  [
    ['      .--.      ', '   .-(    ).    ', ' _(          )_ ', '(______________)'],
    ['     .-~~~-.     ', ' .- ~       ~-.  ', '(               )', " `-._________.-' "],
    ['    .--.   .--.    ', " .-(    `-'    )-. ", '(                 )', " `--.________.--'  "],
    ['    _  _   _    ', '  _( )( )_( )_  ', ' (            ) ', "  `----------'  "],
  ],
  [
    [
      '         .--.    .-.       ',
      '     .--(    )--(   )_     ',
      '  .-(                 )-.  ',
      ' (                       ) ',
      '(_________________________)',
    ],
    [
      '           .-~~~-.           ',
      '   .- ~ ~-(       )_ _       ',
      '  /                    ~ -.  ',
      ' |                         \\ ',
      "  \\                        .'",
      '    ~- . _____________ . -~  ',
    ],
    [
      '       .--.        .--.       ',
      '    .-(    )-.  .-(    )-.    ',
      "  _(          `'          )_  ",
      ' (                          ) ',
      "  `-.____________________.-'  ",
    ],
  ],
]

const MIRRORED: Readonly<Record<string, string>> = {
  '(': ')',
  ')': '(',
  '/': '\\',
  '\\': '/',
  '`': "'",
  "'": '`',
}

const span = (shape: readonly string[]): number => Math.max(...shape.map((row) => row.length))

/** The same cloud facing the other way, so each outline counts twice. */
function mirror(shape: readonly string[]): string[] {
  const width = span(shape)

  return shape.map((row) =>
    row
      .padEnd(width)
      .split('')
      .reverse()
      .map((character) => MIRRORED[character] ?? character)
      .join(''),
  )
}

const ALL = SHAPES.flat()
const WIDEST = Math.max(...ALL.map(span))
const TALLEST = Math.max(...ALL.map((shape) => shape.length))

/** A lane holds the tallest cloud, its label, and a row of air. */
const LANE_ROWS = TALLEST + 3

const HILL_ROWS = 2

const FOOTER_ROWS = 1

/** Columns a cloud gets in its lane, label and gap included. */
const SPACING = WIDEST + 8

/** A stable number for an id, so a cloud's quirks don't change between frames or runs. */
function seed(text: string): number {
  let hash = 2166136261

  for (const character of text) {
    hash ^= character.codePointAt(0) ?? 0
    hash = Math.imul(hash, 16777619)
  }

  // FNV alone barely changes between `tree-1` and `tree-2`; this spreads neighbors apart.
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85ebca6b)
  hash ^= hash >>> 13
  hash = Math.imul(hash, 0xc2b2ae35)
  hash ^= hash >>> 16

  return hash >>> 0
}

const modulo = (value: number, by: number): number => ((value % by) + by) % by

type Placed = { cloud: Cloud; shape: readonly string[]; x: number; y: number; seed: number }

function place(clouds: readonly Cloud[], drift: number, width: number, sky: number): Placed[] {
  const lanes = Math.max(1, Math.floor(sky / LANE_ROWS))
  const perLane = Math.ceil(clouds.length / lanes)
  const world = Math.max(width + WIDEST + 12, perLane * SPACING)

  return clouds.map((cloud, index) => {
    const quirk = seed(cloud.environmentId)
    const lane = index % lanes
    const slot = Math.floor(index / lanes)
    const outlines = SHAPES[cloud.size] ?? SHAPES[1]!
    const outline = outlines[quirk % outlines.length]!
    const shape = (quirk >> 4) % 2 === 0 ? outline : mirror(outline)
    // Lanes drift at different speeds for depth, each cloud a little off its lane's pace. Each
    // lane's first cloud starts somewhere on screen, so a small organization doesn't open on an
    // empty sky.
    const speed = (0.08 + 0.05 * ((lane * 7 + 3) % 4)) * (0.92 + ((quirk >> 8) % 16) / 100)
    const start = WIDEST + slot * (world / perLane) + width * (0.25 + 0.5 * ((lane * 0.618) % 1))
    const bottom = 1 + lane * LANE_ROWS + TALLEST - ((quirk >> 12) % 3)

    return {
      cloud,
      shape,
      x: modulo(start - speed * drift, world) - WIDEST,
      y: bottom - shape.length,
      seed: quirk,
    }
  })
}

function scene(state: DaydreamState, width: number, height: number): string[] {
  const target = canvas(Math.max(1, width), Math.max(1, height))
  const ground = height - HILL_ROWS - FOOTER_ROWS
  const placed = place(state.clouds, state.drift, width, ground - 1)

  if (state.night) {
    stars(target, state.tick, ground)
    moon(target, width)
    meteor(target, state.tick, ground)
  } else {
    sun(target, state.tick, width)
    flock(target, state.tick, width, ground)
  }

  wisps(target, state.drift, ground)

  for (const cloud of placed) {
    const fades = state.rainbows[cloud.cloud.environmentId]

    if (fades !== undefined && fades > state.tick) {
      rainbow(target, cloud)
    }
  }

  for (const cloud of placed) {
    weather(target, cloud, state.tick, ground, state.shower > state.tick)
  }

  for (const cloud of placed) {
    stamp(target, cloud, state.tick)
  }

  // In front of the clouds, so the banner can be read.
  plane(target, state, ground)
  hills(target, ground)
  scenery(target, state.drift, ground)

  if (state.night) {
    fireflies(target, state.tick, ground)
  }

  footer(target, state, height)

  return toLines(target)
}

function stars(target: Canvas, tick: number, ground: number): void {
  const count = Math.floor((target.width * ground) / 45)

  for (let index = 0; index < count; index++) {
    const spot = seed(`star-${index}`)
    const x = spot % target.width
    const y = Math.floor(spot / target.width) % Math.max(1, ground)
    const phase = (Math.floor(tick / 7) + spot) % 23
    const lit = phase === 0

    put(target, x, y, lit ? '*' : spot % 5 === 0 ? '+' : '.', lit ? 'twinkle' : 'star')
  }
}

function moon(target: Canvas, width: number): void {
  const x = width - 10

  write(target, x, 1, ' .-.', 'moon')
  write(target, x, 2, '(  (', 'moon')
  write(target, x, 3, " `-'", 'moon')
}

function sun(target: Canvas, tick: number, width: number): void {
  const x = width - 14
  const wide = Math.floor(tick / 12) % 2 === 0

  const rays = wide
    ? ['  \\  |  /', ' -- (O) --', '  /  |  \\']
    : ['   \\ | /', '  - (O) -', '   / | \\']

  rays.forEach((row, index) => {
    write(target, x, 1 + index, row, 'sun')
  })
}

/** A few birds in a loose V now and then, on a different row each pass. */
function flock(target: Canvas, tick: number, width: number, ground: number): void {
  const travel = width + 80
  const distance = tick * 0.35
  const pass = Math.floor(distance / travel)
  const x = width - modulo(distance, travel)
  const y = 2 + ((pass * 5) % Math.max(1, Math.floor(ground / 2)))
  const birds = 1 + (pass % 4)

  for (let index = 0; index < birds; index++) {
    const flap = Math.floor(tick / 3 + index) % 2 === 0

    write(target, x + index * 4, y + (index % 2), flap ? '\\v/' : '-v-', 'bird')
  }
}

/** Faint scraps of cloud far behind the rest, drifting slower, there for depth alone. */
function wisps(target: Canvas, drift: number, ground: number): void {
  const count = Math.max(2, Math.floor((target.width * ground) / 700))
  const world = target.width + 20

  for (let index = 0; index < count; index++) {
    const quirk = seed(`wisp-${index}`)
    const x = modulo((quirk % world) - drift * (0.03 + (quirk % 5) / 100), world) - 10
    const y = (quirk >> 8) % Math.max(1, ground - 2)

    write(target, x, y, WISPS[quirk % WISPS.length]!, 'wisp')
  }
}

const WISPS = ['~~~', '.-~~-.', '-=~=-', '~-~', '.~~~~.']

/** Every so often, a streak from upper right to lower left. */
function meteor(target: Canvas, tick: number, ground: number): void {
  const cycle = Math.floor(tick / 160)
  const age = tick % 160

  if (age >= 8) {
    return
  }

  const quirk = seed(`meteor-${cycle}`)
  const x = target.width / 3 + (quirk % Math.max(1, Math.floor(target.width / 2))) - age * 2
  const y = 1 + ((quirk >> 8) % Math.max(1, Math.floor(ground / 3))) + age

  put(target, x, y, '*', 'meteor')
  put(target, x + 2, y - 1, '.', 'star')
  put(target, x + 4, y - 2, '.', 'star')
}

/** A pass about every ninety seconds, the first fifteen seconds after the sky opens. */
const PLANE_CYCLE = 900
const PLANE_FIRST = 150

/** Now and then, a plane towing a banner that says what the sky is showing. */
function plane(target: Canvas, state: DaydreamState, ground: number): void {
  const banner = `[ ${summary(state.clouds)} ]`
  const craft = state.night ? '<=(o)=-' : '<=(__)=-'
  const length = craft.length + 4 + banner.length
  const flown = state.tick + PLANE_CYCLE - PLANE_FIRST
  const distance = (flown % PLANE_CYCLE) * 0.5

  if (state.clouds.length === 0 || distance > target.width + length) {
    return
  }

  const pass = Math.floor(flown / PLANE_CYCLE)
  const x = target.width - distance
  const y = 1 + ((pass * 3) % Math.max(1, Math.floor(ground / 3)))

  write(target, x, y, craft, 'plane')
  write(target, x + craft.length, y, '~~~~', 'wisp')
  write(target, x + craft.length + 4, y, banner, 'banner')

  if (state.night && Math.floor(state.tick / 5) % 2 === 0) {
    put(target, x + 3, y - 1, '.', 'red')
  }
}

const WORDS: Readonly<Record<Cloud['weather'], string | null>> = {
  clear: null,
  drizzle: 'deploying',
  storm: 'failing',
  asleep: 'hibernating',
  stopped: 'stopped',
}

function summary(clouds: readonly Cloud[]): string {
  const counts = new Map<string, number>()

  for (const cloud of clouds) {
    const word = WORDS[cloud.weather]

    if (word !== null) {
      counts.set(word, (counts.get(word) ?? 0) + 1)
    }
  }

  const total = `${clouds.length} environment${clouds.length === 1 ? '' : 's'}`

  return [total, ...[...counts].map(([word, count]) => `${count} ${word}`)].join(' · ')
}

const RAINBOW: readonly Ink[] = ['red', 'yellow', 'green', 'blue']

/** Arcs above the cloud's middle, outermost first; the cloud is drawn over their feet. */
function rainbow(target: Canvas, { shape, x, y }: Placed): void {
  const middle = x + span(shape) / 2
  const base = y + shape.length - 1
  const inner = span(shape) / 2 + 1

  RAINBOW.forEach((ink, band) => {
    const radius = inner + RAINBOW.length - band

    for (let dx = -radius; dx <= radius; dx++) {
      const rise = Math.round(Math.sqrt(Math.max(0, 1 - (dx / radius) ** 2)) * radius * 0.45)
      const next = Math.round(
        Math.sqrt(Math.max(0, 1 - (Math.min(radius, Math.abs(dx) + 1) / radius) ** 2)) *
          radius *
          0.45,
      )

      // Where the arc is steep, fill down to the next column's height so it doesn't break up.
      for (let dy = next; dy <= rise; dy++) {
        put(target, middle + dx, base - dy, '█', ink)
      }
    }
  })
}

function weather(
  target: Canvas,
  placed: Placed,
  tick: number,
  ground: number,
  shower: boolean,
): void {
  const { cloud, shape, x, y, seed: quirk } = placed
  const bottom = y + shape.length
  const fall = Math.min(7, ground - bottom)

  if (cloud.weather === 'drizzle' || cloud.weather === 'storm' || shower) {
    const storm = cloud.weather === 'storm'
    const every = storm ? 2 : 3
    // All rain leans the way the wind carries the clouds, a storm's harder.
    const lean = storm ? 1 / 2 : 1 / 3

    for (let offset = 1; offset <= span(shape) - 2; offset++) {
      if (modulo(offset + quirk, every) !== 0) {
        continue
      }

      // Scattered per column of the cloud, not of the screen: a phase that steps evenly from one
      // column to the next lines the drops up into streaks slanting against the wind.
      const phase = seed(`${quirk}-${offset}`)
      const drop = modulo(Math.floor(tick * (storm ? 1 : 0.5)) + phase, fall + 3)

      if (drop < fall) {
        put(target, x + offset - drop * lean, bottom + drop, '/', 'rain')
      }
    }
  }

  if (cloud.weather === 'storm' && flashing(tick, quirk)) {
    const middle = x + Math.floor(span(shape) / 2)

    BOLT.forEach((piece, index) => {
      if (index < fall) {
        write(target, middle, bottom + index, piece, 'bolt')
      }
    })
  }

  if (cloud.weather === 'asleep') {
    const shown = modulo(Math.floor(tick / 6) + quirk, 5)
    const edge = x + shape[0]!.trimEnd().length

    SNORES.slice(0, shown).forEach((letter, index) => {
      put(target, edge + index * 2, y - 1 - index, letter, 'zzz')
    })
  }
}

const BOLT = [' /', '/_', ' /', '/']

const SNORES = ['z', 'z', 'Z']

const flashing = (tick: number, quirk: number): boolean => modulo(tick + quirk, 45) < 2

function stamp(target: Canvas, placed: Placed, tick: number): void {
  const { cloud, shape, x, y, seed: quirk } = placed
  const ink = inkFor(cloud, tick, quirk)

  shape.forEach((row, offset) => {
    const first = row.length - row.trimStart().length
    const last = row.trimEnd().length

    for (let column = first; column < last; column++) {
      put(target, x + column, y + offset, row[column]!, ink)
    }
  })

  const width = span(shape)
  // Cleaned before measuring, so the name's share of the label is counted the way it is drawn.
  const name = printable(cloud.application)
  const label = `${name} · ${printable(cloud.environment)}`
  const room = Math.max(width + 10, 24)
  const shown = label.length > room ? `${label.slice(0, room - 1)}…` : label
  const start = x + Math.floor((width - shown.length) / 2)
  const row = y + shape.length

  write(target, start, row, shown, 'environment')
  write(target, start, row, shown.slice(0, Math.min(name.length, shown.length)), nameInk(cloud))
}

function inkFor(cloud: Cloud, tick: number, quirk: number): Ink {
  if (cloud.weather === 'storm') {
    return flashing(tick, quirk) ? 'flash' : 'storm'
  }

  if (cloud.weather === 'asleep' || cloud.weather === 'stopped') {
    return 'faded'
  }

  return 'cloud'
}

const nameInk = (cloud: Cloud): Ink => (cloud.weather === 'storm' ? 'failing' : 'name')

/** Rolling hills along the bottom, fixed in place so only the sky moves. */
const high = (x: number): boolean => Math.sin(x / 7) + Math.sin(x / 17 + 1) > 0.6

function hills(target: Canvas, ground: number): void {
  for (let x = 0; x < target.width; x++) {
    const up = high(x)

    if (up && !high(x - 1)) {
      put(target, x, ground + 1, '/', 'hill')
    } else if (up && !high(x + 1)) {
      put(target, x, ground + 1, '\\', 'hill')
    } else if (up) {
      put(target, x, ground, '_', 'hill')
      put(target, x, ground + 1, ' ', 'hill')
    } else {
      put(target, x, ground + 1, '_', 'hill')
    }
  }
}

/** A windmill turning with the wind on the first hilltop wide enough for one, and a few trees on the flat. */
function scenery(target: Canvas, drift: number, ground: number): void {
  for (let x = 4; x < target.width - 4; x++) {
    if (high(x - 2) && high(x - 1) && high(x) && high(x + 1) && high(x + 2)) {
      const blades = WINDMILL[Math.floor(drift / 4) % WINDMILL.length]!

      blades.forEach((row, index) => {
        write(target, x - 1, ground - 3 + index, row, 'windmill')
      })
      put(target, x, ground, '|', 'windmill')

      break
    }
  }

  for (let index = 0; index < Math.floor(target.width / 25); index++) {
    const x = seed(`tree-${index}`) % target.width

    if (!high(x) && !high(x - 1) && !high(x + 1)) {
      put(target, x, ground, '^', 'tree')
      put(target, x, ground + 1, '|', 'tree')
    }
  }
}

const WINDMILL: readonly (readonly string[])[] = [
  ['\\ /', ' + ', '/ \\'],
  [' | ', '-+-', ' | '],
]

/** A handful of lights over the hills, wandering and blinking. */
function fireflies(target: Canvas, tick: number, ground: number): void {
  const count = Math.max(3, Math.floor(target.width / 18))

  for (let index = 0; index < count; index++) {
    const quirk = seed(`firefly-${index}`)

    if (modulo(Math.floor(tick / 4) + quirk, 7) > 2) {
      continue
    }

    const x = (quirk % target.width) + Math.sin(tick / 25 + index) * 4
    const y = ground - 1 - Math.round((Math.sin(tick / 17 + quirk) + 1) * 1.5)

    put(target, x, y, '.', 'firefly')
  }
}

/** The keys, on a row of their own under the hills. An empty sky also says why it is empty. */
function footer(target: Canvas, state: DaydreamState, height: number): void {
  const keys = 'space for wind · r for rain · n for night · q to wake'
  const text = state.clouds.length === 0 ? `Not a cloud in the sky · ${keys}` : keys

  write(target, Math.floor((target.width - text.length) / 2), height - 1, text, 'footer')
}
