import { Args } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveInstance } from '../../core/resolve-instance.js'
import { failedJobFromResource } from '../../models/managed-queue-failed-job.js'
import type { ManagedQueueFailedJob } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { dateTime } from '../../core/format.js'
import { CloudError } from '../../core/errors.js'

export default class ManagedQueueFailedJobRetry extends CloudCommand {
  static override description = 'Retry a failed job on a managed queue'

  static override aliases = ['queue:retry-failed-job']

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
    job: Args.string({ description: 'The failed job ID' }),
  }

  static override examples = cli(
    'managed-queue:retry-failed-job',
    'managed-queue:retry-failed-job inst-… job-…',
  )

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ManagedQueueFailedJobRetry)
    const { ui, client, context } = await this.begin('Retry Failed Job', flags)
    const instance = await resolveInstance(context, args.instance, { type: 'managed_queue' })

    const jobIds =
      args.job === undefined ? await this.selectFailedJobs(ui, client, instance.id) : [args.job]

    // One job or several, and the wording follows.
    const label = jobIds.length === 1 ? 'job' : 'jobs'

    await ui.spin(`Retrying failed ${label}...`, async () => {
      for (const jobId of jobIds) {
        await client.POST('/instances/{instance}/failed-jobs/{jobId}/retry', {
          params: { path: { instance: instance.id, jobId } },
        })
      }
    })

    this.respond(`Failed ${label} queued for retry.`)

    ui.success(`Failed ${label} queued for retry.`)
  }

  protected async selectFailedJobs(
    ui: Ui,
    client: CloudClient,
    instanceId: string,
  ): Promise<string[]> {
    const jobs = await ui.spin(
      'Fetching failed jobs...',
      async (): Promise<ManagedQueueFailedJob[]> => {
        // The first page: a picker of more than a hundred jobs is not a way to find one, and a job
        // further back is one someone has the id of.
        const { data } = await client.GET('/instances/{instance}/failed-jobs', {
          params: { path: { instance: instanceId } },
        })

        return (data?.data ?? []).map(failedJobFromResource)
      },
    )

    if (jobs.length === 0) {
      throw new CloudError('No failed jobs found.')
    }

    if (!this.isInteractive) {
      throw new CloudError('No failed jobs found. Provide a job ID.')
    }

    return [
      ...(await ui.multiselect({
        label: 'Select failed jobs to retry',
        options: jobs.map((job) => ({
          value: job.id,
          label: `${job.name} (${job.queue}, failed at ${dateTime(job.failedAt) ?? '—'})`,
        })),
      })),
    ]
  }
}
