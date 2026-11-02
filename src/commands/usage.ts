import { Flags } from '@oclif/core'
import ansis from 'ansis'
import type { CloudClient } from '../api/client.js'
import { CloudCommand } from '../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import {
  bytes,
  centsToDollars,
  gigabytes,
  limit,
  plural,
  timestamp,
  wrapWords,
} from '../core/format.js'
import { resolveEnvironment } from '../core/resolve-environment.js'
import type {
  Usage,
  UsageBucket,
  UsageCache,
  UsageDatabase,
  UsageDatabaseMetric,
  UsageWebsocket,
} from '../core/usage.js'
import { fetchUsage, periodDateRange } from '../core/usage.js'
import type { Ui } from '../ui/headless.js'
import type { DetailEntry } from '../ui/output.js'
import { fetchApplications } from '../core/resolvers.js'
import { allOf } from '@laravel/baton/core'
import { CloudError } from '../core/errors.js'

/** `--period` takes a word or an offset; the API only takes the offset. */
const PERIODS: Record<string, number> = { current: 0, previous: 1, '1': 1, '2': 2, '3': 3 }

/** A cost of nothing stays quiet; anything spent is worth picking out of the column. */
const total = (cents: number | null): string => {
  const formatted = centsToDollars(cents ?? 0)

  return cents === null || cents === 0 ? formatted : ansis.cyan.bold(formatted)
}

/** A value with its description under it. The blank third line separates it from the next row. */
const withSubText = (value: string, subText: string, isLast: boolean): string =>
  [value, limit(subText, 20), ...(isLast ? [] : [''])].join('\n')

const totalWithSubText = (cents: number | null, subText: string): string =>
  `${total(cents)}\n${subText}`

const databaseMetric = (metric: UsageDatabaseMetric | null): string =>
  metric === null
    ? ansis.dim('-')
    : totalWithSubText(metric.cents, `${Math.round(metric.units * 10) / 10} ${metric.unitLabel}`)

export default class UsageCommand extends CloudCommand {
  static override description = 'View billing and usage for the current organization'

  static override examples = cli('usage', 'usage --period=previous --detailed')

  static override flags = {
    period: Flags.string({
      description: 'Billing period (current, previous, 1, 2, or 3)',
      default: 'current',
    }),
    environment: Flags.string({ description: 'Filter usage by environment ID or name' }),
    detailed: Flags.boolean({
      description: 'Show full breakdown with per-resource and per-application tables',
    }),
  }

  async run(): Promise<void> {
    const { flags } = await this.parse(UsageCommand)
    const { ui, client, context } = await this.begin('Usage', flags)

    const period = this.resolvePeriod(flags.period)
    const environmentId =
      flags.environment === undefined
        ? null
        : (await resolveEnvironment(context, flags.environment)).id

    const usage = await ui.spin('Fetching usage...', () =>
      fetchUsage(context, period, environmentId),
    )

    this.respond(usage)

    ui.details(summaryOf(usage, period))

    if (environmentId !== null || flags.detailed === true) {
      renderEnvironments(ui, usage)
    }

    if (flags.detailed === true) {
      await renderApplications(ui, client, usage)
      renderDatabases(ui, usage.databases)
      renderCaches(ui, usage.caches)
      renderBuckets(ui, usage.buckets)
      renderWebsockets(ui, usage.websockets)
      renderAddons(ui, usage)
    }
  }

  private resolvePeriod(given: string): number {
    const period = PERIODS[given]

    if (period === undefined) {
      throw new CloudError(
        `Invalid --period value '${given}'. Must be one of: ${Object.keys(PERIODS).join(', ')}.`,
      )
    }

    return period
  }
}

function summaryOf(usage: Usage, period: number): DetailEntry[] {
  const periodLabel =
    periodDateRange(usage) ??
    (period === 0 ? 'Current' : period === 1 ? 'Previous' : `${period} periods ago`)

  const bandwidth =
    usage.bandwidth === null
      ? '-'
      : [
          `${usage.bandwidth.usagePercentage.toFixed(1)}% of ${bytes(usage.bandwidth.allowanceBytes)}`,
          usage.bandwidth.costCents > 0 ? ` (${centsToDollars(usage.bandwidth.costCents)})` : '',
        ].join('')

  const applications = `${centsToDollars(usage.applicationsTotalCostCents)} (${plural('app', usage.applicationCount, true)})`

  const entries: (DetailEntry | null)[] = [
    { label: 'Period', value: periodLabel },
    { label: 'Total Spend', value: centsToDollars(usage.currentSpendCents) },
    usage.credits === null
      ? null
      : {
          label: 'Credits Applied',
          value: `${centsToDollars(usage.credits.usedCents)} of ${centsToDollars(usage.credits.totalCents)}`,
        },
    { label: 'Applications', value: applications },
    { label: 'Resources', value: centsToDollars(usage.resourcesTotalCostCents) },
    { label: 'Add-ons', value: centsToDollars(usage.addonsTotalCostCents) },
    { label: 'Currency', value: usage.currency },
    { label: 'Bandwidth', value: bandwidth },
    { label: 'Last Updated', value: timestamp(usage.lastUpdatedAt) },
  ]

  return entries.filter((entry): entry is DetailEntry => entry !== null)
}

