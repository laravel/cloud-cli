import { Flags } from '@oclif/core'
import type { IpAddressesByRegion } from '../../api/undocumented.js'
import { CloudCommand } from '../../core/cloud-command.js'
import type { Ui } from '../../ui/headless.js'

type Addresses = { region: string; ipv4: string[]; ipv6: string[] }

export default class IpAddresses extends CloudCommand {
  static override description = 'Get Laravel Cloud IP addresses by region'

  static override examples = [
    '<%= config.bin %> ip:addresses',
    '<%= config.bin %> ip:addresses --region=us-east --copy',
  ]

  static override flags = {
    copy: Flags.boolean({ description: 'Copy to clipboard' }),
    region: Flags.string({ description: 'Filter by region' }),
  }

  async run(): Promise<void> {
    const { flags } = await this.parse(IpAddresses)

    this.parsedFlags = flags

    const ui = await this.ui()

    // The intro comes first here, alone among the commands — as it does in the PHP.
    ui.intro('Laravel Cloud IP Addresses')

    const client = await this.client(ui)

    const { data } = await ui.spin('Fetching IP addresses...', () => client.GET('/ip'))
    const all = regionsFrom(data ?? {})
    const wanted = flags.region?.toLowerCase()

    const addresses =
      wanted === undefined ? all : all.filter((entry) => entry.region.startsWith(wanted))

    if (addresses.length === 0 && wanted !== undefined) {
      this.emitJson([])

      ui.warning(`No IP addresses found for region: ${flags.region ?? ''}`)
      ui.outro()

      this.exit(1)
    }

    this.emitJsonAndExit(asObject(addresses))

    const chosen = await ui.dataTable({
      headers: ['Region', 'IPv4', 'IPv6'],
      rows: addresses.map((entry, index) => {
        // The table draws no row separators, so a stacked cell needs a blank line under it.
        const gap = index === addresses.length - 1 ? [] : ['']

        return [
          entry.region,
          [...entry.ipv4, ...gap].join('\n'),
          [...entry.ipv6, ...gap].join('\n'),
        ]
      }),
      describe: () => ({ value: 'Copy to clipboard', title: 'IP addresses' }),
    })

    ui.outro()

    const selected = chosen === null ? undefined : addresses[chosen]

    if (selected !== undefined) {
      await copyAddresses(ui, [selected])

      return
    }

    if (flags.copy === true) {
      await copyAddresses(ui, addresses)
    }
  }
}

const regionsFrom = (body: IpAddressesByRegion): Addresses[] =>
  Object.entries(body)
    .map(([region, ips]) => ({ region, ipv4: ips.ipv4, ipv6: ips.ipv6 }))
    .sort((a, b) => a.region.localeCompare(b.region))

/** Back to the API's own shape, which is what `--json` promises. */
const asObject = (addresses: readonly Addresses[]): IpAddressesByRegion =>
  Object.fromEntries(addresses.map(({ region, ipv4, ipv6 }) => [region, { ipv4, ipv6 }]))

/** Which region, then which family. A single region is not worth asking about. */
async function copyAddresses(ui: Ui, addresses: readonly Addresses[]): Promise<void> {
  // Lazily imported: it shells out through execa, which a JSON run should not pay to load.
  const { copyToClipboard } = await import('../../core/clipboard.js')
  const [sole] = addresses

  const region =
    addresses.length === 1 && sole !== undefined
      ? sole.region
      : await ui.select({
          label: 'Region to copy',
          options: addresses.map((entry) => ({ value: entry.region, label: entry.region })),
        })

  const family = await ui.select({
    label: 'Select IP type to copy',
    options: [
      { value: 'ipv4', label: 'ipv4' },
      { value: 'ipv6', label: 'ipv6' },
    ],
  })

  const entry = addresses.find((candidate) => candidate.region === region)
  const ips = family === 'ipv6' ? (entry?.ipv6 ?? []) : (entry?.ipv4 ?? [])

  await copyToClipboard(ips.join('\n').trim())

  ui.success('IP addresses copied to clipboard')
}
