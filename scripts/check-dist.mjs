/**
 * Runs the built CLI the way an install does: `bin/run.js`, `dist`, and command ids read from
 * `oclif.manifest.json`.
 *
 * The tests run `src` and never load the manifest, so a bundling mistake or a manifest that has
 * lost a command would pass every one of them and ship. The same goes for the init hook, which
 * renames the CLI under `LARAVEL_CLI` by rewriting the manifest's help text.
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

// The Laravel CLI reads `--version`'s last word, and oclif loads the init hook before printing
// it, so the hook's entry must load nothing else: one import would bring every command back.
const HOOK = 'dist/laravel-cli.js'
const hookImports = [
  ...readFileSync(HOOK, 'utf8').matchAll(
    /^(?:import|export)\s+(?:[^'"]*?\s+from\s+)?["'][^"']+["']/gm,
  ),
]

if (hookImports.length > 0) {
  console.error(`${HOOK} imports other modules, which \`--version\` would then load.`)
  process.exit(1)
}

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const laravelCli = (args) =>
  promisify(execFile)(process.execPath, ['bin/run.js', ...args], {
    env: { PATH: process.env.PATH, HOME: tmpdir(), LARAVEL_CLI: '/usr/local/bin/laravel' },
  }).then(({ stdout }) => stdout)

const reported = (await laravelCli(['--version'])).trim()

if (reported !== `Laravel Cloud ${version}`) {
  console.error(`Under \`LARAVEL_CLI\`, \`--version\` printed \`${reported}\`.`)
  process.exit(1)
}

// An alias shares its command's flags, so this also catches a description renamed twice. Help
// wraps to the terminal, so compare with the whitespace folded.
const help = (await laravelCli(['app:create', '--help'])).replaceAll(/\s+/g, ' ')

if (
  !help.includes('$ laravel cloud app:create') ||
  !help.includes('(see laravel cloud region:list)') ||
  help.includes('laravel laravel')
) {
  console.error('Under `LARAVEL_CLI`, `app:create --help` does not name `laravel cloud` once:')
  console.error(help)
  process.exit(1)
}

console.log(`The built CLI runs, and its manifest lists all ${built.length} commands.`)
