import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  environment,
  many,
  one,
  ORGANIZATION,
  organization,
  rel,
  rels,
  res,
} from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'
import type { StubRoutes } from '../helpers/stub-api.js'

const ENVIRONMENT = res(
  'environments',
  'env-1',
  {
    ...environment().attributes,
    color: 'orange',
    framework: 'laravel',
    language: 'php',
    serving: { mode: 'process', root: null },
    start_command: null,
    build_command: 'composer install --no-dev',
    deploy_command: 'php artisan migrate --force',
    node_version: '22',
    uses_octane: true,
    uses_hibernation: true,
    hibernation_wake_up_interval: 15,
    uses_push_to_deploy: true,
    uses_deploy_hook: true,
    created_from_automation: true,
    build_addons: ['ffmpeg'],
    timeout: 30,
    shutdown_timeout: 45,
    post_deploy_command: 'php artisan cache:clear',
    uses_http_basic_auth: true,
    uses_purge_edge_cache_on_deploy: true,
    uses_read_only_build_token: true,
    uses_vanity_domain: false,
    uses_nightwatch: true,
    cluster_id: 'cluster-1',
    edge_network_id: 'edge-1',
    aws_role_arn: 'arn:aws:iam::123456789012:role/laravel-cloud',
    aws_trust_policy: '{"Version":"2012-10-17","Statement":[]}',
    display_name: 'Production',
    internal_networking: {
      enabled: true,
      hostname: 'store-production.internal',
      access_level: 'specific',
      environment_ids: ['env-2'],
    },
    error_monitoring: {
      enabled: true,
      capture_request_payload: false,
      redact_request_payload_fields: ['password'],
      redact_headers: ['Authorization'],
      redact_command_input_fields: [],
    },
    environment_variables: [
      { key: 'APP_ENV', value: 'production' },
      { key: 'APP_KEY', value: 'base64:secret' },
    ],
  },
  {
    application: rel('applications', 'app-1'),
    cache: rel('caches', 'cache-1'),
    database: rel('databaseSchemas', 'dbs-1'),
    modelGatewayKey: rel('model_gateway_keys', 'mgk-1'),
  },
)

const ENVIRONMENTS = [environment(), res('environments', 'env-2', { name: 'staging' })]

const APPLICATION_WITH_ENVIRONMENTS = res('applications', 'app-1', application().attributes, {
  environments: rels('environments', ['env-1', 'env-2']),
})

const READ = {
  'GET /applications': many([application()], [organization()]),
  'GET /applications/{application}': one(application(), [organization()]),
  'GET /applications/{application}/environments': many([ENVIRONMENT], [application()]),
  'GET /environments/{environment}': one(ENVIRONMENT, [application()]),
}

describe('environment:get', () => {
  it('emits the contract shape, with the variables masked', async () => {
    const run = await runCloud(['environment:get', 'env-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({
      id: 'env-1',
      name: 'production',
      slug: 'production',
      status: 'running',
      createdAt: '2026-01-02T03:04:05.000000Z',
      url: 'https://store-production.laravel.cloud',
      vanityDomain: 'store-production.laravel.cloud',
      phpMajorVersion: '8.4',
      buildCommand: 'composer install --no-dev',
      deployCommand: 'php artisan migrate --force',
      nodeVersion: '22',
      usesOctane: true,
      usesHibernation: true,
      hibernationWakeUpInterval: 15,
      usesPushToDeploy: true,
      usesDeployHook: true,
      createdFromAutomation: true,
      color: 'orange',
      framework: 'laravel',
      language: 'php',
      serving: { mode: 'process', root: null },
      startCommand: null,
      buildAddons: ['ffmpeg'],
      timeout: 30,
      shutdownTimeout: 45,
      postDeployCommand: 'php artisan cache:clear',
      usesHttpBasicAuth: true,
      usesPurgeEdgeCacheOnDeploy: true,
      usesReadOnlyBuildToken: true,
      usesVanityDomain: false,
      usesNightwatch: true,
      internalNetworking: {
        enabled: true,
        hostname: 'store-production.internal',
        accessLevel: 'specific',
        environmentIds: ['env-2'],
      },
      clusterId: 'cluster-1',
      edgeNetworkId: 'edge-1',
      awsRoleArn: 'arn:aws:iam::123456789012:role/laravel-cloud',
      awsTrustPolicy: '{"Version":"2012-10-17","Statement":[]}',
      displayName: 'Production',
      errorMonitoring: {
        enabled: true,
        captureRequestPayload: false,
        redactRequestPayloadFields: ['password'],
        redactHeaders: ['Authorization'],
        redactCommandInputFields: [],
      },
      cacheId: 'cache-1',
      databaseSchemaId: 'dbs-1',
      modelGatewayKeyId: 'mgk-1',
      environmentVariables: [
        { key: 'APP_ENV', value: '*****' },
        { key: 'APP_KEY', value: '*****' },
      ],
    })
  })

  it('publishes error monitoring as null where the API leaves it out', async () => {
    const run = await runCloud(['environment:get', 'env-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /environments/{environment}': one(environment(), [application()]),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ id: 'env-1', errorMonitoring: null })
  })

  it('asks for every relationship the model reads', async () => {
    // `environment:update` decides what is attached from these, so a missing include is not a
    // blank field, it is a wrong answer — it believed nothing was attached and never offered to
    // detach.
    const run = await runCloud(['environment:get', 'env-1'], { ...ORGANIZATION, ...READ })

    expect(run.to('GET /environments/{environment}')[0]?.query.get('include')).toBe(
      'application,branch,bucketKeys,buckets,cache,currentDeployment,database,instances,modelGatewayKey,primaryDomain,websocketApplication',
    )
  })
})

