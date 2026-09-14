import { existsSync, readFileSync } from 'node:fs'
import { readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Compares every ported command against the PHP it was ported from: flags, arguments, the intro,
 * what gets announced, the empty-state warning and the table headers.
 *
 * This is the check that catches a dropped flag or a missing `answered` — the kind of miss that
 * is invisible to `--json` and obvious to anyone running the command. It needs the PHP repo
 * beside this one, so it is not part of `verify`; run it after porting.
 */

const PHP = join(homedir(), 'Dev/cloud-cli/app/Commands')

if (!existsSync(PHP)) {
  console.log(`No PHP CLI at ${PHP} — skipping.`)
  process.exit(0)
}

/** Divergences agreed with Joe, and fields waiting on a resource that is not ported yet. */
const ALLOWED = {
  'environment:list': ['answered'],
  'application:update': ['flags'],
  'environment:update': ['flags'],
  'command:list': ['spin', 'warning'],
}

const commands = Object.keys(JSON.parse(readFileSync('oclif.manifest.json', 'utf8')).commands)
  .filter((id) => !id.startsWith('playground'))
  .sort()

const phpFiles = readdirSync(PHP)
  .filter((name) => name.endsWith('.php'))
  .map((name) => [name, readFileSync(join(PHP, name), 'utf8')])

const findPhp = (id) =>
  phpFiles.find(([, text]) => new RegExp(`\\$signature\\s*=\\s*'${id}[\\s'\\n]`).test(text))?.[1]

const findJs = (id) => {
  const [resource, verb] = id.split(':')
  const direct = join('src/commands', resource, `${verb}.ts`)

  if (existsSync(direct)) {
    return readFileSync(direct, 'utf8')
  }

  const folder = join('src/commands', resource)

  if (!existsSync(folder)) {
    return null
  }

  const file = readdirSync(folder).find((name) => name.replace('.ts', '') === verb)

  return file === undefined ? null : readFileSync(join(folder, file), 'utf8')
}

const all = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[1])
const unique = (values) => [...new Set(values)].sort()

function phpBits(text) {
  const signature = /\$signature\s*=\s*'(.*?)';/s.exec(text)?.[1] ?? ''

  return {
    flags: unique(all(signature, /\{--([a-z0-9-]+)/g)),
    args: unique(all(signature, /\{([a-z][A-Za-z0-9]*)\??\s*:/g)),
    intro: all(text, /intro\('([^']*)'\)/g)[0] ?? '',
    answered: all(text, /answered\('([^']*)'/g),
    warning: all(text, /warning\('([^']*)'\)/g),
    headers: all(text, /headers:\s*\[([^\]]*)\]/g).map((row) => unique(all(row, /'([^']*)'/g))),
  }
}

function jsBits(text) {
  const announced = all(text, /\bui\.answered\(\s*'([^']*)'/g)

  if (/announceOrganization\(/.test(text)) {
    announced.push('Organization')
  }

  return {
    flags: unique(all(text, /^\s{4}'?([a-z0-9-]+)'?:\s*Flags\./gm)),
    args: unique(all(text, /^\s{4}([a-zA-Z][A-Za-z0-9]*):\s*Args\./gm)),
    intro: all(text, /ui\.intro\('([^']*)'\)/g)[0] ?? '',
    answered: announced,
    warning: all(text, /ui\.warning\('([^']*)'\)/g),
    headers: all(text, /headers:\s*\[([^\]]*)\]/g).map((row) => unique(all(row, /'([^']*)'/g))),
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const findings = []

for (const id of commands) {
  const php = findPhp(id)
  const js = findJs(id)

  if (php === undefined || js === null) {
    findings.push([id, 'missing', php === undefined ? 'no PHP counterpart' : 'no JS file'])
    continue
  }

  const a = phpBits(php)
  const b = jsBits(js)
  const allowed = ALLOWED[id] ?? []

  for (const key of ['flags', 'args', 'answered', 'warning', 'headers']) {
    if (!allowed.includes(key) && !same(a[key], b[key])) {
      findings.push([id, key, `php=${JSON.stringify(a[key])} js=${JSON.stringify(b[key])}`])
    }
  }

  if (a.intro !== '' && b.intro !== '' && a.intro !== b.intro) {
    findings.push([id, 'intro', `php=${a.intro} js=${b.intro}`])
  }
}

for (const [id, key, detail] of findings) {
  console.log(`${id.padEnd(30)} ${key.padEnd(9)} ${detail}`)
}

console.log(
  findings.length === 0
    ? `${commands.length} commands match the PHP (allowing ${Object.keys(ALLOWED).length} recorded divergences).`
    : `\n${findings.length} findings across ${commands.length} commands.`,
)

process.exit(findings.length === 0 ? 0 : 1)
