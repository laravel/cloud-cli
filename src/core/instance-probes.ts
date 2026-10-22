import type { InstanceProbe, InstanceProbes } from '../models/types.js'
import type { Ui } from '../ui/headless.js'

/**
 * An app cluster's custom health checks, as `--startup-probe`, `--readiness-probe` and
 * `--liveness-probe` spell them: `path=/up,tries=60`, or `none` to remove one.
 *
 * The API replaces every check at once, so a change to one is merged into what is in force before
 * it is sent. The bounds are the update request's own; checking them here costs no request.
 */

export const CHECKS = ['startup', 'readiness', 'liveness'] as const

export type Check = (typeof CHECKS)[number]

type NumberKey = Exclude<keyof InstanceProbe, 'path'>

const LIMITS: Record<NumberKey, [number, number]> = {
  port: [1, 65_535],
  delay: [0, 600],
  interval: [1, 300],
  timeout: [1, 120],
  tries: [1, 1000],
}

const KEYS = ['path', ...(Object.keys(LIMITS) as NumberKey[])] as const

const PATH_MAX = 255

const STARTUP_MAX_SECONDS = 600

/** What changes, by check: a check to put in place, or `null` to remove it. */
export type ProbeChanges = Partial<Record<Check, InstanceProbe | null>>

export const checkName = (check: Check): string =>
  `${check[0]?.toUpperCase() ?? ''}${check.slice(1)}`

export const checkLabel = (check: Check): string => `${checkName(check)} check`

/** Throws a sentence fit to follow `Invalid --startup-probe value: `. */
export function parseProbe(check: Check, spec: string): InstanceProbe | null {
  const trimmed = spec.trim()

  if (trimmed === 'none') {
    return null
  }

  if (trimmed === '') {
    throw new Error('provide comma-separated key=value pairs, or none to remove the check.')
  }

  const probe: InstanceProbe = {}

  for (const pair of trimmed.split(',')) {
    const at = pair.indexOf('=')

    if (at === -1) {
      throw new Error(`"${pair}" is not a key=value pair.`)
    }

    const key = pair.slice(0, at).trim()
    const value = pair.slice(at + 1).trim()

    if (!(KEYS as readonly string[]).includes(key)) {
      throw new Error(`unknown key "${key}". Use path, port, delay, interval, timeout, or tries.`)
    }

    const field = key as (typeof KEYS)[number]

    if (probe[field] !== undefined) {
      throw new Error(`${field} is set more than once.`)
    }

    if (value === '') {
      throw new Error(`${field} needs a value.`)
    }

    const error = fieldError(field, value)

    if (error !== undefined) {
      throw new Error(error)
    }

    if (field === 'path') {
      probe.path = value
    } else {
      probe[field] = Number(value)
    }
  }

  const error = budgetError(check, probe)

  if (error !== undefined) {
    throw new Error(error)
  }

  return probe
}

function fieldError(field: (typeof KEYS)[number], value: string): string | undefined {
  if (field === 'path') {
    return value.length > PATH_MAX ? `path may be at most ${PATH_MAX} characters.` : undefined
  }

  const [min, max] = LIMITS[field]

  if (!/^\d+$/.test(value)) {
    return `${field} must be a whole number.`
  }

  const number = Number(value)

  return number < min || number > max ? `${field} must be between ${min} and ${max}.` : undefined
}

/** Cloud fills unset timings with defaults nothing public states, so only what was given counts. */
function budgetError(check: Check, probe: InstanceProbe): string | undefined {
  if (check !== 'startup' || probe.interval === undefined || probe.tries === undefined) {
    return undefined
  }

  const seconds = (probe.delay ?? 0) + probe.interval * probe.tries

  return seconds <= STARTUP_MAX_SECONDS
    ? undefined
    : `the startup check may take at most ${STARTUP_MAX_SECONDS} seconds (delay + interval × tries), this one takes ${seconds}.`
}

/** `path=/up,tries=60`; `defaults` for a check with nothing overridden; `not set` for none. */
export function formatProbe(probe: InstanceProbe | null | undefined): string {
  if (probe === null || probe === undefined) {
    return 'not set'
  }

  const pairs = KEYS.filter((key) => probe[key] !== undefined && probe[key] !== null).map(
    (key) => `${key}=${String(probe[key])}`,
  )

  return pairs.length === 0 ? 'defaults' : pairs.join(',')
}

/** The body's `probes`: what is in force with the changes applied, or null when nothing is left. */
export function mergeProbes(
  current: InstanceProbes | null,
  changes: ProbeChanges,
): InstanceProbes | null {
  const merged: InstanceProbes = { ...current }

  for (const check of CHECKS) {
    const change = changes[check]

    if (change === null) {
      delete merged[check]
    } else if (change !== undefined) {
      merged[check] = change
    }
  }

  return Object.keys(merged).length === 0 ? null : merged
}

/**
 * Asks which checks to change, then each one. A check in force can be removed outright; any other
 * is asked field by field, blank leaving the field to Cloud's default.
 */
export async function askProbes(
  ui: Ui,
  current: InstanceProbes | null,
  seeded: ProbeChanges = {},
): Promise<ProbeChanges> {
  const checks = await ui.multiselect({
    label: 'Which health checks do you want to edit?',
    options: CHECKS.map((check) => ({
      value: check,
      label: `${checkName(check)} (${formatProbe(current?.[check])})`,
    })),
    defaultValues: CHECKS.filter((check) => seeded[check] !== undefined),
    hint: 'Checks you leave out keep their current settings.',
    required: true,
  })

  const changes: ProbeChanges = {}

  for (const check of CHECKS.filter((each) => checks.includes(each))) {
    changes[check] = await askProbe(ui, check, current?.[check] ?? null, seeded[check])
  }

  return changes
}

export async function askProbe(
  ui: Ui,
  check: Check,
  inForce: InstanceProbe | null,
  seeded: InstanceProbe | null | undefined,
): Promise<InstanceProbe | null> {
  const label = checkLabel(check)

  if (inForce !== null) {
    const action = await ui.select({
      label,
      options: [
        { value: 'edit', label: 'Edit' },
        { value: 'remove', label: 'Remove' },
      ],
      defaultValue: seeded === null ? 'remove' : 'edit',
    })

    if (action === 'remove') {
      return null
    }
  }

  let starting: InstanceProbe = seeded ?? inForce ?? {}

  for (;;) {
    const probe: InstanceProbe = {}

    for (const key of KEYS) {
      const entered = (
        await ui.text({
          label: `${label}: ${key}`,
          defaultValue: starting[key] === undefined ? '' : String(starting[key]),
          hint: fieldHint(key),
          validate: (input) => (input.trim() === '' ? undefined : fieldError(key, input.trim())),
        })
      ).trim()

      if (entered === '') {
        continue
      }

      if (key === 'path') {
        probe.path = entered
      } else {
        probe[key] = Number(entered)
      }
    }

    const error =
      Object.keys(probe).length === 0
        ? 'Set at least one field, or remove the check.'
        : budgetError(check, probe)

    if (error === undefined) {
      return probe
    }

    ui.error(`${error[0]?.toUpperCase() ?? ''}${error.slice(1)}`)

    starting = probe
  }
}

function fieldHint(key: (typeof KEYS)[number]): string {
  if (key === 'path') {
    return 'A path makes this an HTTP check, a port alone makes it TCP. Blank to unset.'
  }

  const [min, max] = LIMITS[key]
  const unit = key === 'port' || key === 'tries' ? '' : ' seconds'

  return `${min}–${max}${unit}. Blank to unset.`
}
