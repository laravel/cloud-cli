import {
  relationshipId,
  relationshipIds,
  resolveIncluded,
  resolveIncludedCollection,
} from '../api/jsonapi.js'
import { MASK } from '@laravel/baton/core'
import { printable, raw, type RawString } from '@laravel/baton/utils'
import { ApplicationModel } from './application.js'
import type { Model } from './define-model.js'
import { defineModel } from './define-model.js'
import { DomainModel } from './domain.js'
import { SecretModel } from './secret.js'
import type { Environment, EnvironmentResend, EnvironmentStatus } from './types.js'

// Annotated explicitly: these three models reference each other, and without a type here
// TypeScript cannot infer through the cycle.
/** The API returns a bare host for a vanity domain; everything printing it wants a URL. */
const withScheme = (domain: string): string =>
  domain.startsWith('https://') ? domain : `https://${domain}`

/**
 * How a mail client shows the sender: `My App <hello@example.com>`. The API can report Resend
 * attached with no sender set, so either half may be missing; with neither there is no sender.
 */
export function sender(resend: EnvironmentResend): string | null {
  if (resend.fromName !== null && resend.fromAddress !== null) {
    return `${resend.fromName} <${resend.fromAddress}>`
  }

  return resend.fromAddress ?? resend.fromName
}

/** ANSI codes for the dashboard's colors. Basic ANSI has no orange, and yellow is taken. */
const DOT_CODES: Record<string, string> = {
  blue: '34',
  green: '32',
  orange: '38;5;208',
  purple: '35',
  red: '31',
  yellow: '33',
  cyan: '36',
  gray: '90',
}

/**
 * The name behind a dot in the environment's color, as the dashboard shows it. Raw, so the dot
 * keeps its color; the name came from the API, so it is made printable first.
 */
export function displayName(environment: Environment): string | RawString {
  const code = environment.color === null ? undefined : DOT_CODES[environment.color]

  return code === undefined
    ? environment.name
    : raw(`\u001B[${code}m●\u001B[39m ${printable(environment.name)}`)
}

/** Only hibernating reads as something other than its own value. */
/**
 * What the environment runs, for settings and rows that only mean something there. An environment
 * the API sent no language or framework for is given the benefit of the doubt, as before either
 * existed.
 */
export const runsPhp = (environment: Environment | null | undefined): boolean =>
  environment?.language == null || environment.language === 'php'

export const runsLaravel = (environment: Environment | null | undefined): boolean =>
  environment?.framework == null || environment.framework === 'laravel'

/**
 * The installed build add-ons as someone would type them back into `environment:update`: a slug,
 * or `slug:version` where the add-on has versions. Empty when there are none.
 */
export const buildAddonList = (environment: Environment): string =>
  environment.buildAddons
    .map((slug) => {
      const version = environment.buildAddonVersions[slug]

      return version === undefined ? slug : `${slug}:${version}`
    })
    .join(', ')

const LANGUAGE_NAMES: Record<string, string> = {
  html: 'HTML',
  php: 'PHP',
  javascript: 'JavaScript',
  python: 'Python',
  go: 'Go',
  ruby: 'Ruby',
  java: 'Java',
  rust: 'Rust',
}

/**
 * Where the site is served: the primary custom domain once its hostname and certificate both
 * verify, and the vanity domain until then, when the custom one may not resolve or may serve a
 * certificate error.
 */
export function siteUrl(environment: Environment): string {
  const domain = environment.primaryDomain

  return domain !== null &&
    domain.name !== '' &&
    domain.hostnameStatus === 'verified' &&
    domain.sslStatus === 'verified'
    ? withScheme(domain.name)
    : environment.url
}

export const languageName = (language: string): string => LANGUAGE_NAMES[language] ?? language

export const statusLabel = (environment: Environment): string =>
  environment.status === null
    ? '—'
    : environment.statusEnum === 'hibernating'
      ? 'scaled to zero'
      : environment.statusEnum

