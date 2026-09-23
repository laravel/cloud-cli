import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Compares the vendored spec against the live one and says whether anything we care about moved.
 *
 * A plain `git diff` is useless here: the API re-serialized the document once and produced a
 * 32,000-line diff whose entire content was one sentence of prose reworded. So both sides are
 * canonicalized — keys sorted, formatting gone — and every remaining leaf difference is bucketed
 * by whether it can change behavior. Prose moving is not a reason to open a pull request.
 *
 * Two kinds of change come out of it, and they want different handling:
 *
 * - An operation that **changed** is a fix. The compiler names the command and the field, and
 *   `verify` passing proves the fix — so that goes to an ordinary pull request.
 * - An operation that is **new** is a proposal. Nobody has decided the CLI wants it and the flow
 *   would have to be designed. Those group by topic and go to a draft, one per family, so the
 *   question asked is "do we want `cloud edge-network:*`" and not "here are nine unrelated
 *   commands".
 *
 * Note what this deliberately does **not** report: an endpoint that has been in the vendored spec
 * all along with no command behind it. That standing list lives in `API-AUDIT.md`, and a bot that
 * re-proposed it every Monday would be muted by the second week.
 *
 *   node scripts/spec-drift.mjs            # report, exit 1 when something substantive moved
 *   node scripts/spec-drift.mjs --write    # also replace the vendored copy
 */

const SPEC_URL = 'https://cloud.laravel.com/api-docs/api.json'
const VENDORED = 'openapi/cloud-api.json'

/** Keys whose value is documentation. A change here is worth knowing about and nothing more. */
const PROSE = new Set(['description', 'summary', 'title', 'example', 'examples'])

const canonical = (node) =>
  Array.isArray(node)
    ? node.map(canonical)
    : node !== null && typeof node === 'object'
      ? Object.fromEntries(
          Object.keys(node)
            .sort()
            .map((key) => [key, canonical(node[key])]),
        )
      : node

/** Every leaf that differs, as a path and the two values. */
function differences(before, after, path = '', found = []) {
  if (JSON.stringify(before) === JSON.stringify(after)) {
    return found
  }

  const bothObjects =
    before !== null &&
    after !== null &&
    typeof before === 'object' &&
    typeof after === 'object' &&
    Array.isArray(before) === Array.isArray(after)

  if (!bothObjects) {
    found.push({ path, before, after })

    return found
  }

  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    differences(before[key], after[key], path === '' ? key : `${path}.${key}`, found)
  }

  return found
}

const isProse = (path) => PROSE.has(path.split('.').pop() ?? '')

/** The first two segments are enough to say what moved: a path, or a schema. */
const subject = (path) => path.split('.').slice(0, 3).join('.')

const describe = (value) => (value === undefined ? '(absent)' : JSON.stringify(value).slice(0, 120))

const response = await fetch(SPEC_URL)

if (!response.ok) {
  console.error(`Could not fetch ${SPEC_URL}: HTTP ${response.status}`)
  process.exit(2)
}

const text = await response.text()
const live = JSON.parse(text)
const vendored = JSON.parse(readFileSync(VENDORED, 'utf8'))

const METHODS = ['get', 'post', 'patch', 'put', 'delete']

/** Every operation in a document, as `METHOD /path`. */
const operations = (spec) =>
  new Set(
    Object.entries(spec.paths ?? {}).flatMap(([path, node]) =>
      Object.keys(node)
        .filter((method) => METHODS.includes(method))
        .map((method) => `${method.toUpperCase()} ${path}`),
    ),
  )

/**
 * Every path string that appears anywhere in `src`. Not just inside a `client.X('…')` call: the
 * managed-queue actions keep their four paths in a union type and pass the path as a variable, and
 * a check that only read call sites would report all four as unused.
 *
 * `schema.ts` is skipped because it is generated from the spec and so contains every path by
 * construction — including it makes the check say yes to everything.
 */
const GENERATED = join('src', 'api', 'schema.ts')

function referencedPaths() {
  const found = new Set()

  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name)

      if (entry.isDirectory()) {
        walk(full)
      } else if (
        full !== GENERATED &&
        (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))
      ) {
        for (const [, path] of readFileSync(full, 'utf8').matchAll(/'(\/[a-z][^']*)'/gi)) {
          found.add(path)
        }
      }
    }
  }

  walk('src')

  return found
}

