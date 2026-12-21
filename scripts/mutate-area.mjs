/**
 * Mutation-tests one area of `src` and keeps its own incremental report, so a run only retests what
 * changed since that area last ran. A whole-repo run takes hours; an area takes minutes.
 *
 *   pnpm run mutate:area --list
 *   pnpm run mutate:area cache
 *
 * An area is a command topic (`src/commands/<topic>`, with its model when one shares the name),
 * `commands` for the topic-less commands, or `core`, `models` or `api`. Reports land in
 * `reports/mutation/<area>.json`.
 *
 * Stryker's incremental mode reuses a verdict while the mutated file and the test files covering
 * it are unchanged. It never looks at test helpers, its config or the ignorer, so a stricter
 * `runCloud` can leave stale survivors standing. Each report records a hash of those files, and
 * the area reruns from scratch when it differs.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const topics = readdirSync('src/commands', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

const modelOf = (topic) => `src/models/${topic}.ts`

function globsFor(area) {
  if (topics.includes(area)) {
    return [`src/commands/${area}/**/*.ts`, ...(existsSync(modelOf(area)) ? [modelOf(area)] : [])]
  }

  switch (area) {
    case 'commands':
      return ['src/commands/*.ts']
    case 'models':
      return [
        'src/models/**/*.ts',
        ...topics
          .filter((topic) => existsSync(modelOf(topic)))
          .map((topic) => `!${modelOf(topic)}`),
      ]
    case 'core':
    case 'api':
      return [`src/${area}/**/*.ts`, '!src/api/schema.ts']
    default:
      return null
  }
}

const areas = [...topics, 'commands', 'core', 'models', 'api']
const area = process.argv[2]

if (area === undefined || area === '--list') {
  console.log(areas.join('\n'))
  process.exit(area === undefined ? 1 : 0)
}

const globs = globsFor(area)

if (globs === null) {
  console.error(`Unknown area \`${area}\`. Run with --list to see them.`)
  process.exit(1)
}

const report = `reports/mutation/${area}.json`
const harness = harnessHash()
const force = existsSync(report) && recordedHash(report) !== harness

if (force) {
  console.log('The test harness changed since this report was written; rerunning every mutant.')
}

const { status } = spawnSync(
  'npx',
  [
    'stryker',
    'run',
    '--mutate',
    globs.join(','),
    '--incrementalFile',
    report,
    ...(force ? ['--force'] : []),
  ],
  { stdio: 'inherit' },
)

if (status === 0 && existsSync(report)) {
  writeFileSync(report, JSON.stringify({ ...readReport(report), harness }))
}

process.exit(status ?? 1)

function harnessHash() {
  const hash = createHash('sha256')
  const files = [
    ...listFiles('test/helpers'),
    'stryker.config.mjs',
    'tools/stryker-ignore-output.mjs',
  ].sort((a, b) => a.localeCompare(b))

  for (const file of files) {
    hash.update(file).update('\0').update(readFileSync(file)).update('\0')
  }

  return hash.digest('hex')
}

function listFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listFiles(join(directory, entry.name)) : [join(directory, entry.name)],
  )
}

function readReport(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

// A report written before this script recorded a hash counts as stale.
function recordedHash(path) {
  try {
    return readReport(path).harness
  } catch {
    return undefined
  }
}
