import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveInstance } from '../../core/resolve-instance.js'
import { moment } from '../../core/time-window.js'
import { failedJobFromResource } from '../../models/managed-queue-failed-job.js'
import type { Instance, ManagedQueueFailedJob } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import type { CloudClient } from '../../api/client.js'
import { dateTime } from '../../core/format.js'
import { CloudError } from '../../core/errors.js'

export default class ManagedQueueFailedJobDelete extends CloudCommand {
  static override description = 'Delete failed jobs from a managed queue'

  static override aliases = ['queue:delete-failed-job']

  /** The jobs are variadic, so the parser has to stop counting positionals. */
  static override strict = false

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
    jobs: Args.string({ description: 'One or more failed job IDs' }),
  }

  static override examples = cli(
    'managed-queue:delete-failed-job',
    'managed-queue:delete-failed-job inst-… job-… --force',
    'managed-queue:delete-failed-job inst-… job-1,job-2,job-3 --force',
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
    const { argv, args, flags } = await this.parse(ManagedQueueFailedJobDelete)
    const { ui, client, context } = await this.begin('Delete Failed Job', flags)

    // Everything after the instance, since `strict = false` puts every positional in `argv`.
    const jobIds = [
      ...new Set(
        argv
          .slice(1)
          .filter((value): value is string => typeof value === 'string')
          .flatMap((value) => value.split(','))
          .map((id) => id.trim())
          .filter((id) => id !== ''),
      ),
    ]

    if (jobIds.length > 0 && flags['failed-before'] !== undefined) {
      throw new CloudError('Pass a job ID or --failed-before, not both.')
    }

    if (jobIds.length === 0 && flags['failed-before'] === undefined && !this.isInteractive) {
      throw new CloudError('Provide one or more job IDs, or --failed-before.')
    }

    // Read before anything is fetched, so a moment that cannot be read costs no request.
    let before =
      flags['failed-before'] === undefined
        ? null
        : moment(flags['failed-before'], 'failed-before', new Date())

    const instance = await resolveInstance(context, args.instance, { type: 'managed_queue' })

    if (jobIds.length === 0 && before === null) {
      const how = await ui.select({
        label: 'Which failed jobs do you want to delete?',
        options: [
          { value: 'list', label: 'Choose jobs from the list' },
          { value: 'before', label: 'Every job that failed before a date and time' },
        ],
      })

      if (how === 'before') {
        before = await askBefore(ui)
      } else {
        jobIds.push(...(await this.selectFailedJobs(ui, client, instance.id)))
      }
    }

    if (before !== null) {
      await this.deleteBefore(ui, client, instance, before)

      return
    }

    if (jobIds.length > 1) {
      await this.destroy(
        ui,
        {
          confirm: `Delete ${jobIds.length} failed jobs from \`${instance.name}\`?`,
          spinner: 'Deleting failed jobs...',
          json: 'Failed jobs queued for deletion.',
          done: `${jobIds.length} failed jobs queued for deletion.`,
        },
        () => this.deleteMany(client, instance.id, { jobIds: jobIds.join(',') }),
      )

      return
    }

    const jobId = jobIds[0] ?? ''

    await this.destroy(
      ui,
      {
        confirm: `Delete failed job \`${jobId}\` from \`${instance.name}\`?`,
        spinner: 'Deleting failed job...',
        json: 'Failed job deleted.',
        done: `Failed job \`${jobId}\` deleted.`,
      },
      async () => {
        await client.DELETE('/instances/{instance}/failed-jobs/{jobId}', {
          params: { path: { instance: instance.id, jobId } },
        })
      },
    )
  }

  protected async deleteBefore(
    ui: Ui,
    client: CloudClient,
    instance: Instance,
    before: Date,
  ): Promise<void> {
    const at = dateTime(before.toISOString()) ?? before.toISOString()

    await this.destroy(
      ui,
      {
        confirm: `Delete every job that failed before \`${at}\` from \`${instance.name}\`?`,
        spinner: 'Deleting failed jobs...',
        json: 'Failed jobs queued for deletion.',
        done: `Failed jobs before \`${at}\` queued for deletion.`,
      },
      () => this.deleteMany(client, instance.id, { failedBefore: before.toISOString() }),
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

    return [
      ...(await ui.multiselect({
        label: 'Select failed jobs to delete',
        options: jobs.map((job) => ({
          value: job.id,
          label: `${job.name} (${job.queue}, failed at ${dateTime(job.failedAt) ?? '—'})`,
        })),
        required: true,
      })),
    ]
  }
}

/** No default, so pressing Enter cannot empty the queue. */
async function askBefore(ui: Ui): Promise<Date> {
  const readable = (value: string): string | undefined => {
    try {
      moment(value, 'failed-before', new Date())

      return undefined
    } catch {
      return 'Give a timestamp, or how far back to go: 30m, 2h, 3d, 1w.'
    }
  }

  const answer = await ui.text({
    label: 'Delete jobs that failed before',
    placeholder: '1d',
    hint: 'A timestamp, or how far back to go: 30m, 2h, 3d, 1w',
    required: true,
    validate: readable,
  })

  return moment(answer, 'failed-before', new Date())
}
