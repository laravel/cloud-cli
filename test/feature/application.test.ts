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

/**
 * The application surface: what `--json` promises, and what a write puts on the wire.
 */

const APPLICATION = application({
  repository: { full_name: 'laravel/store', default_branch: 'main' },
  source_control_provider_type: 'github',
  slack_channel: '#deploys',
  root_directory: 'apps/web',
  framework: 'laravel',
  language: 'php',
  notes: null,
})

const WITH_RELATIONS = res('applications', 'app-1', APPLICATION.attributes, {
  organization: rel('organizations', 'org-1'),
  environments: rels('environments', ['env-1']),
  defaultEnvironment: rel('environments', 'env-1'),
})

const READ = {
  'GET /applications': many([WITH_RELATIONS], [organization()]),
  'GET /applications/{application}': one(WITH_RELATIONS, [organization()]),
}

describe('application:list', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['application:list'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.unmatched).toEqual([])
    expect(run.payload).toMatchObject([
      {
        id: 'app-1',
        name: 'Store',
        slug: 'store',
        region: 'us-east-2',
        repositoryFullName: 'laravel/store',
        repositoryBranch: 'main',
        sourceControlProviderType: 'github',
        slackChannel: '#deploys',
        rootDirectory: 'apps/web',
        framework: 'laravel',
        language: 'php',
        notes: null,
        organizationId: 'org-1',
        defaultEnvironmentId: 'env-1',
        environmentIds: ['env-1'],
      },
    ])
  })

  it('asks for the relationships the model reads', async () => {
    // A resource fetched without `?include=` carries no `relationships` key at all, so an id the
    // model declares and the fetch never asks for is permanently null and nothing says so.
    const run = await runCloud(['application:list'], { ...ORGANIZATION, ...READ })

    expect(run.to('GET /applications')[0]?.query.get('include')).toBe('organization,environments')
  })

  it('narrows to --fields, and ignores a field it does not know', async () => {
    const run = await runCloud(['application:list', '--fields=name,organization.slug,nonsense'], {
      ...ORGANIZATION,
      ...READ,
    })

    expect(run.payload).toEqual([{ name: 'Store', organization: { slug: 'laravel' } }])
  })
})

