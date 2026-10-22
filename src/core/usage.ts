import type { ResolverContext } from './resolvers.js'

/**
 * Billing for a period. Not a JSON:API resource — one nested document off `/usage` — so it has no
 * model, just this and the shape `--json` promises.
 */

export type UsageBandwidth = { costCents: number; usagePercentage: number; allowanceBytes: number }
export type UsageCredits = { usedCents: number; totalCents: number }
export type UsageAlert = { thresholdCents: number; remainingPercentage: number }
export type UsagePeriod = { from: string | null; to: string | null }

/** One line of a database's bill: what it cost, and how much of what. */
export type UsageDatabaseMetric = { cents: number; units: number; unitLabel: string }

export type UsageDatabase = {
  name: string
  identifier: string
  type: string
  storage: UsageDatabaseMetric
  compute: UsageDatabaseMetric
  /** Null for a type that bills none. */
  dataTransfer: UsageDatabaseMetric | null
  backup: UsageDatabaseMetric | null
  totalCents: number
}

export type UsageCache = {
  name: string
  identifier: string
  type: string
  storage: string
  computeHours: number
  computeCents: number | null
  totalCents: number
}

export type UsageBucket = {
  name: string
  identifier: string
  classARequestsCount: number
  classARequestsCents: number | null
  classBRequestsCount: number
  classBRequestsCents: number | null
  storageGb: number
  storageCents: number | null
  totalCents: number
}

export type UsageWebsocket = {
  name: string
  identifier: string
  maxConnections: number
  usageTimeHours: number
  usageTimeCents: number | null
  totalCents: number | null
}

export type UsageApplication = { identifier: string; totalCostCents: number }
export type UsageAddon = { name: string; totalCents: number }

export type UsageEnvironmentItem = {
  identifier: string
  type: string
  computeProfile: string
  computeDescription: string
  cpuHours: number
  totalCents: number
}

export type Usage = {
  currency: string
  period: number
  currentSpendCents: number
  bandwidth: UsageBandwidth | null
  credits: UsageCredits | null
  alert: UsageAlert | null
  resourcesTotalCostCents: number
  addonsTotalCostCents: number
  applicationCount: number
  applicationsTotalCostCents: number
  environmentUsageTotalCostCents: number
  lastUpdatedAt: string | null
  availablePeriods: UsagePeriod[]
  databases: UsageDatabase[]
  caches: UsageCache[]
  buckets: UsageBucket[]
  websockets: UsageWebsocket[]
  applications: UsageApplication[]
  addonItems: UsageAddon[]
  environmentUsageItems: UsageEnvironmentItem[]
}

/** The spec types every line item as a bare object, so each field is read defensively. */
type Item = Record<string, unknown>

const text = (item: Item, key: string): string => (typeof item[key] === 'string' ? item[key] : '')

const count = (item: Item, key: string): number => (typeof item[key] === 'number' ? item[key] : 0)

const cents = (item: Item, key: string): number | null =>
  typeof item[key] === 'number' ? item[key] : null

