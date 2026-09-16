import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Which commands no feature test names.
 *
 * Crude on purpose: it looks for the command id as a string literal anywhere under `test/feature`.
 * That cannot tell a thorough test from a shallow one, and it is not meant to — it answers "is
 * anything at all standing under this command", which before this suite existed was "no" for all
 * of them.
 *
 * `EXEMPT` is the commands this harness cannot reach, each with the reason. Add to it only when a
 * command genuinely cannot be driven headlessly against a stub API.
 */

const EXEMPT = {
  auth: 'opens a browser and serves a page on localhost; see test/unit/auth-server.test.ts',
  browser: 'opens a URL in the browser',
  dashboard: 'opens a URL in the browser',
  'database:open': 'opens a URL in the browser',
  completions: 'writes shell scripts, touches no API',
  'skills:install': 'downloads laravel/agent-skills from GitHub at run time',
}

const manifest = JSON.parse(readFileSync('oclif.manifest.json', 'utf8'))
const directory = 'test/feature'

const tests = readdirSync(directory)
  .map((file) => readFileSync(join(directory, file), 'utf8'))
  .join('\n')

const ids = Object.keys(manifest.commands).filter((id) => !id.startsWith('playground'))
const missing = ids.filter((id) => !tests.includes(`'${id}'`) && !Object.hasOwn(EXEMPT, id))

if (missing.length > 0) {
  console.error(`${missing.length} command(s) with no feature test:\n  ${missing.join('\n  ')}`)
  process.exit(1)
}

const exempt = Object.keys(EXEMPT).length

console.log(
  `${ids.length - exempt} of ${ids.length} commands have a feature test (${exempt} exempt).`,
)
