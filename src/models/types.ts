/**
 * The shapes the CLI prints.
 *
 * These mirror `app/Dto/*` field for field, including its quirks, because they *are* the `--json`
 * and `--fields` contract. The generated OpenAPI types describe the wire format instead and stay
 * behind `src/api/`.
 *
 * Dates are ISO-8601 strings rather than a date type: the PHP casts to CarbonImmutable but
 * serializes back to a string, and nothing downstream does date arithmetic on them.
 */

export type EnvironmentStatus = 'deploying' | 'running' | 'hibernating' | 'stopped'

export type DeploymentStatus =
  | 'pending'
  | 'build.pending'
  | 'build.created'
  | 'build.queued'
  | 'build.running'
  | 'build.succeeded'
  | 'build.failed'
  | 'cancelled'
  | 'failed'
  | 'deployment.pending'
  | 'deployment.created'
  | 'deployment.queued'
  | 'deployment.running'
  | 'deployment.succeeded'
  | 'deployment.failed'

export type Organization = {
  id: string
  name: string
  slug: string
}

export type Secret = {
  id: string
  key: string
  notes: string | null
  createdAt: string | null
  updatedAt: string | null
}

export type EnvironmentVariable = {
  key: string
  value: string
}

export type Application = {
  id: string
  name: string
  slug: string
  region: string
  environmentIds: string[]
  deploymentIds: string[]
  repositoryFullName: string | null
  repositoryBranch: string | null
  slackChannel: string | null
  avatarUrl: string | null
  rootDirectory: string | null
  createdAt: string | null
  repositoryId: string | null
  organizationId: string | null
  defaultEnvironmentId: string | null
  organization: Organization | null
  environments: Environment[]
  deployments: Deployment[]
}

export type Environment = {
  id: string
  url: string
  name: string
  branch: string | null
  status: string | null
  instances: string[] | null
  buildCommand: string | null
  deployCommand: string | null
  slug: string
  statusEnum: EnvironmentStatus
  createdFromAutomation: boolean
  vanityDomain: string
  phpMajorVersion: string
  nodeVersion: string | null
  usesOctane: boolean
  usesHibernation: boolean
  usesPushToDeploy: boolean
  usesDeployHook: boolean
  environmentVariables: EnvironmentVariable[]
  /** Passed through from the API untouched, as the PHP does; `[]` when the API omits it. */
  networkSettings: Record<string, unknown> | unknown[]
  createdAt: string | null
  updatedAt: string | null
  application: Application | null
  /** Always null — `Environment::createFromResponse` never populates it. Kept for parity. */
  branchId: string | null
  deploymentIds: string[]
  currentDeploymentId: string | null
  domainIds: string[]
  primaryDomainId: string | null
  databaseSchemaId: string | null
  cacheId: string | null
  websocketApplicationId: string | null
  secrets: Secret[]
}

export type Deployment = {
  id: string
  status: DeploymentStatus
  commitHash: string | null
  commitMessage: string | null
  commitAuthor: string | null
  startedAt: string | null
  finishedAt: string | null
  createdAt: string | null
  updatedAt: string | null
  failureReason: string | null
  branchName: string
  phpMajorVersion: string
  buildCommand: string | null
  nodeVersion: string | null
  usesOctane: boolean
  usesHibernation: boolean
  environment: Environment | null
  initiatorId: string | null
}