describe('environment resolution', () => {
  const staging = (id: string, name: string) =>
    res(
      'environments',
      id,
      { ...environment().attributes, name },
      {
        branch: rel('branches', `branch-${id}`),
      },
    )

  const branch = (id: string, name: string) => res('branches', `branch-${id}`, { name })

  const twoOnStaging: StubRoutes = {
    ...ORGANIZATION,
    'GET /applications': many([APPLICATION_WITH_ENVIRONMENTS], ENVIRONMENTS),
    'GET /applications/{application}': one(APPLICATION_WITH_ENVIRONMENTS, ENVIRONMENTS),
    'GET /applications/{application}/environments': many(
      [staging('env-2', 'staging'), staging('env-3', 'staging-2')],
      [branch('env-2', 'staging'), branch('env-3', 'staging')],
    ),
    'GET /environments/{environment}': one(ENVIRONMENT, [application()]),
  }

  it('fails on an argument it cannot find, rather than falling back to the branch', async () => {
    const run = await runCloud(['environment:get', 'nowhere'], twoOnStaging, { branch: 'staging' })

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('Unable to resolve environment: nowhere.')
    expect(run.to('GET /applications/{application}/environments')).toHaveLength(0)
  })

  it('names the local config when the id it holds cannot be found', async () => {
    const run = await runCloud(['environment:get'], twoOnStaging, {
      branch: 'staging',
      files: { '.cloud/config.json': JSON.stringify({ environment_id: 'gone' }) },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toMatch(/Unable to resolve environment gone from .*\.cloud\/config\.json\./)
    expect(run.to('GET /applications/{application}/environments')).toHaveLength(0)
  })

  it('asks for branches, since without them no environment ever matches', async () => {
    const run = await runCloud(
      ['environment:get'],
      {
        ...twoOnStaging,
        'GET /applications/{application}/environments': many(
          [staging('env-2', 'staging')],
          [branch('env-2', 'staging')],
        ),
      },
      { branch: 'staging' },
    )

    succeeded(run)
    expect(run.to('GET /applications/{application}/environments')[0]?.query.get('include')).toBe(
      'branch',
    )
    expect(run.to('GET /environments/{environment}')[0]?.path).toBe('/environments/env-2')
  })

  it('refuses to guess between two environments deploying the branch', async () => {
    const run = await runCloud(['environment:get'], twoOnStaging, { branch: 'staging' })

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('More than one environment deploys the staging branch.')
  })
})

describe('environment:list', () => {
  it('lists an application’s environments', async () => {
    const run = await runCloud(['environment:list', 'app-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: 'env-1', name: 'production' }])
  })

  it('passes its filters to the API', async () => {
    const run = await runCloud(
      ['environment:list', 'app-1', '--name=prod', '--status=running', '--slug=production'],
      { ...ORGANIZATION, ...READ },
    )

    succeeded(run)

    const sent = run.to('GET /applications/{application}/environments').at(-1)?.query

    expect(sent?.get('filter[name]')).toBe('prod')
    expect(sent?.get('filter[status]')).toBe('running')
    expect(sent?.get('filter[slug]')).toBe('production')
  })

  it('refuses a status it does not know before asking for any environments', async () => {
    const run = await runCloud(['environment:list', 'app-1', '--status=asleep'], {
      ...ORGANIZATION,
      ...READ,
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('--status')
    expect(run.to('GET /applications/{application}/environments')).toHaveLength(0)
  })
})

const edgeNetwork = (id: string, name: string, tenancy: string) =>
  res('edge_networks', id, {
    name,
    domain: `${name.toLowerCase()}.example.com`,
    tenancy_type: tenancy,
    status: 'available',
    created_at: null,
  })

const EDGE_NETWORKS = {
  'GET /edge-networks': many([
    edgeNetwork('edge-1', 'Shared', 'shared'),
    edgeNetwork('edge-2', 'Private', 'dedicated'),
  ]),
}

describe('edge-network:list', () => {
  it('passes its filters to the API', async () => {
    const run = await runCloud(
      ['edge-network:list', '--name=Private', '--domain=private.example.com', '--status=available'],
      { ...ORGANIZATION, ...EDGE_NETWORKS },
    )

    succeeded(run)

    const sent = run.to('GET /edge-networks')[0]?.query

    expect(sent?.get('filter[name]')).toBe('Private')
    expect(sent?.get('filter[domain]')).toBe('private.example.com')
    expect(sent?.get('filter[status]')).toBe('available')
  })
})

describe('environment:create', () => {
  it('sends the body the API takes', async () => {
    const run = await runCloud(
      ['environment:create', 'app-1', '--name=staging', '--branch=develop'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /applications/{application}/environments': one(ENVIRONMENT, [application()]),
      },
    )

    succeeded(run)
    expect(run.to('POST /applications/{application}/environments')[0]?.body).toEqual({
      name: 'staging',
      branch: 'develop',
    })
    expect(run.to('GET /edge-networks')).toHaveLength(0)
    expect(run.payload).toMatchObject({ id: 'env-1', name: 'production' })
  })

  it('names the environment and its branch after the checked-out branch when not told', async () => {
    const run = await runCloud(
      ['environment:create', 'app-1'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /applications/{application}/environments': one(ENVIRONMENT, [application()]),
      },
      { branch: 'feature-checkout' },
    )

    succeeded(run)
    expect(run.to('POST /applications/{application}/environments')[0]?.body).toEqual({
      name: 'feature-checkout',
      branch: 'feature-checkout',
    })
  })

  it('sends the id of an edge network named by --edge-network', async () => {
    const run = await runCloud(
      [
        'environment:create',
        'app-1',
        '--name=staging',
        '--branch=develop',
        '--edge-network=Private',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        ...EDGE_NETWORKS,
        'POST /applications/{application}/environments': one(ENVIRONMENT, [application()]),
      },
    )

    succeeded(run)
    expect(run.to('POST /applications/{application}/environments')[0]?.body).toEqual({
      name: 'staging',
      branch: 'develop',
      edge_network_id: 'edge-2',
    })
  })

  it('sends a build command and a dedicated cluster when given', async () => {
    const run = await runCloud(
      [
        'environment:create',
        'app-1',
        '--name=staging',
        '--branch=develop',
        '--build-command=npm run build',
        '--cluster=cluster-1',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /applications/{application}/environments': one(ENVIRONMENT, [application()]),
      },
    )

    succeeded(run)
    expect(run.to('POST /applications/{application}/environments')[0]?.body).toEqual({
      name: 'staging',
      branch: 'develop',
      build_command: 'npm run build',
      cluster_id: 'cluster-1',
    })
  })

  it('refuses an edge network that does not exist, before creating anything', async () => {
    const run = await runCloud(
      [
        'environment:create',
        'app-1',
        '--name=staging',
        '--branch=develop',
        '--edge-network=nowhere',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        ...EDGE_NETWORKS,
        'POST /applications/{application}/environments': one(ENVIRONMENT, [application()]),
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('No edge network nowhere.')
    expect(run.to('POST /applications/{application}/environments')).toHaveLength(0)
  })
})

describe('environment:update', () => {
  it('sends only what the flags named', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--build-command=npm run build', '--force'],
      { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      build_command: 'npm run build',
    })
    expect(run.payload).toMatchObject({ id: 'env-1', name: 'production' })
  })

  it('turns off purging the edge cache on deploy', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--purge-edge-cache-on-deploy=false', '--force'],
      { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      uses_purge_edge_cache_on_deploy: false,
    })
  })

  it('accepts PHP 8.6', async () => {
    const run = await runCloud(['environment:update', 'env-1', '--php-version=8.6', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /environments/{environment}': one(ENVIRONMENT),
    })

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      php_version: '8.6:1',
    })
  })

  it('sends each setting as the type the API takes', async () => {
    const run = await runCloud(
      [
        'environment:update',
        'env-1',
        '--php-version=8.5',
        '--node-version=24',
        '--color=purple',
        '--timeout=30',
        '--shutdown-timeout=120',
        '--wake-up-interval=60',
        '--push-to-deploy=false',
        '--vanity-domain=true',
        '--cache-strategy=bypass',
        '--x-frame-options=sameorigin',
        '--x-robots-tag=noindex, nofollow',
        '--path-blocking=true',
        '--force',
      ],
      { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      php_version: '8.5:1',
      node_version: '24',
      color: 'purple',
      timeout: 30,
      shutdown_timeout: 120,
      hibernation_wake_up_interval: 60,
      uses_push_to_deploy: false,
      uses_vanity_domain: true,
      cache_strategy: 'bypass',
      response_headers_frame: 'sameorigin',
      response_headers_robots_tag: 'noindex, nofollow',
      firewall_block_path: true,
    })
  })

  it('sends the settings the resource reads back', async () => {
    const run = await runCloud(
      [
        'environment:update',
        'env-1',
        '--start-command=node server.js',
        '--uses-octane=true',
        '--sleep-timeout=15',
        '--force',
      ],
      { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      start_command: 'node server.js',
      uses_octane: true,
      sleep_timeout: 15,
    })
  })

  it('clears the start command with an empty value', async () => {
    const run = await runCloud(['environment:update', 'env-1', '--start-command=', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /environments/{environment}': one(ENVIRONMENT),
    })

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({ start_command: null })
  })

  it('sends HSTS whole, keeping what was not named', async () => {
    const withHsts = res('environments', 'env-1', {
      ...ENVIRONMENT.attributes,
      network_settings: {
        response_headers: {
          hsts: { max_age: 31_536_000, include_subdomains: true, preload: false },
        },
      },
    })

    const run = await runCloud(['environment:update', 'env-1', '--hsts-preload=true', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'GET /environments/{environment}': one(withHsts, [application()]),
      'PATCH /environments/{environment}': one(withHsts),
    })

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      response_headers_hsts: { max_age: 31_536_000, include_subdomains: true, preload: true },
    })
  })

  it.each([true, false])(
    'keeps a stored preload of %s when another HSTS setting changes',
    async (preload) => {
      const withHsts = res('environments', 'env-1', {
        ...ENVIRONMENT.attributes,
        network_settings: {
          response_headers: {
            hsts: { max_age: 31_536_000, include_subdomains: false, preload },
          },
        },
      })

      const run = await runCloud(
        ['environment:update', 'env-1', '--hsts-include-subdomains=true', '--force'],
        {
          ...ORGANIZATION,
          ...READ,
          'GET /environments/{environment}': one(withHsts, [application()]),
          'PATCH /environments/{environment}': one(withHsts),
        },
      )

      succeeded(run)
      expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
        response_headers_hsts: { max_age: 31_536_000, include_subdomains: true, preload },
      })
    },
  )

  it.each(['', ' ', '1.5', 'soon'])(
    'refuses --timeout=%j before sending anything',
    async (value) => {
      const run = await runCloud(['environment:update', 'env-1', `--timeout=${value}`, '--force'], {
        ...ORGANIZATION,
        ...READ,
        'PATCH /environments/{environment}': one(ENVIRONMENT),
      })

      expect(run.exitCode).not.toBe(0)
      expect(run.error?.message).toContain('--timeout takes a whole number')
      expect(run.to('PATCH /environments/{environment}')).toHaveLength(0)
    },
  )

  it('keeps a stored include-subdomains of false when the max age changes', async () => {
    const withHsts = res('environments', 'env-1', {
      ...ENVIRONMENT.attributes,
      network_settings: {
        response_headers: {
          hsts: { max_age: 300, include_subdomains: false, preload: true },
        },
      },
    })

    const run = await runCloud(['environment:update', 'env-1', '--hsts-max-age=600', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'GET /environments/{environment}': one(withHsts, [application()]),
      'PATCH /environments/{environment}': one(withHsts),
    })

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      response_headers_hsts: { max_age: 600, include_subdomains: false, preload: true },
    })
  })

  it('switches the wake-up interval off with 0, as with false', async () => {
    const run = await runCloud(['environment:update', 'env-1', '--wake-up-interval=0', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /environments/{environment}': one(ENVIRONMENT),
    })

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      hibernation_wake_up_interval: null,
    })
  })

  it('sends every HSTS setting it was given', async () => {
    const run = await runCloud(
      [
        'environment:update',
        'env-1',
        '--hsts-max-age=0',
        '--hsts-include-subdomains=false',
        '--hsts-preload=false',
        '--force',
      ],
      { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      response_headers_hsts: { max_age: 0, include_subdomains: false, preload: false },
    })
  })

  it('clears with an empty value or false', async () => {
    const run = await runCloud(
      [
        'environment:update',
        'env-1',
        '--cache-id=',
        '--nightwatch-token=',
        '--wake-up-interval=false',
        '--force',
      ],
      { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      cache_id: '',
      nightwatch_token: null,
      hibernation_wake_up_interval: null,
    })
  })

  it('still sends a PHP setting by flag to an environment that does not run PHP', async () => {
    const node = res('environments', 'env-1', {
      ...ENVIRONMENT.attributes,
      framework: 'next',
      language: 'javascript',
    })

    const run = await runCloud(
      ['environment:update', 'env-1', '--php-version=8.5', '--uses-octane=true', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'GET /environments/{environment}': one(node, [application()]),
        'PATCH /environments/{environment}': one(node),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toMatchObject({
      php_version: expect.stringMatching(/^8\.5/),
      uses_octane: true,
    })
  })

  it('refuses a value outside the list before sending anything', async () => {
    const run = await runCloud(['environment:update', 'env-1', '--php-version=7.4', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /environments/{environment}': one(ENVIRONMENT),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({
      message: expect.stringContaining('Unknown PHP version [7.4]'),
    })
    expect(run.to('PATCH /environments/{environment}')).toHaveLength(0)
  })

  it('sends the post-deploy command', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--post-deploy-command=php artisan queue:restart', '--force'],
      { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      post_deploy_command: 'php artisan queue:restart',
    })
  })

  it('sends the build add-ons as a list of slugs, each once', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--build-addons=ffmpeg, imagemagick,ffmpeg', '--force'],
      { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      build_addons: ['ffmpeg', 'imagemagick'],
    })
  })

  it('removes every build add-on with an empty value', async () => {
    const run = await runCloud(['environment:update', 'env-1', '--build-addons=', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /environments/{environment}': one(ENVIRONMENT),
    })

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({ build_addons: [] })
  })

  it('attaches a model gateway key by id', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--model-gateway-key-id=mgk-2', '--force'],
      { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      model_gateway_key_id: 'mgk-2',
    })
  })

  it('detaches the model gateway key with an empty value', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--model-gateway-key-id=', '--force'],
      { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      model_gateway_key_id: '',
    })
  })

  it('sends HTTP basic auth with its password', async () => {
    const run = await runCloud(
      [
        'environment:update',
        'env-1',
        '--http-basic-auth=true',
        '--http-basic-auth-password=hunter2',
        '--force',
      ],
      { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      uses_http_basic_auth: true,
      http_basic_auth_password: 'hunter2',
    })
  })

  it('sends the read-only build token setting', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--read-only-build-token=false', '--force'],
      { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      uses_read_only_build_token: false,
    })
  })

  it('sends the AWS role ARN, and null for an empty one', async () => {
    const routes = {
      ...ORGANIZATION,
      ...READ,
      'PATCH /environments/{environment}': one(ENVIRONMENT),
    }

    const set = await runCloud(
      [
        'environment:update',
        'env-1',
        '--aws-role-arn=arn:aws:iam::123456789012:role/storefront',
        '--force',
      ],
      routes,
    )

    succeeded(set)
    expect(set.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      aws_role_arn: 'arn:aws:iam::123456789012:role/storefront',
    })

    const removed = await runCloud(
      ['environment:update', 'env-1', '--aws-role-arn=', '--force'],
      routes,
    )

    succeeded(removed)
    expect(removed.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      aws_role_arn: null,
    })
  })

  it('turns HTTP basic auth off without a password', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--http-basic-auth=false', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /environments/{environment}': one(ENVIRONMENT),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      uses_http_basic_auth: false,
    })
  })

  it('needs a password to turn HTTP basic auth on when nobody can be asked', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--http-basic-auth=true', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /environments/{environment}': one(ENVIRONMENT),
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('http-basic-auth-password')
    expect(run.to('PATCH /environments/{environment}')).toHaveLength(0)
  })

  it('does not quote a rejected HTTP basic auth password', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--http-basic-auth-password=not-quoted-pa55', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /environments/{environment}': {
          status: 422,
          body: {
            message: 'The http basic auth password field is prohibited.',
            errors: {
              http_basic_auth_password: ['The http basic auth password field is prohibited.'],
            },
          },
        },
      },
    )

    expect(run.exitCode).toBe(5)
    expect(run.stderr).not.toContain('not-quoted-pa55')
  })

  it('does not quote a rejected Nightwatch token', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--nightwatch-token=not-a-real-token', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /environments/{environment}': {
          status: 422,
          body: {
            message: 'Please enter a valid Nightwatch token.',
            errors: { nightwatch_token: ['Please enter a valid Nightwatch token.'] },
          },
        },
      },
    )

    expect(run.exitCode).toBe(5)
    expect(run.stderr).not.toContain('not-a-real-token')
  })
})

