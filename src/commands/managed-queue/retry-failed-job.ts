import { Args } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { failedJobIdsFrom } from '../../core/failed-job-ids.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { failedJobFromResource } from '../../models/managed-queue-failed-job.js'
import type { ManagedQueueFailedJob } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { dateTime } from '../../core/format.js'
import { CloudError } from '../../core/errors.js'

export default class ManagedQueueFailedJobRetry extends CloudCommand {
  static override description = 'Retry failed jobs on a managed queue'

  static override aliases = ['queue:retry-failed-job']

  /** The jobs are variadic, so the parser has to stop counting positionals. */
  static override strict = false

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
    jobs: Args.string({ description: 'One or more failed job IDs' }),
  }

  static override examples = cli(
    'managed-queue:retry-failed-job',
    'managed-queue:retry-failed-job inst-… job-…',
    'managed-queue:retry-failed-job inst-… job-1,job-2,job-3',
  )

  async run(): Promise<void> {
    const { argv, args, flags } = await this.parse(ManagedQueueFailedJobRetry)
    const { ui, client, context } = await this.begin('Retry Failed Job', flags)

    // `argv` puts a job ID piped on stdin ahead of the instance, so the first one comes from `args`.
    const given = failedJobIdsFrom([args.jobs, ...argv.slice(2)])

    if (given.length === 0 && !this.isInteractive) {
      throw new CloudError('Provide one or more job IDs.')
    }

    const instance = await resolveInstance(context, args.instance, { type: 'managed_queue' })
    const jobIds = given.length === 0 ? await this.selectFailedJobs(ui, client, instance.id) : given

    // One job or several, and the wording follows.
    const label = jobIds.length === 1 ? 'job' : 'jobs'

    await ui.spin(`Retrying failed ${label}...`, async () => {
      // One request per job: the endpoint retries a single one.
      for (const [index, jobId] of jobIds.entries()) {
        try {
          await client.POST('/instances/{instance}/failed-jobs/{jobId}/retry', {
            params: { path: { instance: instance.id, jobId } },
          })
        } catch (error) {
          throw jobIds.length === 1 ? error : stoppedAt(index, jobIds, error)
        }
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

/** Names what is already queued, so a second run can leave it out. */
function stoppedAt(index: number, jobIds: readonly string[], error: unknown): CloudError {
  const listed = (ids: readonly string[]): string => ids.map((id) => `\`${id}\``).join(', ')
  const queued = jobIds.slice(0, index)
  const left = jobIds.slice(index + 1)
  const reason = error instanceof Error ? error.message : String(error)

  return new CloudError(
    [
      `Could not retry failed job \`${jobIds[index]}\`: ${reason}`,
      ...(queued.length > 0 ? [`Queued for retry: ${listed(queued)}.`] : []),
      ...(left.length > 0 ? [`Not tried: ${listed(left)}.`] : []),
    ].join(' '),
    error instanceof CloudError
      ? { code: error.code, exitCode: error.exitCode, cause: error }
      : { cause: error },
  )
}