const heading = (ui: Ui, title: string, cents: number): void =>
  ui.info(`${title} ${ansis.dim(centsToDollars(cents))}`)

function renderEnvironments(ui: Ui, usage: Usage): void {
  const items = usage.environmentUsageItems

  if (items.length === 0) {
    return
  }

  heading(ui, 'Environment Usage', usage.environmentUsageTotalCostCents)

  ui.table({
    subtext: true,
    headers: ['Identifier', 'Type', 'Profile', 'CPU Hours', 'Cost'],
    rows: items.map((item, index) => [
      item.identifier,
      item.type,
      withSubText(item.computeProfile, item.computeDescription, index === items.length - 1),
      item.cpuHours.toFixed(2),
      total(item.totalCents),
    ]),
  })
}

async function renderApplications(ui: Ui, client: CloudClient, usage: Usage): Promise<void> {
  if (usage.applications.length === 0) {
    return
  }

  heading(ui, 'Applications', usage.applicationsTotalCostCents)

  const names = await ui.spin('Fetching applications...', () => applicationNames(client))

  // Cheapest first, then alphabetically.
  const sorted = [...usage.applications].sort(
    (a, b) =>
      a.totalCostCents - b.totalCostCents ||
      (names.get(a.identifier) ?? '').localeCompare(names.get(b.identifier) ?? ''),
  )

  ui.table({
    subtext: true,
    headers: ['Name', 'Cost'],
    rows: sorted.map((application, index) => [
      withSubText(
        names.get(application.identifier) ?? application.identifier,
        application.identifier,
        index === sorted.length - 1,
      ),
      total(application.totalCostCents),
    ]),
  })
}

async function applicationNames(client: CloudClient): Promise<Map<string, string>> {
  const applications = await allOf(
    (page) => fetchApplications(client, page, {}, []),
    'applications',
  )

  return new Map(
    applications.map((application) => [application.id, application.name || application.id]),
  )
}

function renderAddons(ui: Ui, usage: Usage): void {
  if (usage.addonItems.length === 0) {
    return
  }

  heading(ui, 'Add-ons', usage.addonsTotalCostCents)

  ui.table({
    headers: ['Name', 'Cost'],
    rows: usage.addonItems.map((item) => [item.name, total(item.totalCents)]),
  })
}

const sum = (items: readonly { totalCents: number | null }[]): number =>
  items.reduce((running, item) => running + (item.totalCents ?? 0), 0)

function renderDatabases(ui: Ui, databases: readonly UsageDatabase[]): void {
  if (databases.length === 0) {
    return
  }

  heading(ui, 'Databases', sum(databases))

  ui.table({
    subtext: true,
    headers: ['Name', 'Type', 'Storage', 'Compute', 'Data Transfer', 'Backups', 'Total'],
    rows: databases.map((item, index) => [
      withSubText(item.name, item.identifier, index === databases.length - 1),
      wrapWords(item.type, 20),
      databaseMetric(item.storage),
      databaseMetric(item.compute),
      databaseMetric(item.dataTransfer),
      databaseMetric(item.backup),
      total(item.totalCents),
    ]),
  })
}

function renderCaches(ui: Ui, caches: readonly UsageCache[]): void {
  if (caches.length === 0) {
    return
  }

  heading(ui, 'Caches', sum(caches))

  ui.table({
    subtext: true,
    headers: ['Name', 'Type', 'Storage', 'Compute', 'Total'],
    rows: caches.map((item, index) => [
      withSubText(item.name, item.identifier, index === caches.length - 1),
      wrapWords(item.type, 20),
      ansis.dim(item.storage),
      totalWithSubText(item.computeCents, plural('hour', item.computeHours, true)),
      total(item.totalCents),
    ]),
  })
}

function renderBuckets(ui: Ui, buckets: readonly UsageBucket[]): void {
  if (buckets.length === 0) {
    return
  }

  heading(ui, 'Buckets', sum(buckets))

  ui.table({
    subtext: true,
    headers: ['Name', 'Class A Requests', 'Class B Requests', 'Storage', 'Total'],
    rows: buckets.map((item, index) => [
      withSubText(item.name, item.identifier, index === buckets.length - 1),
      totalWithSubText(item.classARequestsCents, plural('request', item.classARequestsCount, true)),
      totalWithSubText(item.classBRequestsCents, plural('request', item.classBRequestsCount, true)),
      totalWithSubText(item.storageCents, gigabytes(item.storageGb)),
      total(item.totalCents),
    ]),
  })
}

function renderWebsockets(ui: Ui, websockets: readonly UsageWebsocket[]): void {
  if (websockets.length === 0) {
    return
  }

  heading(ui, 'WebSockets', sum(websockets))

  ui.table({
    subtext: true,
    headers: ['Name', 'Max Concurrent Connections', 'Usage Time', 'Total'],
    rows: websockets.map((item, index) => [
      withSubText(item.name, item.identifier, index === websockets.length - 1),
      ansis.dim(String(item.maxConnections)),
      totalWithSubText(item.usageTimeCents, plural('hour', item.usageTimeHours, true)),
      total(item.totalCents),
    ]),
  })
}
