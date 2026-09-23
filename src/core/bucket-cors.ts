import { Flags } from '@oclif/core'
import { oneOf, type RequestBody } from '../api/requests.js'
import { corsHttpMethodValues } from '../api/schema.js'
import type { Bucket } from '../models/types.js'
import type { Ui } from '../ui/headless.js'
import { CloudError } from './errors.js'

/**
 * A bucket's CORS rule, one setting at a time.
 *
 * Cloud merges: `UpdateFilesystemRequest::corsSettings` starts from what the bucket has and
 * replaces only the keys that were sent, and a create starts from `CorsSettings::default()` — every
 * method, `*` for headers. So both commands send what was asked for and nothing else.
 *
 * Lists are comma-separated on the way in, which is how every list flag here already reads. An
 * empty value clears a list, and clears the max age; methods cannot be cleared, and the API says
 * so with a sentence.
 */

export type Cors = NonNullable<RequestBody<'/buckets/{filesystem}', 'patch'>['cors_settings']>

export type CorsSetting = {
  key: keyof Cors
  flag: string
  label: string
  was: (bucket: Bucket) => string | null
  ask: (ui: Ui, bucket: Bucket | null, current: string | undefined) => Promise<string>
  write: (cors: Cors, value: string) => void
}

export const CORS_FLAGS = {
  'allowed-origins': Flags.string({
    description: 'CORS allowed origins, comma-separated (empty to clear)',
  }),
  'allowed-methods': Flags.string({
    description: `CORS allowed methods, comma-separated (${corsHttpMethodValues.join(', ')})`,
  }),
  'allowed-headers': Flags.string({
    description: 'CORS allowed headers, comma-separated (empty to clear)',
  }),
  'expose-headers': Flags.string({
    description: 'CORS headers exposed to the browser, comma-separated (empty to clear)',
  }),
  'max-age': Flags.string({
    description: 'Seconds a browser may cache the CORS preflight (empty to clear)',
  }),
}

const list = (raw: string): string[] =>
  raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '')

/** What the bucket has now, as the comma-separated text a flag or a prompt would carry. */
function current(bucket: Bucket, key: keyof Cors): string | null {
  const value = bucket.corsSettings[key]

  if (Array.isArray(value)) {
    return value.map(String).join(', ')
  }

  return typeof value === 'number' ? String(value) : null
}

const listSetting = (
  key: 'allowed_origins' | 'allowed_headers' | 'expose_headers',
  flag: string,
  label: string,
  hint: string,
): CorsSetting => ({
  key,
  flag,
  label,
  was: (bucket) => current(bucket, key),
  ask: (ui, bucket, value) =>
    ui.text({
      label,
      defaultValue: value ?? (bucket === null ? '' : (current(bucket, key) ?? '')),
      hint,
    }),
  write: (cors, value) => {
    cors[key] = list(value)
  },
})

export const CORS_SETTINGS: readonly CorsSetting[] = [
  listSetting(
    'allowed_origins',
    'allowed-origins',
    'Allowed origins',
    'Comma-separated, such as https://example.com. Empty for none',
  ),
  {
    key: 'allowed_methods',
    flag: 'allowed-methods',
    label: 'Allowed methods',
    was: (bucket) => current(bucket, 'allowed_methods'),
    ask: async (ui, bucket, value) =>
      (
        await ui.multiselect({
          label: 'Allowed methods',
          options: corsHttpMethodValues.map((method) => ({ value: method, label: method })),
          defaultValues: list(
            value ?? (bucket === null ? '' : (current(bucket, 'allowed_methods') ?? '')),
          ),
          required: true,
        })
      ).join(','),
    write: (cors, value) => {
      cors.allowed_methods = list(value).map((raw) => {
        const method = oneOf(corsHttpMethodValues, raw.toUpperCase())

        if (method === undefined) {
          throw new CloudError(
            `Unknown method [${raw}]. Use any of: ${corsHttpMethodValues.join(', ')}.`,
          )
        }

        return method
      })
    },
  },
  listSetting(
    'allowed_headers',
    'allowed-headers',
    'Allowed headers',
    'Comma-separated; * for any. Empty for none',
  ),
  listSetting(
    'expose_headers',
    'expose-headers',
    'Exposed headers',
    'Comma-separated. Empty for none',
  ),
  {
    key: 'max_age_seconds',
    flag: 'max-age',
    label: 'Max age',
    was: (bucket) => current(bucket, 'max_age_seconds'),
    ask: async (ui, bucket, value) => {
      const seeded = Number(value ?? (bucket === null ? '' : current(bucket, 'max_age_seconds')))
      const answer = await ui.number({
        label: 'Max age (seconds)',
        hint: 'How long a browser may cache the preflight. Empty for no limit',
        ...(Number.isInteger(seeded) && seeded > 0 ? { defaultValue: seeded } : {}),
        min: 1,
      })

      return answer === null ? '' : String(answer)
    },
    write: (cors, value) => {
      if (value.trim() === '') {
        cors.max_age_seconds = null

        return
      }

      const seconds = Number(value)

      if (!Number.isInteger(seconds)) {
        throw new CloudError(`--max-age takes a whole number of seconds, not "${value}".`)
      }

      cors.max_age_seconds = seconds
    },
  },
]
