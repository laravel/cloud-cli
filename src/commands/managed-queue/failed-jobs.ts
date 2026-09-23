import { Args } from '@oclif/core'
import { pageQuery, toPage, type Page } from '../../api/pages.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags } from '../../core/list-flags.js'
import { feedFor } from '../../core/listing.js'
import { cli } from '../../core/examples.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import {
  failedJobFromResource,
  ManagedQueueFailedJobModel,
} from '../../models/managed-queue-failed-job.js'
import type { ManagedQueueFailedJob } from '../../models/types.js'
import { truncate } from '../../ui/truncate.js'
import { dateTime, timestamp } from '../../core/format.js'

export default class ManagedQueueFailedJobList extends CloudCommand {
  static override description = 'List failed jobs for a managed queue'

  static override aliases = ['queue:failed-jobs']

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
  }

  static override examples = cli('managed-queue:failed-jobs', 'managed-queue:failed-jobs --json')

  static override flags = { ...listFlags }

  static override jsonModel = ManagedQueueFailedJobModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ManagedQueueFailedJobList)
    const { ui, client, context } = await this.begin('Failed Jobs', flags)
    const instance = await resolveInstance(context, args.instance, { type: 'managed_queue' })

    const jobs = this.listing(async (page): Promise<Page<ManagedQueueFailedJob>> => {
      const { data } = await client.GET('/instances/{instance}/failed-jobs', {
        params: { path: { instance: instance.id }, query: pageQuery(page) },
      })

      return toPage(data, failedJobFromResource)
    })

    await this.emitListingAndExit(jobs)
    await ui.spin('Fetching failed jobs...', () => jobs.more())

    if (jobs.items.length === 0) {
      ui.warning('No failed jobs found.')

      return
    }

    this.sayIfLimited(ui, jobs)

    const seen = new Map<string, ManagedQueueFailedJob>()

    const toRows = (items: readonly ManagedQueueFailedJob[]): string[][] =>
      items.map((job) => {
        seen.set(job.id, job)

        return [
          job.id,
          job.name,
          job.queue,
          truncate(job.exception ?? '-', 30),
          dateTime(job.failedAt) ?? '—',
        ]
      })

    const chosen = await ui.dataTable({
      headers: ['ID', 'Name', 'Queue', 'Exception', 'Failed At'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Failed job' }),
      actions: [
        { key: 'r', label: 'Retry' },
        { key: 'd', label: 'Delete' },
        { key: '↵', label: 'Details' },
      ],
      rows: toRows(jobs.items),
      feed: feedFor(jobs, toRows),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    const job = chosen === null ? undefined : seen.get(chosen.row[0] ?? '')

    if (chosen === null || job === undefined) {
      return
    }

    // The table has to come down before anything else draws, which `dataTable` has already done.
    if (chosen.action === 'r') {
      await this.runSubcommand('managed-queue:retry-failed-job', [instance.id, job.id])

      return
    }

    if (chosen.action === 'd') {
      await this.runSubcommand('managed-queue:delete-failed-job', [instance.id, job.id])

      return
    }

    ui.dataList([
      ['ID', job.id],
      ['Name', job.name],
      ['Queue', job.queue],
      ['Attempts', job.attempts === null ? '-' : String(job.attempts)],
      ['Exception', job.exception ?? '-'],
      ['Failed At', timestamp(job.failedAt)],
      ['Started At', timestamp(job.startedAt)],
      ['Retried At', timestamp(job.retriedAt)],
      ['Retry Reserved Until', job.retryReservedUntil ?? '-'],
    ])
  }
}
