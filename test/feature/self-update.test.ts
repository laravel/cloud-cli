import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vite-plus/test'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }

const registry = { env: (stub: string) => ({ CLOUD_NPM_REGISTRY: `${stub}/npm` }) }

const latest = (served: string) => ({
  'GET /npm/@laravel/cloud-cli/latest': { name: '@laravel/cloud-cli', version: served },
})

describe('self-update', () => {
  it('does nothing when the registry has nothing newer', async () => {
    const run = await runCloud(['self-update'], latest(version), registry)

    succeeded(run)
    expect(run.to('GET /npm/@laravel/cloud-cli/latest')).toHaveLength(1)
    expect(run.payload).toEqual({
      installer: null,
      previous: version,
      latest: version,
      current: version,
      updated: false,
    })
  })

  it('refuses a copy it cannot tell the installer of, naming how to update by hand', async () => {
    // The tests run from a checkout, which is exactly the install a global upgrade would miss.
    const run = await runCloud(['self-update'], latest('999.0.0'), registry)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('999.0.0')
    expect(run.error?.message).toContain('brew upgrade laravel/cloud-cli/cloud')
    expect(run.error?.message).toContain('npm install --global @laravel/cloud-cli@latest')
  })

  it('never updates itself when the Laravel CLI runs it, naming how to update instead', async () => {
    // The tests run from a checkout, which the Laravel CLI didn't install and no installer owns.
    const run = await runCloud(['self-update'], latest('999.0.0'), {
      env: (stub) => ({ ...registry.env(stub), LARAVEL_CLI: '/usr/local/bin/laravel' }),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toBe(
      'The Laravel CLI runs this copy, so it does not update itself. Update it the way you installed it.',
    )
    expect(run.to('GET /npm/@laravel/cloud-cli/latest')).toHaveLength(0)
  })

  it('fails when the registry does not answer with a version', async () => {
    const run = await runCloud(
      ['self-update'],
      { 'GET /npm/@laravel/cloud-cli/latest': { status: 404, body: { error: 'Not found' } } },
      registry,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('HTTP 404')
  })
})
