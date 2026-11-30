import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { avatarCandidates } from '../../src/core/avatars.js'

function checkout(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'cloud-avatar-'))

  for (const [name, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), contents)
  }

  return root
}

// Windows paths come back with `\`; the expectations are written with `/`.
async function found(root: string): Promise<string[]> {
  return (await avatarCandidates(root)).map((path) => relative(root, path).split(sep).join('/'))
}

const LARAVEL = JSON.stringify({ require: { 'laravel/framework': '^12.0' } })

describe('avatarCandidates', () => {
  it('looks in public/ for Laravel, skipping what cannot be uploaded', async () => {
    const root = checkout({
      'composer.json': LARAVEL,
      'public/favicon.png': 'mine',
      'public/favicon.ico': 'ico',
      'public/favicon.svg': '<svg/>',
    })

    expect(await found(root)).toEqual(['public/favicon.png'])
  })

  it('skips the icon a fresh Laravel app ships with', async () => {
    const root = checkout({ 'composer.json': LARAVEL })

    mkdirSync(join(root, 'public'))
    copyFileSync(
      join(import.meta.dirname, '../../assets/stock-avatars/apple-touch-icon.png'),
      join(root, 'public/apple-touch-icon.png'),
    )

    expect(await found(root)).toEqual([])
  })

  it('looks in the app directory first for Next.js, under either root', async () => {
    const root = checkout({
      'package.json': JSON.stringify({ dependencies: { next: '15.0.0' } }),
      'src/app/icon.png': 'icon',
      'src/app/apple-icon.png': 'apple',
      'public/favicon.png': 'favicon',
    })

    expect(await found(root)).toEqual([
      'src/app/icon.png',
      'src/app/apple-icon.png',
      'public/favicon.png',
    ])
  })

  it('does not read Next.js names outside Next.js', async () => {
    const root = checkout({
      'package.json': JSON.stringify({ dependencies: { express: '^5.0' } }),
      'app/icon.png': 'icon',
      'public/icon.png': 'icon',
    })

    expect(await found(root)).toEqual([])
  })

  it('looks in static/ for Python', async () => {
    const root = checkout({
      'requirements.txt': 'django\n',
      'static/favicon.png': 'django',
      'public/favicon.png': 'not here',
    })

    expect(await found(root)).toEqual(['static/favicon.png'])
  })

  it('looks in static/, public/ and assets/ for Go', async () => {
    const root = checkout({
      'go.mod': 'module example.com/app\n',
      'assets/favicon.jpg': 'jpg',
      'static/favicon.png': 'png',
    })

    expect(await found(root)).toEqual(['static/favicon.png', 'assets/favicon.jpg'])
  })

  it('still looks in public/ when it cannot tell what the project is', async () => {
    expect(await found(checkout({ 'public/favicon.png': 'png' }))).toEqual(['public/favicon.png'])
  })
})
