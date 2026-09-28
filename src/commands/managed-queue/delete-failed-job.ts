import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/nib/oclif'
import { resolveInstance } from '../../core/resolve-instance.js'
import { moment } from '../../core/time-window.js'
import { failedJobFromResource } from '../../models/managed-queue-failed-job.js'
import type { ManagedQueueFailedJob } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import type { CloudClient } from '../../api/client.js'
import { dateTime } from '../../core/format.js'
import { CloudError } from '../../core/errors.js'

export default class ManagedQueueFailedJobDelete extends CloudCommand {
  static override description = 'Delete failed jobs from a managed queue'

  static override aliases = ['queue:delete-failed-job']

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
    job: Args.string({ description: 'The failed job ID' }),
  }

  static override examples = cli(
    'managed-queue:delete-failed-job',
    'managed-queue:delete-failed-job inst-… job-… --force',
    'managed-queue:delete-failed-job inst-… --failed-before=7d --force',
  )

  static override flags = {
    'failed-before': Flags.string({
      description:
        'Delete every job that failed before a moment: a timestamp, or how far back, such as 30m, 2h, 3d, 1w',
    }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ManagedQueueFailedJobDelete)
    const { ui, client, context } = await this.begin('Delete Failed Job', flags)

    if (args.job !== undefined && flags['failed-before'] !== undefined) {
      throw new CloudError('Pass a job ID or --failed-before, not both.')
    }

    // Read before anything is fetched, so a moment that cannot be read costs no request.
    const before =
      flags['failed-before'] === undefined
        ? null
        : moment(flags['failed-before'], 'failed-before', new Date())

    const instance = await resolveInstance(context, args.instance, { type: 'managed_queue' })

    if (before !== null) {
      const at = dateTime(before.toISOString()) ?? before.toISOString()

      await this.destroy(
        ui,
        {
          confirm: `Delete every job that failed before \`${at}\`?`,
          spinner: 'Deleting failed jobs...',
          json: 'Failed jobs deleted.',
          done: `Failed jobs before \`${at}\` deleted.`,
        },
        () => this.deleteMany(client, instance.id, { failedBefore: before.toISOString() }),
      )

      return
    }

    const jobIds =
      args.job === undefined ? await this.selectFailedJobs(ui, client, instance.id) : [args.job]

    // One job or several, and the wording follows.
    const label = jobIds.length === 1 ? 'job' : 'jobs'

    await this.destroy(
      ui,
      {
        confirm: `Delete failed ${label}?`,
        spinner: `Deleting failed ${label}...`,
        json: `Failed ${label} deleted.`,
        done: `Failed ${label} deleted.`,
      },
      async () => {
        // Several go in one request, where they used to be one request each.
        if (jobIds.length > 1) {
          await this.deleteMany(client, instance.id, { jobIds: jobIds.join(',') })

          return
        }

        await client.DELETE('/instances/{instance}/failed-jobs/{jobId}', {
          params: { path: { instance: instance.id, jobId: jobIds[0] ?? '' } },
        })
      },
    )
  }

  /** Queued on Cloud's side, which answers 202 before anything is deleted. */
  protected async deleteMany(
    client: CloudClient,
    instanceId: string,
    query: { jobIds: string } | { failedBefore: string },
  ): Promise<void> {
    await client.DELETE('/instances/{instance}/failed-jobs', {
      params: { path: { instance: instanceId }, query },
    })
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
        label: 'Select failed jobs to delete',
        options: jobs.map((job) => ({
          value: job.id,
          label: `${job.name} (${job.queue}, failed at ${dateTime(job.failedAt) ?? '—'})`,
        })),
      })),
    ]
  }
}