describe('application:get', () => {
  it('emits one application, not a list', async () => {
    const run = await runCloud(['application:get', 'app-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({ id: 'app-1', name: 'Store' })
  })

  it('publishes the source control provider, and null without a repository', async () => {
    const run = await runCloud(['application:get', 'app-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({ sourceControlProviderType: 'github' })

    const bare = res('applications', 'app-1', {
      ...APPLICATION.attributes,
      repository: null,
      source_control_provider_type: null,
    })

    const unlinked = await runCloud(['application:get', 'app-1'], {
      ...ORGANIZATION,
      'GET /applications/{application}': one(bare, [organization()]),
    })

    succeeded(unlinked)
    expect(unlinked.payload).toMatchObject({ sourceControlProviderType: null })
  })

  it('publishes the avatar, notes and creation time the API sends', async () => {
    const annotated = res(
      'applications',
      'app-1',
      {
        ...APPLICATION.attributes,
        avatar_url: 'https://cdn.laravel.cloud/avatars/store.png',
        notes: 'The storefront.',
      },
      WITH_RELATIONS.relationships,
    )

    const run = await runCloud(['application:get', 'app-1'], {
      ...ORGANIZATION,
      'GET /applications/{application}': one(annotated, [organization()]),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({
      avatarUrl: 'https://cdn.laravel.cloud/avatars/store.png',
      notes: 'The storefront.',
      createdAt: '2026-01-02T03:04:05.000000Z',
    })
  })

  it('masks its environments’ variables unless asked to show them', async () => {
    const routes = {
      ...ORGANIZATION,
      'GET /applications/{application}': one(WITH_RELATIONS, [
        organization(),
        environment({ environment_variables: [{ key: 'APP_KEY', value: 'base64:secret' }] }),
      ]),
    }

    const masked = await runCloud(['application:get', 'app-1'], routes)
    const shown = await runCloud(['application:get', 'app-1', '--show-sensitive'], routes)

    succeeded(masked)
    succeeded(shown)
    expect(masked.payload).toMatchObject({
      environments: [{ id: 'env-1', environmentVariables: [{ key: 'APP_KEY', value: '*****' }] }],
    })
    expect(shown.payload).toMatchObject({
      environments: [
        { id: 'env-1', environmentVariables: [{ key: 'APP_KEY', value: 'base64:secret' }] },
      ],
    })
  })

  it('exits non-zero and names the failure when the application is unknown', async () => {
    const run = await runCloud(['application:get', 'app-nope'], {
      ...ORGANIZATION,
      'GET /applications/{application}': { status: 404, body: { message: 'Not found' } },
      'GET /applications': many([]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.code).toBe('resource_not_found')
  })
})

describe('application:create', () => {
  it('sends the body the API takes, with the flags mapped onto its field names', async () => {
    const run = await runCloud(
      [
        'application:create',
        '--name=Store',
        '--repository=laravel/store',
        '--region=us-east-2',
        '--source-provider=github',
        '--root-directory=apps/web/',
      ],
      {
        ...ORGANIZATION,
        'GET /meta/regions': { data: [{ name: 'us-east-2', label: 'Ohio' }] },
        'POST /applications': one(WITH_RELATIONS, [organization()]),
        ...READ,
      },
    )

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toEqual({
      name: 'Store',
      repository: 'laravel/store',
      region: 'us-east-2',
      source_control_provider_type: 'github',
      root_directory: 'apps/web',
    })
    expect(run.payload).toMatchObject({ id: 'app-1', name: 'Store', slug: 'store' })
  })

  it.each([
    ['apps/web//', { root_directory: 'apps/web' }],
    ['/', {}],
  ])('trims the trailing slashes off --root-directory=%s', async (flag, sent) => {
    const run = await runCloud(
      [
        'application:create',
        '--name=Store',
        '--repository=laravel/store',
        '--region=us-east-2',
        '--source-provider=github',
        `--root-directory=${flag}`,
      ],
      {
        ...ORGANIZATION,
        'GET /meta/regions': { data: [{ name: 'us-east-2', label: 'Ohio' }] },
        'POST /applications': one(WITH_RELATIONS, [organization()]),
        ...READ,
      },
    )

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toEqual({
      name: 'Store',
      repository: 'laravel/store',
      region: 'us-east-2',
      source_control_provider_type: 'github',
      ...sent,
    })
  })

  it('takes the repository and its provider from the origin remote when not told', async () => {
    const run = await runCloud(
      ['application:create', '--name=Store', '--region=us-east-2'],
      {
        ...ORGANIZATION,
        'GET /meta/regions': { data: [{ name: 'us-east-2', label: 'Ohio' }] },
        'POST /applications': one(WITH_RELATIONS, [organization()]),
        ...READ,
      },
      { repo: 'laravel/store' },
    )

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toEqual({
      name: 'Store',
      repository: 'laravel/store',
      region: 'us-east-2',
      source_control_provider_type: 'github',
    })
  })

  it('refuses an unknown source provider before creating anything', async () => {
    const run = await runCloud(
      [
        'application:create',
        '--name=Store',
        '--repository=laravel/store',
        '--region=us-east-2',
        '--source-provider=svn',
      ],
      {
        ...ORGANIZATION,
        'GET /meta/regions': { data: [{ name: 'us-east-2', label: 'Ohio' }] },
        'POST /applications': one(WITH_RELATIONS, [organization()]),
        ...READ,
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Unknown source provider [svn]')
    expect(run.to('POST /applications')).toHaveLength(0)
  })

  it('sends the build command and dedicated cluster', async () => {
    const run = await runCloud(
      [
        'application:create',
        '--name=Store',
        '--repository=laravel/store',
        '--region=us-east-2',
        '--source-provider=github',
        '--build-command=npm run build',
        '--cluster=cluster-1',
      ],
      {
        ...ORGANIZATION,
        'GET /meta/regions': { data: [{ name: 'us-east-2', label: 'Ohio' }] },
        'POST /applications': one(WITH_RELATIONS, [organization()]),
        ...READ,
      },
    )

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toMatchObject({
      build_command: 'npm run build',
      cluster_id: 'cluster-1',
    })
  })

  it('sends the entrypoint Cloud cannot detect', async () => {
    const run = await runCloud(
      [
        'application:create',
        '--name=Store',
        '--repository=laravel/store',
        '--region=us-east-2',
        '--source-provider=github',
        '--entrypoint=./cmd/server',
      ],
      {
        ...ORGANIZATION,
        'GET /meta/regions': { data: [{ name: 'us-east-2', label: 'Ohio' }] },
        'POST /applications': one(WITH_RELATIONS, [organization()]),
        ...READ,
      },
    )

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toMatchObject({
      entrypoint: './cmd/server',
    })
  })

  it('takes every provider the API names, GitHub Enterprise included', async () => {
    const run = await runCloud(
      [
        'application:create',
        '--name=Store',
        '--repository=laravel/store',
        '--region=us-east-2',
        '--source-provider=github_enterprise',
      ],
      {
        ...ORGANIZATION,
        'GET /meta/regions': { data: [{ name: 'us-east-2', label: 'Ohio' }] },
        'POST /applications': one(WITH_RELATIONS, [organization()]),
        ...READ,
      },
    )

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toMatchObject({
      source_control_provider_type: 'github_enterprise',
    })
  })

  it('omits root_directory rather than sending an empty one', async () => {
    const run = await runCloud(
      [
        'application:create',
        '--name=Store',
        '--repository=laravel/store',
        '--region=us-east-2',
        '--source-provider=github',
      ],
      {
        ...ORGANIZATION,
        'GET /meta/regions': { data: [{ name: 'us-east-2', label: 'Ohio' }] },
        'POST /applications': one(WITH_RELATIONS, [organization()]),
        ...READ,
      },
    )

    expect(run.to('POST /applications')[0]?.body).not.toHaveProperty('root_directory')
  })

  it('reports the API’s rejection with the fields it named, and exits 5', async () => {
    const run = await runCloud(
      [
        'application:create',
        '--name=x',
        '--repository=laravel/store',
        '--region=us-east-2',
        '--source-provider=github',
      ],
      {
        ...ORGANIZATION,
        'GET /meta/regions': { data: [{ name: 'us-east-2', label: 'Ohio' }] },
        'POST /applications': {
          status: 422,
          body: {
            message: 'The name must be at least 3 characters.',
            errors: { name: ['too short'] },
          },
        },
      },
    )

    expect(run.exitCode).toBe(5)
    expect(run.error?.message).toBe('Name: too short')
  })

  const existing = (id: string, region: string, createdAt: string) =>
    res('applications', id, { name: id, slug: id, region, created_at: createdAt })

  it.each([
    [
      'the region most applications use',
      [
        existing('app-1', 'us-east-2', '2025-01-01T00:00:00.000000Z'),
        existing('app-2', 'us-east-2', '2025-02-01T00:00:00.000000Z'),
        existing('app-3', 'eu-west-1', '2025-03-01T00:00:00.000000Z'),
      ],
      'us-east-2',
    ],
    [
      'the newest application’s region on a tie',
      [
        existing('app-1', 'us-east-2', '2025-01-01T00:00:00.000000Z'),
        existing('app-2', 'eu-west-1', '2025-02-01T00:00:00.000000Z'),
        existing('app-3', 'us-east-2', '2025-03-01T00:00:00.000000Z'),
        existing('app-4', 'eu-west-1', '2025-04-01T00:00:00.000000Z'),
      ],
      'eu-west-1',
    ],
    [
      'the newest application’s region on a tie, whatever order the API lists them in',
      [
        existing('app-3', 'eu-west-1', '2025-03-01T00:00:00.000000Z'),
        existing('app-1', 'us-east-2', '2025-01-01T00:00:00.000000Z'),
        existing('app-4', 'us-east-2', '2025-04-01T00:00:00.000000Z'),
        existing('app-2', 'eu-west-1', '2025-02-01T00:00:00.000000Z'),
      ],
      'us-east-2',
    ],
    ['us-east-2 with no applications', [], 'us-east-2'],
  ])('defaults to %s', async (_, applications, region) => {
    const run = await runCloud(
      [
        'application:create',
        '--name=Store',
        '--repository=laravel/store',
        '--source-provider=github',
      ],
      {
        ...ORGANIZATION,
        'GET /meta/regions': { data: [{ name: 'us-east-2', label: 'Ohio' }] },
        'GET /applications': many(applications),
        'POST /applications': one(WITH_RELATIONS, [organization()]),
        'GET /applications/{application}': one(WITH_RELATIONS, [organization()]),
      },
    )

    succeeded(run)
    expect(run.to('POST /applications')[0]?.body).toMatchObject({ region })
    expect(run.payload).toMatchObject({ id: 'app-1' })
  })
})

describe('application:update', () => {
  it('sends only what the flags named', async () => {
    const run = await runCloud(['application:update', 'app-1', '--name=Shop', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /applications/{application}': one(WITH_RELATIONS, [organization()]),
    })

    succeeded(run)
    expect(run.to('PATCH /applications/{application}')[0]?.path).toBe('/applications/app-1')
    expect(run.to('PATCH /applications/{application}')[0]?.body).toEqual({ name: 'Shop' })
    expect(run.payload).toMatchObject({ id: 'app-1', name: 'Store' })
  })

  it('refuses an unknown source provider before sending anything', async () => {
    const run = await runCloud(
      ['application:update', 'app-1', '--source-provider=svn', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /applications/{application}': one(WITH_RELATIONS, [organization()]),
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Unknown source provider [svn]')
    expect(run.to('PATCH /applications/{application}')).toHaveLength(0)
  })

  it('sends a GitHub Enterprise source provider', async () => {
    const run = await runCloud(
      ['application:update', 'app-1', '--source-provider=github_enterprise', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /applications/{application}': one(WITH_RELATIONS, [organization()]),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /applications/{application}')[0]?.body).toEqual({
      source_control_provider_type: 'github_enterprise',
    })
  })

  it('uploads the avatar as multipart form data, not JSON:API', async () => {
    const run = await runCloud(
      ['application:update', 'app-1', '--avatar=logo.png', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /applications/{application}': one(WITH_RELATIONS, [organization()]),
        'POST /applications/{application}/avatar': one(WITH_RELATIONS, [organization()]),
      },
      { files: { 'logo.png': 'not really a png' } },
    )

    succeeded(run)

    const [upload] = run.to('POST /applications/{application}/avatar')

    expect(upload?.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/)
    expect(upload?.body).toContain('filename="avatar.png"')
    expect(upload?.body).toContain('not really a png')
  })
})

describe('application:delete-avatar', () => {
  it('refuses without --force when nobody can confirm', async () => {
    const run = await runCloud(['application:delete-avatar', 'app-1'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /applications/{application}/avatar': { status: 204 },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ code: 'force_required' })
    expect(run.to('DELETE /applications/{application}/avatar')).toHaveLength(0)
  })

  it('deletes the avatar once --force is given', async () => {
    const run = await runCloud(['application:delete-avatar', 'app-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /applications/{application}/avatar': { status: 204 },
    })

    succeeded(run)
    expect(run.payload).toEqual({ message: 'Avatar deleted.' })
    expect(
      run.to('DELETE /applications/{application}/avatar').map((request) => request.path),
    ).toEqual(['/applications/app-1/avatar'])
  })
})

describe('application:delete', () => {
  it('calls DELETE once --force is given', async () => {
    const run = await runCloud(['application:delete', 'app-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /applications/{application}': { status: 204 },
    })

    succeeded(run)
    expect(run.to('DELETE /applications/{application}').map((request) => request.path)).toEqual([
      '/applications/app-1',
    ])
    expect(run.payload).toEqual({ message: 'Application deleted.' })
  })
})
