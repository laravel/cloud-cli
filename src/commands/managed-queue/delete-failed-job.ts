import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { failedJobFromResource } from '../../models/managed-queue-failed-job.js'
import type { ManagedQueueFailedJob } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import type { CloudClient } from '../../api/client.js'
import { dateTime } from '../../core/format.js'

export default class ManagedQueueFailedJobDelete extends CloudCommand {
  static override description = 'Delete a failed job from a managed queue'

  static override aliases = ['queue:delete-failed-job']

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
    job: Args.string({ description: 'The failed job ID' }),
  }

  static override examples = cli(
    'managed-queue:delete-failed-job',
    'managed-queue:delete-failed-job inst-… job-… --force',
  )

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ManagedQueueFailedJobDelete)
    const { ui, client, context } = await this.begin('Delete Failed Job', flags)

    const instance = await resolveInstance(context, args.instance, { type: 'managed_queue' })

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
        for (const jobId of jobIds) {
          await client.DELETE('/instances/{instance}/failed-jobs/{jobId}', {
            params: { path: { instance: instance.id, jobId } },
          })
        }
      },
    )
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
      this.failAndExit('No failed jobs found.')
    }

    if (!this.isInteractive) {
      this.failAndExit('No failed jobs found. Provide a job ID.')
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
