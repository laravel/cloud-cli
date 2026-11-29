import { fromWire } from '../models/model-gateway-credits.js'
import { dollars } from '../models/model-gateway-credits.js'
import type { ModelGatewayCredits } from '../models/types.js'
import { CloudError } from './errors.js'
import type { ResolverContext } from './resolvers.js'

export async function fetchCredits(context: ResolverContext): Promise<ModelGatewayCredits> {
  const { data } = await context.client.GET('/model-gateway/credits')

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the Model gateway credits.')
  }

  return fromWire(data.data)
}

export const autoTopUpLabel = (credits: ModelGatewayCredits): string =>
  credits.autoTopUp === null
    ? 'Off'
    : `${dollars(credits.autoTopUp.amountCents)} when the balance falls to ${dollars(credits.autoTopUp.thresholdCents)}`

/** The most one top-up can buy. The API refuses more; it does not say so anywhere it can be read. */
export const MAXIMUM_TOP_UP_CENTS = 1_000_000

/**
 * Dollars as someone types them — `25`, `25.50`, `$25` — into the cents the API counts. Null for
 * anything that is not an amount of money.
 */
export function toCents(entered: string): number | null {
  const match = /^\$?(\d+)(?:\.(\d{1,2}))?$/.exec(entered.trim().replaceAll(',', ''))

  if (match === null) {
    return null
  }

  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}

/** Why an amount can't be used, or undefined when it can. */
export function amountProblem(entered: string, minimumCents: number): string | undefined {
  const cents = toCents(entered)

  if (cents === null) {
    return 'Enter an amount in dollars, such as 25 or 25.50.'
  }

  if (cents < minimumCents) {
    return `The minimum is ${dollars(minimumCents)}.`
  }

  if (cents > MAXIMUM_TOP_UP_CENTS) {
    return `The maximum is ${dollars(MAXIMUM_TOP_UP_CENTS)}.`
  }

  return undefined
}
