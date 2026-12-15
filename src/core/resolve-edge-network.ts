import { type Page, allOf } from '@laravel/baton/core'
import { pageQuery, toPage } from '../api/pages.js'
import { EdgeNetworkModel } from '../models/edge-network.js'
import type { EdgeNetwork } from '../models/types.js'
import { CloudError } from './errors.js'
import type { ResolverContext } from './resolvers.js'
import { cloud } from './laravel-cli.js'

export type EdgeNetworkFilters = {
  name?: string | undefined
  domain?: string | undefined
  status?: string | undefined
}

export const fetchEdgeNetworks = async (
  context: ResolverContext,
  filters: EdgeNetworkFilters = {},
  page = 1,
): Promise<Page<EdgeNetwork>> => {
  const { data } = await context.client.GET('/edge-networks', {
    params: {
      query: {
        ...(filters.name === undefined ? {} : { 'filter[name]': filters.name }),
        ...(filters.domain === undefined ? {} : { 'filter[domain]': filters.domain }),
        ...(filters.status === undefined ? {} : { 'filter[status]': filters.status }),
        ...pageQuery(page),
      },
    },
  })

  return toPage(data, (resource) => EdgeNetworkModel.fromResource(resource))
}

/**
 * By id or by name. There is no id prefix to tell the two apart, and an organization has only a
 * handful, so the whole list is read and matched on both.
 */
export async function findEdgeNetwork(
  context: ResolverContext,
  identifier: string,
): Promise<EdgeNetwork> {
  const networks = await allOf((page) => fetchEdgeNetworks(context, {}, page), 'edge networks')
  const byId = networks.find((network) => network.id === identifier)

  if (byId !== undefined) {
    return byId
  }

  const named = networks.filter((network) => network.name === identifier)

  if (named.length > 1) {
    throw new CloudError(`More than one edge network is named \`${identifier}\`. Pass its ID.`)
  }

  if (named[0] === undefined) {
    throw new CloudError(
      `No edge network \`${identifier}\`. Run \`${cloud()} edge-network:list\` to see the ones available.`,
    )
  }

  return named[0]
}
