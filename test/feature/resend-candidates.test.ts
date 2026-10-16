import { describe, expect, it } from 'vite-plus/test'
import { application, environment, many, one, ORGANIZATION, rel, res } from '../helpers/fixtures.js'
import { runCloud } from '../helpers/run-cloud.js'

/**
 * Apart from `resend.test.ts` because the application list is memoized per process
 * (`everyApplication` in `resolvers.ts`), and these need an application whose every environment
 * has Resend attached.
 */

const RESEND = {
  from_address: 'hello@example.com',
  from_name: 'Store',
  key_name: 'laravel-cloud-env-1',
}

const attached = (id: string, name: string) =>
  res(
    'environments',
    id,
    { ...environment({ name }).attributes, resend: RESEND },
    { application: rel('applications', 'app-1') },
  )

const ENVIRONMENTS = [attached('env-1', 'production'), attached('env-2', 'staging')]

const APPLICATION = res('applications', 'app-1', application().attributes, {
  environments: { data: ENVIRONMENTS.map(({ type, id }) => ({ type, id })) },
})

const ROUTES = {
  ...ORGANIZATION,
  'GET /applications': many([APPLICATION], ENVIRONMENTS),
  'GET /applications/{application}': one(APPLICATION, ENVIRONMENTS),
  'DELETE /environments/{environment}/resend': { status: 204 },
}

describe('choosing an environment for Resend', () => {
  it('names the candidates when more than one could be meant', async () => {
    const run = await runCloud(['resend:detach', '--force'], ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Provide an environment ID or name: production, staging.')
    expect(run.to('DELETE /environments/{environment}/resend')).toHaveLength(0)
  })

  it('fails when every environment already has Resend', async () => {
    const run = await runCloud(['resend:attach', '--from-address=team@example.com'], ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toBe('Every environment in Store already has Resend attached.')
  })
})
