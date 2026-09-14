import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import {
  failedJobFromResource,
  ManagedQueueFailedJobModel,
} from '../../models/managed-queue-failed-job.js'
import type { ManagedQueueFailedJob } from '../../models/types.js'
import { truncate } from '../../ui/truncate.js'

export default class ManagedQueueFailedJobList extends CloudCommand {
  static override description = 'List failed jobs for a managed queue'

  static override aliases = ['queue:failed-jobs']

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
  }

  static override examples = [
    '<%= config.bin %> managed-queue:failed-jobs',
    '<%= config.bin %> managed-queue:failed-jobs --json',
  ]

  static override jsonModel = ManagedQueueFailedJobModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ManagedQueueFailedJobList)

    this.parsedFlags = flags

    const ui = await this.ui()

    const client = await this.client(ui)

    ui.intro('Failed Jobs')

    const context = { client, ui, interactive: this.isInteractive }
    const instance = await resolveInstance(context, args.instance, { type: 'managed_queue' })

    const jobs = await ui.spin(
      'Fetching failed jobs...',
      async (): Promise<ManagedQueueFailedJob[]> => {
        const { data } = await client.GET('/instances/{instance}/failed-jobs', {
          params: { path: { instance: instance.id } },
        })

        return (data?.data ?? []).map(failedJobFromResource)
      },
    )

    this.emitJsonAndExit(jobs)

    if (jobs.length === 0) {
      ui.warning('No failed jobs found.')
      ui.outro()

      return
    }

    await ui.dataTable({
      headers: ['ID', 'Name', 'Queue', 'Exception', 'Failed At'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Failed job' }),
      rows: jobs.map((job) => [
        job.id,
        job.name,
        job.queue,
        truncate(job.exception ?? '-', 30),
        job.failedAt ?? '-',
      ]),
    })

    ui.outro()
  }
}
