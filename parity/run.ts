/**
 * Parity harness: runs a command through both CLIs and diffs the result.
 *
 * Both honour `LARAVEL_CLOUD_TOKEN` and `CLOUD_BASE_URL`, so this needs no changes on the PHP
 * side. Run it against a staging organization:
 *
 *   LARAVEL_CLOUD_TOKEN=… npx tsx parity/run.ts
 *   LARAVEL_CLOUD_TOKEN=… npx tsx parity/run.ts 'application:list --json --fields=id,name'
 *
 * Comparison is structural: both sides must parse to the same JSON and exit with the same code.
 * Byte formatting is deliberately not compared — PHP escapes forward slashes and V8 hoists
 * integer-like object keys, and neither affects a JSON consumer.
 */
import { execa } from 'execa'

const PHP_CLI_DIR = process.env.PHP_CLI_DIR ?? `${process.env.HOME}/Dev/cloud-cli`

/** Commands to compare. Extend as the port grows. */
const CASES: string[] = [
  'application:list --json',
  'application:list --json --fields=id,name',
  'application:list --json --fields=organization',
  'application:list --json --fields=environments.name',
  'application:list --json --fields=bogus',
  'application:list --json --show-sensitive',
  'application:list -n',
]

type Run = { stdout: string; stderr: string; exitCode: number }

async function run(command: string, argv: string[], cwd: string): Promise<Run> {
  const result = await execa(command, argv, { cwd, reject: false, all: false })

  return {
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    exitCode: result.exitCode ?? 0,
  }
}

const parse = (value: string): unknown => {
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

/** Deep equality that ignores object key order but not array order. */
function structurallyEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true
  }

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false
    }

    return a.every((item, index) => structurallyEqual(item, b[index]))
  }

  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false
  }

  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)

  if (keys.length !== Object.keys(right).length) {
    return false
  }

  return keys.every((key) => Object.hasOwn(right, key) && structurallyEqual(left[key], right[key]))
}

type Verdict = 'matches' | 'differs'

function compare(php: Run, js: Run): { verdict: Verdict; detail?: string } {
  if (php.exitCode !== js.exitCode) {
    return { verdict: 'differs', detail: `exit code: php=${php.exitCode} js=${js.exitCode}` }
  }

  if (structurallyEqual(parse(php.stdout), parse(js.stdout))) {
    return { verdict: 'matches' }
  }

  return { verdict: 'differs', detail: firstDifference(php.stdout, js.stdout) }
}

function firstDifference(a: string, b: string): string {
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    if (a[index] !== b[index]) {
      const from = Math.max(0, index - 70)

      return `byte ${index}\n    php: …${a.slice(from, index + 70)}\n    js : …${b.slice(from, index + 70)}`
    }
  }

  return `length: php=${a.length} js=${b.length}`
}

const cases = process.argv.slice(2).length > 0 ? process.argv.slice(2) : CASES
const counts: Record<Verdict, number> = { matches: 0, differs: 0 }
let failed = false

for (const invocation of cases) {
  const argv = invocation.split(' ')
  const [php, js] = await Promise.all([
    run('php', ['cloud', ...argv], PHP_CLI_DIR),
    run('node', ['bin/run.js', ...argv], process.cwd()),
  ])

  const { verdict, detail } = compare(php, js)

  counts[verdict] += 1

  if (verdict === 'differs') {
    failed = true
  }

  const label = { matches: '✓', differs: '✗' }[verdict]

  console.log(`${label}  ${invocation}`)

  if (detail) {
    console.log(`    ${detail}`)
  }
}

console.log(`\n${counts.matches} matching, ${counts.differs} differing`)

process.exit(failed ? 1 : 0)