export async function fetchUsage(
  context: ResolverContext,
  period: number,
  environmentId: string | null,
): Promise<Usage> {
  const { data } = await context.client.GET('/usage', {
    params: {
      query: { period, ...(environmentId === null ? {} : { environment: environmentId }) },
    },
  })

  const body = (data?.data ?? {}) as Item
  const meta = (data?.meta ?? {}) as Item
  const summary = (body.summary ?? {}) as Item
  const resources = (body.resources ?? {}) as Item
  const addons = (body.addons ?? {}) as Item
  const applications = (body.application_totals ?? {}) as Item
  const environment = (body.environment_usage ?? {}) as Item

  return {
    currency: typeof meta.currency === 'string' ? meta.currency : 'USD',
    period: count(meta, 'period'),
    currentSpendCents: count(summary, 'current_spend_cents'),
    bandwidth: bandwidthFrom(summary.bandwidth),
    credits: creditsFrom(summary.credits),
    alert: alertFrom(summary.alert),
    resourcesTotalCostCents: count(resources, 'total_cost_cents'),
    addonsTotalCostCents: count(addons, 'total_cost_cents'),
    applicationCount: count(applications, 'application_count'),
    applicationsTotalCostCents: count(applications, 'total_cost_cents'),
    environmentUsageTotalCostCents: count(environment, 'total_cost_cents'),
    lastUpdatedAt: typeof meta.last_updated_at === 'string' ? meta.last_updated_at : null,
    availablePeriods: list(meta.available_periods).map((item) => ({
      from: typeof item.from === 'string' ? item.from : null,
      to: typeof item.to === 'string' ? item.to : null,
    })),
    databases: list(resources.databases).map((item) => ({
      name: text(item, 'name'),
      identifier: text(item, 'identifier'),
      type: text(item, 'type'),
      storage: metricFrom(item.storage) ?? NOTHING,
      compute: metricFrom(item.compute) ?? NOTHING,
      dataTransfer: metricFrom(item.data_transfer),
      backup: metricFrom(item.backup),
      totalCents: count(item, 'total_cents'),
    })),
    caches: list(resources.caches).map((item) => ({
      name: text(item, 'name'),
      identifier: text(item, 'identifier'),
      type: text(item, 'type'),
      storage: text(item, 'storage'),
      computeHours: count(item, 'compute_hours'),
      computeCents: cents(item, 'compute_cents'),
      totalCents: count(item, 'total_cents'),
    })),
    buckets: list(resources.buckets).map((item) => ({
      name: text(item, 'name'),
      identifier: text(item, 'identifier'),
      classARequestsCount: count(item, 'class_a_requests_count'),
      classARequestsCents: cents(item, 'class_a_requests_cents'),
      classBRequestsCount: count(item, 'class_b_requests_count'),
      classBRequestsCents: cents(item, 'class_b_requests_cents'),
      storageGb: count(item, 'storage_gb'),
      storageCents: cents(item, 'storage_cents'),
      totalCents: count(item, 'total_cents'),
    })),
    websockets: list(resources.websockets).map((item) => ({
      name: text(item, 'name'),
      identifier: text(item, 'identifier'),
      maxConnections: count(item, 'max_connections'),
      usageTimeHours: count(item, 'usage_time_hours'),
      usageTimeCents: cents(item, 'usage_time_cents'),
      totalCents: cents(item, 'total_cents'),
    })),
    applications: list(applications.applications).map((item) => ({
      identifier: text(item, 'identifier'),
      totalCostCents: count(item, 'total_cost_cents'),
    })),
    addonItems: list(addons.items).map((item) => ({
      name: text(item, 'name'),
      totalCents: count(item, 'total_cents'),
    })),
    environmentUsageItems: list(environment.items).map((item) => ({
      identifier: text(item, 'identifier'),
      type: text(item, 'type'),
      computeProfile: text(item, 'compute_profile'),
      computeDescription: text(item, 'compute_description'),
      cpuHours: count(item, 'cpu_hours'),
      totalCents: count(item, 'total_cents'),
    })),
  }
}

const list = (value: unknown): Item[] => (Array.isArray(value) ? (value as Item[]) : [])

const NOTHING: UsageDatabaseMetric = { cents: 0, units: 0, unitLabel: '' }

const metricFrom = (value: unknown): UsageDatabaseMetric | null =>
  isItem(value)
    ? {
        cents: count(value, 'cents'),
        units: count(value, 'units'),
        unitLabel: text(value, 'unit_label'),
      }
    : null

const bandwidthFrom = (value: unknown): UsageBandwidth | null =>
  isItem(value)
    ? {
        costCents: count(value, 'cost_cents'),
        usagePercentage: count(value, 'usage_percentage'),
        allowanceBytes: count(value, 'allowance_bytes'),
      }
    : null

const creditsFrom = (value: unknown): UsageCredits | null =>
  isItem(value)
    ? { usedCents: count(value, 'used_cents'), totalCents: count(value, 'total_cents') }
    : null

const alertFrom = (value: unknown): UsageAlert | null =>
  isItem(value)
    ? {
        thresholdCents: count(value, 'threshold_cents'),
        remainingPercentage: count(value, 'remaining_percentage'),
      }
    : null

const isItem = (value: unknown): value is Item =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** `Feb 1, 2026 – Mar 1, 2026`, when the period the response used carries dates. */
export function periodDateRange(usage: Usage): string | null {
  const period = usage.availablePeriods[usage.period]

  if (period === undefined || (period.from === null && period.to === null)) {
    return null
  }

  return [period.from, period.to]
    .filter((value): value is string => value !== null)
    .map((value) =>
      new Date(value).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
    )
    .join(' – ')
}
