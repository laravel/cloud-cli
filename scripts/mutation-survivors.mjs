/**
 * Lists one area's surviving mutants from its report, one line each, so a reader pages through
 * them rather than reading Stryker's whole clear-text dump.
 *
 *   pnpm run mutate:survivors cache
 *   pnpm run mutate:survivors cache --file=update.ts --status=Survived,NoCoverage --limit=20 --offset=20
 *
 * Reads `reports/mutation/<area>.json`, which `mutate:area` writes. `--report=<path>` reads another.
 */
import { existsSync, readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    status: { type: 'string', default: 'Survived' },
    file: { type: 'string' },
    limit: { type: 'string', default: '50' },
    offset: { type: 'string', default: '0' },
    report: { type: 'string' },
  },
})

const area = positionals[0]
const path = values.report ?? (area === undefined ? undefined : `reports/mutation/${area}.json`)

if (path === undefined) {
  console.error('Name an area, or pass --report=<path>.')
  process.exit(1)
}

if (!existsSync(path)) {
  console.error(`No report at \`${path}\`. Run \`pnpm run mutate:area ${area ?? '<area>'}\` first.`)
  process.exit(1)
}

const report = JSON.parse(readFileSync(path, 'utf8'))
const statuses = new Set(values.status.split(','))
const limit = Number(values.limit)
const offset = Number(values.offset)
const counts = {}
const matches = []

for (const [file, { source, mutants }] of Object.entries(report.files)) {
  const lines = source.split('\n')

  for (const mutant of mutants) {
    counts[mutant.status] = (counts[mutant.status] ?? 0) + 1

    if (
      !statuses.has(mutant.status) ||
      (values.file !== undefined && !file.includes(values.file))
    ) {
      continue
    }

    matches.push({ file, mutant, original: snippet(lines, mutant.location) })
  }
}

console.log(
  Object.entries(counts)
    .map(([status, count]) => `${status} ${count}`)
    .join(' · '),
)

const page = limit === 0 ? matches.slice(offset) : matches.slice(offset, offset + limit)

console.log(
  `Showing ${page.length} of ${matches.length} (${[...statuses].join(', ')}) from ${offset}.\n`,
)

for (const { file, mutant, original } of page) {
  const { line, column } = mutant.location.start
  const tests = mutant.coveredBy?.length ?? 0

  console.log(`${file}:${line}:${column} ${mutant.mutatorName} [${mutant.status}, ${tests} tests]`)
  console.log(`  - ${original}`)
  console.log(`  + ${oneLine(mutant.replacement ?? '')}`)
}

function snippet(lines, { start, end }) {
  const text =
    start.line === end.line
      ? lines[start.line - 1].slice(start.column - 1, end.column - 1)
      : [lines[start.line - 1].slice(start.column - 1), ...lines.slice(start.line, end.line)].join(
          '\n',
        )

  return oneLine(text)
}

function oneLine(text) {
  const flat = text.replace(/\s+/g, ' ').trim()

  return flat.length > 100 ? `${flat.slice(0, 97)}...` : flat
}