describe('environment:variables', () => {
  it('sets a variable through the variables endpoint', async () => {
    const run = await runCloud(
      [
        'environment:variables',
        'env-1',
        '--action=set',
        '--key=APP_DEBUG',
        '--value=false',
        '--force',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/variables': one(ENVIRONMENT),
      },
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/variables')[0]?.body).toEqual({
      method: 'set',
      variables: [{ key: 'APP_DEBUG', value: 'false' }],
    })
    expect(run.payload).toEqual({ message: 'Environment variables updated' })
  })

  it('takes the value from stdin, so it stays out of shell history', async () => {
    const run = await runCloud(
      ['environment:variables', 'env-1', '--action=set', '--key=STRIPE_SECRET', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/variables': one(ENVIRONMENT),
      },
      { stdin: 'sk_live_123\n' },
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/variables')[0]?.body).toEqual({
      method: 'set',
      variables: [{ key: 'STRIPE_SECRET', value: 'sk_live_123' }],
    })
  })

  it('waits for a slow writer when told the value is coming on STDIN', async () => {
    const run = await runCloud(
      [
        'environment:variables',
        'env-1',
        '--action=set',
        '--key=STRIPE_SECRET',
        '--value-stdin',
        '--force',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/variables': one(ENVIRONMENT),
      },
      { stdin: 'sk_live_123\n', stdinAfter: 2500 },
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/variables')[0]?.body).toEqual({
      method: 'set',
      variables: [{ key: 'STRIPE_SECRET', value: 'sk_live_123' }],
    })
  }, 10_000)

  it('deletes through the sibling endpoint rather than sending null', async () => {
    // A request body drops nulls, so no field can ever be cleared by sending one.
    const run = await runCloud(
      [
        'environment:variables',
        'env-1',
        '--action=delete',
        '--key=APP_DEBUG, LOG_LEVEL,',
        '--force',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/variables/delete': one(ENVIRONMENT),
      },
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/variables/delete')).toHaveLength(1)
    expect(run.to('POST /environments/{environment}/variables/delete')[0]?.body).toEqual({
      keys: ['APP_DEBUG', 'LOG_LEVEL'],
    })
    expect(run.payload).toEqual({ message: 'Environment variables deleted' })
  })

  it.each([
    [['--action=unset', '--key=APP_DEBUG'], 'Invalid action'],
    [['--action=delete', '--key= , '], 'No variable keys given'],
  ])('refuses %j before sending anything', async (flags, message) => {
    const run = await runCloud(['environment:variables', 'env-1', ...flags, '--force'], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/variables': one(ENVIRONMENT),
      'POST /environments/{environment}/variables/delete': one(ENVIRONMENT),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain(message)
    expect(run.to('POST /environments/{environment}/variables')).toEqual([])
    expect(run.to('POST /environments/{environment}/variables/delete')).toEqual([])
  })
})

