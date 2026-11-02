import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { neededPackage } from '../../src/core/composer.js'

const QUEUE = { laravel: ['aws/aws-sdk-php'], symfony: ['laravel/laravel-cloud-symfony'] }

function checkout(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'cloud-composer-'))

  for (const [name, contents] of Object.entries(files)) {
    writeFileSync(join(root, name), contents)
  }

  return root
}

const composer = (require: Record<string, string>): Record<string, string> => ({
  'composer.json': JSON.stringify({ require }),
})

describe('neededPackage', () => {
  it('names the package for the framework it finds', async () => {
    expect(await neededPackage(QUEUE, checkout(composer({ 'laravel/framework': '^12' })))).toBe(
      'aws/aws-sdk-php',
    )
    expect(
      await neededPackage(QUEUE, checkout(composer({ 'symfony/framework-bundle': '^7' }))),
    ).toBe('laravel/laravel-cloud-symfony')
  })

  it('accepts any package in the list', async () => {
    const root = checkout(composer({ 'laravel/framework': '^12', 'resend/resend-php': '^1' }))

    expect(
      await neededPackage({ laravel: ['resend/resend-laravel', 'resend/resend-php'] }, root),
    ).toBeNull()
  })

  it('needs nothing on a framework without an entry, or with no framework at all', async () => {
    expect(await neededPackage(QUEUE, checkout({ Gemfile: "gem 'rails'\n" }))).toBeNull()
    expect(await neededPackage(QUEUE, checkout({ 'package.json': '{}' }))).toBeNull()
    expect(await neededPackage(QUEUE, checkout(composer({ 'slim/slim': '^4' })))).toBeNull()
  })
})
