/**
 * Runs the built CLI the way an install does: `bin/run.js`, `dist`, and command ids read from
 * `oclif.manifest.json`.
 *
 * The tests run `src` and never load the manifest, so a bundling mistake or a manifest that has
 * lost a command would pass every one of them and ship.
 */
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const { COMMANDS } = await import('../dist/index.js')
const manifest = JSON.parse(readFileSync('oclif.manifest.json', 'utf8'))

const built = Object.keys(COMMANDS).sort()
const listed = Object.keys(manifest.commands).sort()
const unlisted = built.filter((id) => !listed.includes(id))
const unbuilt = listed.filter((id) => !built.includes(id))

if (unlisted.length > 0 || unbuilt.length > 0) {
  console.error('oclif.manifest.json and dist disagree about the commands.')

  for (const id of unlisted) {
    console.error(`  in dist, not the manifest: ${id}`)
  }

  for (const id of unbuilt) {
    console.error(`  in the manifest, not dist: ${id}`)
  }

  process.exit(1)
}

const routes = {
  '/api/meta/organization': {
    data: { id: 'org-1', type: 'organizations', attributes: { name: 'Laravel', slug: 'laravel' } },
  },
  '/api/caches': {
    data: [{ id: 'cache-1', type: 'caches', attributes: { name: 'sessions' } }],
  },
}

const server = createServer((request, response) => {
  const body = routes[new URL(request.url, 'http://stub').pathname]

  response.writeHead(body === undefined ? 404 : 200, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body ?? { message: 'Not found.' }))
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

const home = mkdtempSync(join(tmpdir(), 'cloud-check-dist-'))

try {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['bin/run.js', 'cache:list', '--json'],
    {
      env: {
        PATH: process.env.PATH,
        HOME: home,
        CLOUD_BASE_URL: `http://127.0.0.1:${server.address().port}`,
        LARAVEL_CLOUD_TOKEN: 'check-dist',
        CLOUD_SKIP_NEW_VERSION_CHECK: 'true',
      },
    },
  )

  const caches = JSON.parse(stdout)

  if (caches[0]?.id !== 'cache-1') {
    console.error(`The built CLI ran \`cache:list\` but emitted: ${stdout}`)
    process.exit(1)
  }
} catch (error) {
  console.error('The built CLI could not run `cache:list`.')
  console.error(error.stderr || error.message)
  process.exit(1)
} finally {
  server.close()
  rmSync(home, { recursive: true, force: true })
}

console.log(`The built CLI runs, and its manifest lists all ${built.length} commands.`)