describe('environment:delete', () => {
  it('deletes once --force is given', async () => {
    const run = await runCloud(['environment:delete', 'env-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /environments/{environment}': { status: 204 },
    })

    succeeded(run)
    expect(run.to('DELETE /environments/{environment}')).toHaveLength(1)
    expect(run.payload).toEqual({ message: 'Environment deleted.' })
  })
})

const STARTED = res(
  'deployments',
  'depl-1',
  { status: 'pending', branch_name: 'main', php_major_version: '8.4' },
  { environment: rel('environments', 'env-1') },
)

describe('environment:start', () => {
  it('starts the environment and emits the deployment it triggered', async () => {
    const run = await runCloud(['environment:start', 'env-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/start': one(STARTED),
      'GET /deployments/{deployment}': one(STARTED, [environment()]),
    })

    succeeded(run)
    expect(run.to('POST /environments/{environment}/start')[0]?.body).toEqual({})
    expect(run.payload).toMatchObject({
      id: 'depl-1',
      status: 'pending',
      environment: { id: 'env-1', name: 'production' },
    })
  })

  it('sends redeploy only when asked', async () => {
    const run = await runCloud(['environment:start', 'env-1', '--redeploy'], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/start': one(STARTED),
      'GET /deployments/{deployment}': one(STARTED, [environment()]),
    })

    succeeded(run)
    expect(run.to('POST /environments/{environment}/start')[0]?.body).toEqual({ redeploy: true })
  })

  it('waits out a queued deployment and emits the one Cloud starts', async () => {
    const run = await runCloud(['environment:start', 'env-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/start': {
        status: 202,
        body: one(
          res(
            'queuedDeployments',
            'qdepl-1',
            { status: 'pending', commit_hash: 'abc123', commit_message: 'Ship it' },
            { deployment: { data: null } },
          ),
        ),
      },
      'GET /queued-deployments/{queuedDeployment}': one(
        res(
          'queuedDeployments',
          'qdepl-1',
          { status: 'promoted', commit_hash: 'abc123', commit_message: 'Ship it' },
          { deployment: rel('deployments', 'depl-1') },
        ),
      ),
      'GET /deployments/{deployment}': one(STARTED, [environment()]),
    })

    succeeded(run)
    expect(run.to('GET /queued-deployments/{queuedDeployment}')[0]?.path).toBe(
      '/queued-deployments/qdepl-1',
    )
    expect(run.to('GET /deployments/{deployment}')[0]?.path).toBe('/deployments/depl-1')
    expect(run.payload).toMatchObject({ id: 'depl-1', status: 'pending' })
  })

  it('fails when the queued deployment never starts', async () => {
    const run = await runCloud(['environment:start', 'env-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/start': {
        status: 202,
        body: one(res('queuedDeployments', 'qdepl-1', { status: 'pending' })),
      },
      'GET /queued-deployments/{queuedDeployment}': one(
        res(
          'queuedDeployments',
          'qdepl-1',
          { status: 'failed', failure_reason: 'The database cluster failed to provision' },
          { deployment: { data: null } },
        ),
      ),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('The database cluster failed to provision')
    expect(run.to('GET /deployments/{deployment}')).toHaveLength(0)
  })

  it('reports why the API refused', async () => {
    const run = await runCloud(['environment:start', 'env-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/start': {
        status: 422,
        body: {
          message: 'The environment is already running.',
          errors: { global: ['The environment is already running.'] },
        },
      },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('The environment is already running.')
  })
})

describe('environment:stop', () => {
  it('refuses without --force when nobody can confirm', async () => {
    const run = await runCloud(['environment:stop', 'env-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/stop': one(ENVIRONMENT),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ code: 'force_required' })
    expect(run.to('POST /environments/{environment}/stop')).toHaveLength(0)
  })

  it('stops the environment and emits it re-fetched', async () => {
    const run = await runCloud(['environment:stop', 'env-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/stop': one(ENVIRONMENT),
    })

    succeeded(run)
    expect(run.to('POST /environments/{environment}/stop')).toHaveLength(1)
    expect(run.payload).toMatchObject({ id: 'env-1', cacheId: 'cache-1' })
  })
})

describe('environment:purge-edge-cache', () => {
  it('purges everything when no scope is given', async () => {
    const run = await runCloud(['environment:purge-edge-cache', 'env-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/purge-edge-cache': one(ENVIRONMENT),
    })

    succeeded(run)
    expect(run.to('POST /environments/{environment}/purge-edge-cache')[0]?.body).toEqual({})
    expect(run.payload).toMatchObject({ id: 'env-1' })
  })

  it('sends the one scope it was given', async () => {
    const run = await runCloud(['environment:purge-edge-cache', 'env-1', '--prefix=/blog/'], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/purge-edge-cache': one(ENVIRONMENT),
    })

    succeeded(run)
    expect(run.to('POST /environments/{environment}/purge-edge-cache')[0]?.body).toEqual({
      prefix: '/blog/',
    })
  })

  it('treats an empty scope as not given, rather than sending it', async () => {
    const run = await runCloud(['environment:purge-edge-cache', 'env-1', '--path='], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/purge-edge-cache': one(ENVIRONMENT),
    })

    succeeded(run)
    expect(run.to('POST /environments/{environment}/purge-edge-cache')[0]?.body).toEqual({})
  })

  it('refuses two scopes before sending anything', async () => {
    const run = await runCloud(
      ['environment:purge-edge-cache', 'env-1', '--path=/a', '--tag=posts'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/purge-edge-cache': one(ENVIRONMENT),
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ message: 'Pass only one of --path, --prefix, or --tag.' })
    expect(run.to('POST /environments/{environment}/purge-edge-cache')).toHaveLength(0)
  })

  it('names the field the API rejected', async () => {
    const run = await runCloud(['environment:purge-edge-cache', 'env-1', '--tag=posts'], {
      ...ORGANIZATION,
      ...READ,
      'POST /environments/{environment}/purge-edge-cache': {
        status: 422,
        body: {
          message: 'Purging by cache tag requires the environment to use a dedicated edge network.',
          errors: {
            tag: ['Purging by cache tag requires the environment to use a dedicated edge network.'],
          },
        },
      },
    })

    expect(run.exitCode).toBe(5)
    expect(run.stderr).toContain('dedicated edge network')
  })
})

describe('environment:vanity-domain', () => {
  const routes = {
    ...ORGANIZATION,
    ...READ,
    'PUT /environments/{environment}/vanity-domain': one(ENVIRONMENT),
  }

  it('sends the first label only', async () => {
    const run = await runCloud(
      ['environment:vanity-domain', 'env-1', '--name=my-store', '--force'],
      routes,
    )

    succeeded(run)
    expect(run.to('PUT /environments/{environment}/vanity-domain')[0]?.body).toEqual({
      name: 'my-store',
    })
    expect(run.payload).toMatchObject({ id: 'env-1' })
  })

  it('cuts a whole domain back to the label the API takes', async () => {
    const run = await runCloud(
      ['environment:vanity-domain', 'env-1', '--name=my-store.laravel.cloud', '--force'],
      routes,
    )

    succeeded(run)
    expect(run.to('PUT /environments/{environment}/vanity-domain')[0]?.body).toEqual({
      name: 'my-store',
    })
  })

  it('waits out a queued deployment before watching the one Cloud starts', async () => {
    const run = await runCloud(
      ['environment:vanity-domain', 'env-1', '--name=my-store', '--deploy', '--force'],
      {
        ...routes,
        'POST /environments/{environment}/deployments': {
          status: 202,
          body: one(
            res(
              'queuedDeployments',
              'qdepl-1',
              { status: 'pending', commit_hash: 'abc123', commit_message: 'Ship it' },
              { deployment: { data: null } },
            ),
          ),
        },
        'GET /queued-deployments/{queuedDeployment}': one(
          res(
            'queuedDeployments',
            'qdepl-1',
            { status: 'promoted', commit_hash: 'abc123', commit_message: 'Ship it' },
            { deployment: rel('deployments', 'depl-1') },
          ),
        ),
        'GET /deployments/{deployment}': one(
          res(
            'deployments',
            'depl-1',
            { status: 'deployment.succeeded', finished_at: '2026-01-02T03:06:12.000000Z' },
            { environment: rel('environments', 'env-1') },
          ),
        ),
      },
    )

    succeeded(run)
    expect(run.to('GET /queued-deployments/{queuedDeployment}')).toHaveLength(1)
    expect(run.to('GET /deployments/{deployment}')[0]?.path).toBe('/deployments/depl-1')
  })

  it('needs --name when nobody can be asked', async () => {
    const run = await runCloud(['environment:vanity-domain', 'env-1', '--force'], routes)

    expect(run.exitCode).not.toBe(0)
    expect(run.to('PUT /environments/{environment}/vanity-domain')).toHaveLength(0)
  })

  it('passes the rate limit through', async () => {
    const run = await runCloud(
      ['environment:vanity-domain', 'env-1', '--name=my-store', '--force'],
      {
        ...routes,
        'PUT /environments/{environment}/vanity-domain': {
          status: 429,
          body: { message: 'The vanity domain may only be updated once every 30 minutes.' },
        },
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('once every 30 minutes')
  })

  it('says how long the rate limit has left', async () => {
    const run = await runCloud(
      ['environment:vanity-domain', 'env-1', '--name=my-store', '--force'],
      {
        ...routes,
        'PUT /environments/{environment}/vanity-domain': {
          status: 429,
          body: { message: 'Too Many Attempts.' },
          headers: { 'Retry-After': '1500' },
        },
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('Try again in 25 minutes.')
  })

  it('refuses without --force when nobody can confirm', async () => {
    const run = await runCloud(['environment:vanity-domain', 'env-1', '--name=my-store'], routes)

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ code: 'force_required' })
    expect(run.to('PUT /environments/{environment}/vanity-domain')).toHaveLength(0)
  })

  it('changes nothing when the name is already the one in use', async () => {
    const run = await runCloud(
      ['environment:vanity-domain', 'env-1', '--name=store-production'],
      routes,
    )

    succeeded(run)
    expect(run.to('PUT /environments/{environment}/vanity-domain')).toHaveLength(0)
    expect(run.payload).toMatchObject({ id: 'env-1' })
  })

  it('warns that the domain waits for a deploy when not told to deploy', async () => {
    const run = await runCloud(
      ['environment:vanity-domain', 'env-1', '--name=my-store', '--force'],
      routes,
    )

    succeeded(run)
    expect(run.stderr).toContain('--deploy')
    expect(run.to('POST /environments/{environment}/deployments')).toHaveLength(0)
  })

  it('deploys afterwards with --deploy', async () => {
    const deployed = res('deployments', 'depl-1', { status: 'deployment.succeeded' })

    const run = await runCloud(
      ['environment:vanity-domain', 'env-1', '--name=my-store', '--deploy', '--force'],
      {
        ...routes,
        'POST /environments/{environment}/deployments': one(deployed),
        'GET /deployments/{deployment}': one(deployed),
      },
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/deployments')[0]?.path).toBe(
      '/environments/env-1/deployments',
    )
    expect(run.payload).toMatchObject({ id: 'env-1' })
  })

  it('fails with the reason when the deployment afterwards fails', async () => {
    const failed = res('deployments', 'depl-1', {
      status: 'deployment.failed',
      failure_reason: 'Build step exited 1',
    })

    const run = await runCloud(
      ['environment:vanity-domain', 'env-1', '--name=my-store', '--deploy', '--force'],
      {
        ...routes,
        'POST /environments/{environment}/deployments': one(failed),
        'GET /deployments/{deployment}': one(failed),
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Deployment failed: Build step exited 1')
  })

  it('reports any other refusal as the API words it, not as the rate limit', async () => {
    const run = await runCloud(
      ['environment:vanity-domain', 'env-1', '--name=my-store', '--force'],
      {
        ...routes,
        'PUT /environments/{environment}/vanity-domain': {
          status: 422,
          body: {
            message: 'The name has already been taken.',
            errors: { name: ['The name has already been taken.'] },
          },
        },
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('already been taken')
    expect(run.stderr).not.toContain('30 minutes')
  })
})

describe('environment:metrics', () => {
  const METRICS = {
    data: {
      cpu_usage: {
        labels: ['web'],
        average: [0.23],
        min: 0,
        max: 1,
        data: [
          { x: '2026-09-23T00:00:00Z', y: [0.2] },
          { x: '2026-09-23T00:20:00Z', y: [0.26] },
        ],
      },
      memory_usage: {
        labels: ['web'],
        average: [0.5],
        data: [{ x: '2026-09-23T00:00:00Z', y: [0.5] }],
      },
      // What Cloud sends in place of a metric it could not read.
      http_response_count: { error: true },
      replica_count: { labels: ['web'], average: [2], data: [] },
      web_workers_count: { labels: ['Active'], average: [4], data: [] },
    },
    meta: { period: '24h', available_periods: ['6h', '24h', '3d', '7d', '30d'] },
  }

  it('emits each metric, with one Cloud could not read as null', async () => {
    const run = await runCloud(['environment:metrics', 'env-1', '--period=24h'], {
      ...ORGANIZATION,
      ...READ,
      'GET /environments/{environment}/metrics': METRICS,
    })

    succeeded(run)
    expect(run.to('GET /environments/{environment}/metrics')[0]?.query.get('period')).toBe('24h')
    expect(run.payload).toEqual({
      period: '24h',
      availablePeriods: ['6h', '24h', '3d', '7d', '30d'],
      cpuUsage: {
        labels: ['web'],
        average: [0.23],
        data: [
          { x: '2026-09-23T00:00:00Z', y: [0.2] },
          { x: '2026-09-23T00:20:00Z', y: [0.26] },
        ],
      },
      memoryUsage: {
        labels: ['web'],
        average: [0.5],
        data: [{ x: '2026-09-23T00:00:00Z', y: [0.5] }],
      },
      httpResponseCount: null,
      replicaCount: { labels: ['web'], average: [2], data: [] },
      webWorkersCount: { labels: ['Active'], average: [4], data: [] },
    })
  })

  it('leaves the period to Cloud when none is given', async () => {
    const run = await runCloud(['environment:metrics', 'env-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /environments/{environment}/metrics': METRICS,
    })

    succeeded(run)
    expect(run.to('GET /environments/{environment}/metrics')[0]?.query.has('period')).toBe(false)
  })

  it('refuses a period it does not know before asking', async () => {
    const run = await runCloud(['environment:metrics', 'env-1', '--period=1y'], {
      ...ORGANIZATION,
      ...READ,
      'GET /environments/{environment}/metrics': METRICS,
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ message: expect.stringContaining('Unknown period [1y]') })
    expect(run.to('GET /environments/{environment}/metrics')).toHaveLength(0)
  })
})

describe('environment:primary-domain', () => {
  const domain = (id: string, name: string) =>
    res(
      'domains',
      id,
      {
        name,
        type: 'root',
        hostname_status: 'verified',
        ssl_status: 'verified',
        origin_status: 'verified',
        stage: 'origin',
        redirect: null,
        dns_records: {},
      },
      { environment: rel('environments', 'env-1') },
    )

  const DOMAINS = [domain('domain-1', 'example.com'), domain('domain-2', 'shop.example.com')]

  const withPrimary = (id: string | null) =>
    res('environments', 'env-1', ENVIRONMENT.attributes, {
      ...ENVIRONMENT.relationships,
      primaryDomain: id === null ? { data: null } : rel('domains', id),
    })

  const routes = (primary: string | null) => ({
    ...ORGANIZATION,
    ...READ,
    'GET /environments/{environment}': one(withPrimary(primary), [application()]),
    'GET /environments/{environment}/domains': many(DOMAINS),
    'GET /domains/{domain}': one(DOMAINS[0]!),
    'PUT /environments/{environment}/primary-domain': one(withPrimary('domain-2')),
    'DELETE /environments/{environment}/primary-domain': { status: 204 },
  })

  it('sends the domain id when given a name', async () => {
    const run = await runCloud(
      ['environment:primary-domain', 'env-1', '--domain=shop.example.com'],
      routes(null),
    )

    succeeded(run)
    expect(run.to('PUT /environments/{environment}/primary-domain')[0]?.body).toEqual({
      domain_id: 'domain-2',
    })
    expect(run.payload).toMatchObject({ id: 'env-1' })
  })

  it('takes a domain id', async () => {
    const run = await runCloud(
      ['environment:primary-domain', 'env-1', '--domain=domain-1'],
      routes(null),
    )

    succeeded(run)
    expect(run.to('PUT /environments/{environment}/primary-domain')[0]?.body).toEqual({
      domain_id: 'domain-1',
    })
  })

  it('sends nothing when the domain is already primary', async () => {
    const run = await runCloud(
      ['environment:primary-domain', 'env-1', '--domain=domain-1'],
      routes('domain-1'),
    )

    succeeded(run)
    expect(run.to('PUT /environments/{environment}/primary-domain')).toHaveLength(0)
    expect(run.payload).toMatchObject({ id: 'env-1', primaryDomainId: 'domain-1' })
  })

  it('clears the primary domain', async () => {
    const run = await runCloud(
      ['environment:primary-domain', 'env-1', '--clear'],
      routes('domain-1'),
    )

    succeeded(run)
    expect(run.to('DELETE /environments/{environment}/primary-domain')).toHaveLength(1)
    expect(run.to('PUT /environments/{environment}/primary-domain')).toHaveLength(0)
  })

  it('sends nothing to clear when there is no primary domain', async () => {
    const run = await runCloud(['environment:primary-domain', 'env-1', '--clear'], routes(null))

    succeeded(run)
    expect(run.to('DELETE /environments/{environment}/primary-domain')).toHaveLength(0)
  })

  it('needs a domain or --clear when nobody can be asked', async () => {
    const run = await runCloud(['environment:primary-domain', 'env-1'], routes(null))

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('Provide a domain with')
    expect(run.error?.code).toBe('invalid_usage')
    expect(run.requests.filter((request) => request.method !== 'GET')).toHaveLength(0)
  })

  it('refuses --domain with --clear', async () => {
    const run = await runCloud(
      ['environment:primary-domain', 'env-1', '--domain=domain-1', '--clear'],
      routes('domain-1'),
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.requests.filter((request) => request.method !== 'GET')).toHaveLength(0)
  })
})

describe('environment:update --bucket-keys', () => {
  const withBuckets = res('environments', 'env-1', ENVIRONMENT.attributes, {
    ...ENVIRONMENT.relationships,
    buckets: rels('buckets', ['fls-1']),
    bucketKeys: rels('filesystemKeys', ['flsk-1']),
  })
  const ATTACHED = {
    ...ORGANIZATION,
    ...READ,
    'GET /environments/{environment}': one(withBuckets, [application()]),
    'PATCH /environments/{environment}': one(withBuckets),
  }
  const NONE = { ...ORGANIZATION, ...READ, 'PATCH /environments/{environment}': one(ENVIRONMENT) }

  it('sends each entry as a filesystem key, with at most one default disk', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--bucket-keys=flsk-1:local:default, flsk-2:public'],
      NONE,
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      filesystem_keys: [
        { id: 'flsk-1', disk: 'local', is_default_disk: true },
        { id: 'flsk-2', disk: 'public', is_default_disk: false },
      ],
    })
  })

  it('reports the attached buckets, which is how it knows whether any would be replaced', async () => {
    const run = await runCloud(['environment:get', 'env-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /environments/{environment}': one(withBuckets, [application()]),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ bucketIds: ['fls-1'], bucketKeyIds: ['flsk-1'] })
  })

  it('needs --force to replace buckets already attached', async () => {
    const refused = await runCloud(
      ['environment:update', 'env-1', '--bucket-keys=flsk-2:public'],
      ATTACHED,
    )

    expect(refused.exitCode).not.toBe(0)
    expect(refused.error?.code).toBe('force_required')
    expect(refused.to('PATCH /environments/{environment}')).toHaveLength(0)

    const forced = await runCloud(
      ['environment:update', 'env-1', '--bucket-keys=', '--force'],
      ATTACHED,
    )

    succeeded(forced)
    expect(forced.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      filesystem_keys: [],
    })
  })

  it.each([
    ['flsk-1', 'Invalid bucket key entry'],
    ['flsk-1:local:primary', 'Invalid bucket key entry'],
    [':local', 'Invalid bucket key entry'],
    ['flsk-1:a:b:c', 'Invalid bucket key entry'],
    ['flsk-1:my/disk', 'Invalid disk name'],
    ['flsk-1:local:default,flsk-2:public:default', 'Only one bucket can be the default disk'],
  ])('refuses %s before sending anything', async (value, message) => {
    const run = await runCloud(['environment:update', 'env-1', `--bucket-keys=${value}`], NONE)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain(message)
    expect(run.error?.code).toBe('invalid_usage')
    expect(run.to('PATCH /environments/{environment}')).toHaveLength(0)
  })
})
