import { Args } from '@oclif/core'
import { type Page, feedFor } from '@laravel/baton/core'
import { pageQuery, toPage } from '../../api/pages.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { resolveInstance } from '../../core/resolve-instance.js'
import {
  failedJobFromResource,
  ManagedQueueFailedJobModel,
} from '../../models/managed-queue-failed-job.js'
import type { ManagedQueueFailedJob } from '../../models/types.js'
import { truncate } from '@laravel/baton/utils'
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

    await this.respondWithList(jobs)
    await ui.spin('Fetching failed jobs...', () => jobs.more())

    if (jobs.items.length === 0) {
      ui.warning('No failed jobs found.')

      return
    }

    this.explainLimit(ui, jobs)

    const chosen = await ui.dataTable({
      items: jobs.items,
      columns: {
        headers: ['ID', 'Name', 'Queue', 'Exception', 'Failed At'],
        row: (job) => [
          job.id,
          job.name,
          job.queue,
          truncate(job.exception ?? '-', 30),
          dateTime(job.failedAt) ?? '—',
        ],
      },
      describe: (job) => ({ value: job.name, info: job.id, title: 'Failed job' }),
      actions: [
        { key: 'r', label: 'Retry' },
        { key: 'd', label: 'Delete' },
        { key: '↵', label: 'Details' },
      ],
      feed: feedFor(jobs),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    if (chosen === null) {
      return
    }

    const job = chosen.item

    // The table has to come down before anything else draws, which `dataTable` has already done.
    if (chosen.action === 'r') {
      await this.runSubcommand('managed-queue:retry-failed-job', [instance.id, job.id])

      return
    }

    if (chosen.action === 'd') {
      await this.runSubcommand('managed-queue:delete-failed-job', [instance.id, job.id])

      return
    }

    ui.details([
      { label: 'ID', value: job.id },
      { label: 'Name', value: job.name },
      { label: 'Queue', value: job.queue },
      { label: 'Attempts', value: job.attempts === null ? '-' : String(job.attempts) },
      { label: 'Exception', value: job.exception ?? '-' },
      { label: 'Failed At', value: timestamp(job.failedAt) },
      { label: 'Started At', value: timestamp(job.startedAt) },
      { label: 'Retried At', value: timestamp(job.retriedAt) },
      { label: 'Retry Reserved Until', value: job.retryReservedUntil ?? '-' },
    ])
  }
}