const before = operations(vendored)
const after = operations(live)

/** New to the spec since the vendored copy — not merely unused, which is a standing list. */
const added = [...after].filter((operation) => !before.has(operation))
const removed = [...before].filter((operation) => !after.has(operation))

/** `/environments/{environment}/metrics` belongs with the rest of `environment:*`. */
const topicOf = (operation) => (operation.split(' ')[1] ?? '').split('/')[1] ?? 'root'

const newTopics = [...new Set(added.map(topicOf))].sort((a, b) => a.localeCompare(b))

const all = differences(canonical(vendored), canonical(live))
const prose = all.filter((change) => isProse(change.path))

// A path that arrived or left shows as one enormous leaf difference; both are already reported.
const movedPaths = new Set([...added, ...removed].map((operation) => operation.split(' ')[1]))

const substantive = all.filter(
  (change) => !isProse(change.path) && !movedPaths.has(change.path.replace(/^paths\./, '')),
)

const lines = []

if (added.length > 0) {
  const referenced = referencedPaths()

  lines.push(`## ${added.length} new operation(s), in ${newTopics.length} topic(s)\n`)

  for (const topic of newTopics) {
    lines.push(`### \`${topic}\`\n`)

    for (const operation of added.filter((candidate) => topicOf(candidate) === topic)) {
      const path = operation.split(' ')[1] ?? ''
      const known = referenced.has(path) ? ' — the path is already referenced in `src`' : ''

      lines.push(`- \`${operation}\`${known}`)
    }

    lines.push('')
  }
}

if (removed.length > 0) {
  lines.push(`## ${removed.length} operation(s) removed\n`)
  lines.push(removed.map((operation) => `- \`${operation}\``).join('\n'))
  lines.push('')
}

if (substantive.length > 0) {
  const bySubject = new Map()

  for (const change of substantive) {
    const key = subject(change.path)

    bySubject.set(key, [...(bySubject.get(key) ?? []), change])
  }

  lines.push(`## ${substantive.length} change(s) to an existing operation\n`)

  for (const [where, changes] of bySubject) {
    lines.push(`### \`${where}\`\n`)

    for (const change of changes.slice(0, 12)) {
      lines.push(`- \`${change.path}\``)
      lines.push(`  - vendored: \`${describe(change.before)}\``)
      lines.push(`  - live: \`${describe(change.after)}\``)
    }

    if (changes.length > 12) {
      lines.push(`- …and ${changes.length - 12} more`)
    }

    lines.push('')
  }
}

if (prose.length > 0) {
  lines.push(`## ${prose.length} documentation-only change(s)\n`)
  lines.push(prose.map((change) => `- \`${change.path}\``).join('\n'))
  lines.push('')
}

const report = lines.join('\n')

console.log(
  all.length === 0
    ? 'The vendored spec matches the live one.'
    : report || 'Differences found but none classified — this is a bug in scripts/spec-drift.mjs.',
)

if (process.env.GITHUB_OUTPUT !== undefined) {
  writeFileSync(
    process.env.GITHUB_OUTPUT,
    [
      `changed=${substantive.length}`,
      `added=${added.length}`,
      `removed=${removed.length}`,
      `prose=${prose.length}`,
      `topics=${JSON.stringify(newTopics)}`,
      '',
    ].join('\n'),
    { flag: 'a' },
  )
  writeFileSync('spec-drift-report.md', report === '' ? 'No changes.' : report)
}

if (process.argv.includes('--write') && all.length > 0) {
  // The text as served, not re-serialized: the API escapes every `/` as `\/`, the vendored copy
  // keeps that, and `JSON.stringify` drops it — a diff on every line with a path in it.
  writeFileSync(VENDORED, text)
  execFileSync('pnpm', ['exec', 'vp', 'fmt', VENDORED], { stdio: 'inherit' })
  console.log(`\nWrote the live spec to ${VENDORED}.`)
}

process.exit(substantive.length + added.length + removed.length > 0 ? 1 : 0)
