import { CloudError } from './errors.js'
import type { Ui } from '../ui/headless.js'
import { booleanWord } from '@laravel/baton/oclif'

/**
 * Scale to zero on a cache: one setting to a person, two fields to the API.
 *
 * `uses_hibernation` switches it on and `hibernation_timeout` is the minutes of quiet before it
 * sleeps — required when the switch is on and meaningless otherwise — so the two cannot be
 * answered separately and one flag carries both. `null` is off.
 *
 * `instance:update` has its own version of this, because there the second field depends on what
 * kind of instance it is. The question reads the same on purpose.
 */

const MIN = 1
const MAX = 60

/** Minutes, when it is switched on and nothing says how many. */
const DEFAULT_MINUTES = 5

/** `--scale-to-zero=false` turns it off; anything else has to be the delay. */
export function scaleToZeroFromFlag(raw: string): number | null {
  if (raw.trim() === '' || booleanWord(raw) === false) {
    return null
  }

  const minutes = Number(raw)

  if (!Number.isInteger(minutes) || minutes < MIN || minutes > MAX) {
    throw new CloudError(
      `A cache scales to zero after a stretch of inactivity, so --scale-to-zero takes a number of minutes between ${MIN} and ${MAX}, not "${raw}". Pass --scale-to-zero=false to turn it off.`,
    )
  }

  return minutes
}

/**
 * The switch, then the delay behind it. Answering no skips the second question, which is the
 * whole reason it is two prompts rather than a number with a magic zero.
 */
export async function askScaleToZero(ui: Ui, inForce: number | null): Promise<number | null> {
  const on = await ui.confirm({ label: 'Use scale to zero?', defaultValue: inForce !== null })

  if (!on) {
    return null
  }

  const seeded = inForce ?? DEFAULT_MINUTES

  return (
    (await ui.number({
      label: 'Minutes of inactivity before sleeping',
      defaultValue: seeded,
      min: MIN,
      max: MAX,
    })) ?? seeded
  )
}

/** Off is the switch alone; on is the switch and the delay. */
export const scaleToZeroBody = (
  minutes: number | null,
): { uses_hibernation: boolean; hibernation_timeout?: number } =>
  minutes === null
    ? { uses_hibernation: false }
    : { uses_hibernation: true, hibernation_timeout: minutes }
