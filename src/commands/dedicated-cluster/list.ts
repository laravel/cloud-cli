import { CloudCommand } from '../../core/cloud-command.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../../api/pages.js'
import { clusterStatusValues, clusterTypeValues } from '../../api/schema.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { filterFlag, filterValue } from '../../core/list-filters.js'
import { announceOrganization } from '../../core/resolvers.js'
import { DedicatedClusterModel } from '../../models/dedicated-cluster.js'
import type { DedicatedCluster } from '../../models/types.js'

export default class DedicatedClusterList extends CloudCommand {
  static override description = 'List dedicated clusters'

  static override examples = cli(
    'dedicated-cluster:list',
    'dedicated-cluster:list --json',
    'dedicated-cluster:list --type=applications --region=us-east-2',
  )

  static override flags = {
    ...listFlags,
    region: filterFlag('region'),
    type: filterFlag('type', clusterTypeValues),
    status: filterFlag('status', clusterStatusValues),
  }

  static override jsonModel = DedicatedClusterModel

  async run(): Promise<void> {
    const { flags } = await this.parse(DedicatedClusterList)
    const { ui, client, context } = await this.begin('Dedicated Clusters', flags)
    const region = filterValue('region', flags.region)
    const type = filterValue('type', flags.type, clusterTypeValues)
    const status = filterValue('status', flags.status, clusterStatusValues)

    await announceOrganization(context)

    const fetchPage = async (page: number): Promise<Page<DedicatedCluster>> => {
      const { data } = await client.GET('/dedicated-clusters', {
        params: {
          query: {
            ...(region === undefined ? {} : { 'filter[region]': region }),
            ...(type === undefined ? {} : { 'filter[type]': type }),
            ...(status === undefined ? {} : { 'filter[status]': status }),
            ...pageQuery(page),
          },
        },
      })

      return toPage(data, (resource) => DedicatedClusterModel.fromResource(resource))
    }

    await this.browse(ui, fetchPage, {
      label: 'Dedicated cluster',
      fetching: 'Fetching dedicated clusters...',
      empty: 'No dedicated clusters found.',
      id: (cluster) => cluster.id,
      columns: {
        headers: ['ID', 'Name', 'Region', 'Type', 'Tenancy', 'Status'],
        row: (cluster) => [
          cluster.id,
          cluster.name,
          cluster.region,
          cluster.type,
          cluster.tenancyType,
          cluster.status,
        ],
      },
    })
  }
}
