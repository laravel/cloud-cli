import type { DetailEntry } from '@laravel/baton/components'
import type { WebhookEndpoint } from '../models/types.js'
import type { Ui } from '../ui/headless.js'

/**
 * A signing secret is sent twice in an endpoint's life — by the create and by a rotation — and
 * never again, so both commands hand it over the same way.
 */

/** Before the emit: a JSON run masks the secret unless asked, and must say it is gone for good. */
export const MASKED_SECRET_WARNING =
  'The signing secret is masked and cannot be fetched again. Pass --show-sensitive to include it.'

/**
 * `--show-sensitive` governs what a script receives. A person is reading this, and a masked
 * secret would be lost: the API will not send it again.
 */
export function showSecret(ui: Ui, endpoint: WebhookEndpoint, rows: DetailEntry[] = []): void {
  ui.details([
    { label: 'URL', value: endpoint.url },
    { label: 'ID', value: endpoint.id },
    ...rows,
    { label: 'Signing Secret', value: endpoint.secret ?? '—' },
  ])

  ui.warning('Save this signing secret now. It will not be shown again.')
  ui.info(
    'Cloud signs every delivery with it. `X-Cloud-Signature` is `sha256=` followed by the hex HMAC-SHA256 of `{timestamp}.{body}`, with the timestamp from `X-Cloud-Timestamp`.',
  )
}
