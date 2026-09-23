import type { FieldPath } from './define-model.js'
import type {
  DeploymentLogPhase,
  DeploymentLogs,
  DeploymentLogStep,
  DeploymentStepStatus,
} from './types.js'

/**
 * Hand-rolled rather than a `defineModel`, for `environment-log.ts`'s reason: the endpoint is not
 * JSON:API. `GET /deployments/{deployment}/logs` answers with a `build` and a `deploy` object and
 * the deployment's status in `meta` — no resource type, no id, no relationships.
 */

const FIELDS = [
  'deploymentId',
  'deploymentStatus',
  'build',
  'deploy',
] as const satisfies readonly FieldPath<DeploymentLogs>[]

export const DeploymentLogsModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (logs: DeploymentLogs): DeploymentLogs => logs,
}

type WireStep = {
  step: string
  status: string
  description: string
  output?: string
  duration_ms?: number
  time?: string
}

type WirePhase = { available: boolean; steps: WireStep[] }

const STATUSES = new Set<string>([
  'pending',
  'running',
  'finished',
  'failed',
  'cancelled',
  'skipped',
])

const fromStep = (step: WireStep): DeploymentLogStep => ({
  step: step.step,
  // Closed on Cloud's side (`StepProgress`), but a value outside it would otherwise reach a label
  // table keyed on it and print `undefined`.
  status: STATUSES.has(step.status) ? (step.status as DeploymentStepStatus) : 'pending',
  description: step.description,
  output: step.output ?? null,
  durationMs: step.duration_ms ?? null,
  time: step.time ?? null,
})

const fromPhase = (phase: WirePhase | undefined): DeploymentLogPhase => ({
  available: phase?.available ?? false,
  steps: (phase?.steps ?? []).map(fromStep),
})

export const fromResponse = (
  deploymentId: string,
  body: { data?: { build?: WirePhase; deploy?: WirePhase }; meta?: { deployment_status?: string } },
): DeploymentLogs => ({
  deploymentId,
  deploymentStatus: body.meta?.deployment_status ?? '',
  build: fromPhase(body.data?.build),
  deploy: fromPhase(body.data?.deploy),
})

/** `finished` is Cloud's word for a step that worked, and its dashboard says Succeeded. */
export const stepStatusLabel = (status: DeploymentStepStatus): string =>
  ({
    pending: 'Pending',
    running: 'Running',
    finished: 'Succeeded',
    failed: 'Failed',
    cancelled: 'Canceled',
    skipped: 'Skipped',
  })[status]

export type FailedStep = DeploymentLogStep & { phase: DeploymentPhase }

/** The step that broke the deployment. Build runs first, so a failed build step comes first. */
export function failedStep(logs: DeploymentLogs): FailedStep | null {
  for (const phase of ['build', 'deploy'] as const) {
    const step = logs[phase].steps.find((candidate) => candidate.status === 'failed')

    if (step !== undefined) {
      return { ...step, phase }
    }
  }

  return null
}

/** What `deploy` and `deploy:monitor` report about a failure on a JSON run. */
export const failedStepJson = (step: FailedStep | null) =>
  step === null
    ? null
    : { phase: step.phase, step: step.step, description: step.description, output: step.output }

export type DeploymentPhase = 'build' | 'deploy'

/** A step's name alone does not say which half of the deployment it belongs to. */
export const stepTitle = (phase: DeploymentPhase, description: string): string =>
  `${phase === 'build' ? 'Build' : 'Deploy'} · ${description}`