export const EnvironmentModel: Model<Environment, 'environments'> = defineModel<Environment>()({
  resourceType: 'environments',
  fields: [
    'id',
    'url',
    'name',
    'branch',
    'status',
    'instances',
    'buildCommand',
    'deployCommand',
    'slug',
    'statusEnum',
    'createdFromAutomation',
    'usesVanityDomain',
    'vanityDomain',
    'phpMajorVersion',
    'nodeVersion',
    'framework',
    'language',
    'serving',
    'startCommand',
    'buildAddons',
    'buildAddonVersions',
    'timeout',
    'shutdownTimeout',
    'color',
    'usesOctane',
    'usesHibernation',
    'hibernationWakeUpInterval',
    'usesPushToDeploy',
    'usesDeployHook',
    'usesPurgeEdgeCacheOnDeploy',
    'usesReadOnlyBuildToken',
    'postDeployCommand',
    'usesHttpBasicAuth',
    'usesNightwatch',
    'internalNetworking',
    'clusterId',
    'edgeNetworkId',
    'awsRoleArn',
    'awsTrustPolicy',
    'displayName',
    'environmentVariables',
    'networkSettings',
    'createdAt',
    'application',
    'branchId',
    'deploymentIds',
    'currentDeploymentId',
    'domainIds',
    'primaryDomainId',
    'primaryDomain',
    'databaseSchemaId',
    'cacheId',
    'websocketApplicationId',
    'modelGatewayKeyId',
    'bucketIds',
    'bucketKeyIds',
    'secrets',
    'resend',
    'errorMonitoring',
  ],
  mask: (environment, reveal) => ({
    ...environment,
    environmentVariables: maskEnvironmentVariables(environment.environmentVariables, reveal),
    application: environment.application
      ? ApplicationModel.mask(environment.application, reveal)
      : null,
    secrets: environment.secrets.map((secret) => SecretModel.mask(secret, reveal)),
  }),
  fromResource: (resource, included) => {
    const attributes = resource.attributes
    const relationships = resource.relationships
    const vanityDomain = attributes?.vanity_domain ?? ''

    const branch = resolveIncluded(included, relationships?.branch, 'branches')
    const application = resolveIncluded(included, relationships?.application, 'applications')
    const primaryDomain = resolveIncluded(included, relationships?.primaryDomain, 'domains')

    return {
      id: resource.id,
      // Field order matches the declaration order in `types.ts` and the `fields` list above, so
      // the type, the help text and the output all agree.
      url: vanityDomain ? withScheme(vanityDomain) : '',
      name: attributes?.name ?? '',
      branch: branch?.attributes?.name ?? null,
      status: attributes?.status ?? null,
      // Null when the relationship was not returned, so "none" and "not asked for" stay apart.
      instances: relationships?.instances ? relationshipIds(relationships.instances) : null,
      buildCommand: attributes?.build_command ?? null,
      deployCommand: attributes?.deploy_command ?? null,
      slug: attributes?.slug ?? '',
      statusEnum: (attributes?.status ?? 'stopped') as EnvironmentStatus,
      createdFromAutomation: attributes?.created_from_automation ?? false,
      usesVanityDomain: attributes?.uses_vanity_domain ?? false,
      vanityDomain,
      phpMajorVersion: attributes?.php_major_version ?? '',
      nodeVersion: attributes?.node_version ?? null,
      framework: attributes?.framework ?? null,
      language: attributes?.language ?? null,
      serving: attributes?.serving ?? null,
      startCommand: attributes?.start_command ?? null,
      buildAddons: attributes?.build_addons ?? [],
      buildAddonVersions: attributes?.build_addon_versions ?? {},
      timeout: attributes?.timeout ?? null,
      shutdownTimeout: attributes?.shutdown_timeout ?? null,
      color: attributes?.color ?? null,
      usesOctane: attributes?.uses_octane ?? false,
      usesHibernation: attributes?.uses_hibernation ?? false,
      hibernationWakeUpInterval: attributes?.hibernation_wake_up_interval ?? null,
      usesPushToDeploy: attributes?.uses_push_to_deploy ?? false,
      usesDeployHook: attributes?.uses_deploy_hook ?? false,
      usesPurgeEdgeCacheOnDeploy: attributes?.uses_purge_edge_cache_on_deploy ?? false,
      usesReadOnlyBuildToken: attributes?.uses_read_only_build_token ?? false,
      postDeployCommand: attributes?.post_deploy_command ?? null,
      usesHttpBasicAuth: attributes?.uses_http_basic_auth ?? false,
      usesNightwatch: attributes?.uses_nightwatch ?? false,
      internalNetworking: attributes?.internal_networking
        ? {
            enabled: attributes.internal_networking.enabled,
            hostname: attributes.internal_networking.hostname,
            accessLevel: attributes.internal_networking.access_level,
            environmentIds: attributes.internal_networking.environment_ids,
          }
        : null,
      clusterId: attributes?.cluster_id ?? null,
      edgeNetworkId: attributes?.edge_network_id ?? null,
      awsRoleArn: attributes?.aws_role_arn ?? null,
      awsTrustPolicy: attributes?.aws_trust_policy ?? null,
      displayName: attributes?.display_name ?? null,
      environmentVariables: attributes?.environment_variables ?? [],
      networkSettings: attributes?.network_settings ?? [],
      createdAt: attributes?.created_at ?? null,
      application: application ? ApplicationModel.fromResource(application, included) : null,
      // Nothing on the environment resource carries it. Published, and permanently null.
      branchId: null,
      deploymentIds: relationshipIds(relationships?.deployments),
      currentDeploymentId: relationshipId(relationships?.currentDeployment),
      domainIds: relationshipIds(relationships?.domains),
      primaryDomainId: relationshipId(relationships?.primaryDomain),
      primaryDomain: primaryDomain ? DomainModel.fromResource(primaryDomain) : null,
      databaseSchemaId: relationshipId(relationships?.database),
      cacheId: relationshipId(relationships?.cache),
      websocketApplicationId: relationshipId(relationships?.websocketApplication),
      modelGatewayKeyId: relationshipId(relationships?.modelGatewayKey),
      bucketIds: relationshipIds(relationships?.buckets),
      bucketKeyIds: relationshipIds(relationships?.bucketKeys),
      secrets: resolveIncludedCollection(included, relationships?.secrets, 'secrets').map(
        (secret) => SecretModel.fromResource(secret, included),
      ),
      resend: attributes?.resend
        ? {
            // `string | null` on the wire since the live spec made both nullable; the vendored
            // copy predates that, so `?? null` also turns an absent half into null.
            fromAddress: attributes.resend.from_address ?? null,
            fromName: attributes.resend.from_name ?? null,
            keyName: attributes.resend.key_name,
          }
        : null,
      // Sent only where error monitoring is available, for the organization and the framework.
      errorMonitoring: attributes?.error_monitoring
        ? {
            enabled: attributes.error_monitoring.enabled,
            captureRequestPayload: attributes.error_monitoring.capture_request_payload,
            redactRequestPayloadFields: attributes.error_monitoring.redact_request_payload_fields,
            redactHeaders: attributes.error_monitoring.redact_headers,
            redactCommandInputFields: attributes.error_monitoring.redact_command_input_fields,
          }
        : null,
    }
  },
})

/** Every value blanked; the keys stay, since which variables exist is not a secret. */
export function maskEnvironmentVariables<T extends { value: string }>(
  items: readonly T[],
  reveal: boolean,
): T[] {
  if (reveal) {
    return [...items]
  }

  return items.map((item) => ({ ...item, value: MASK }))
}
