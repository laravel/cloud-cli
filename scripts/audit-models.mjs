import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * **A published field is never removed.** That is the whole check, and it is a ratchet rather than
 * an equality: `--json` is the half of the surface machines read, and a field that quietly stops
 * being emitted breaks an agent or a script with no error anywhere. Adding one breaks nobody, so
 * a model may grow past `contract/json-fields.json` freely and this says nothing.
 *
 * The recording is committed, so the check needs nothing beside the repo and runs in CI.
 *
 * The second half is `fields` against the model's own type, and that one is an equality in both
 * directions: `fields` drives `--fields` while the type drives the payload, so a key in one and
 * not the other is a path that silently filters to nothing, or a value nobody can ask for.
 */

const CONTRACT = 'contract/json-fields.json'

if (!existsSync(CONTRACT)) {
  console.log(`No ${CONTRACT} — skipping.`)
  process.exit(0)
}

const { fields: published } = JSON.parse(readFileSync(CONTRACT, 'utf8'))

/**
 * A difference that is a decision nobody has taken, not a defect. Reported, never failed.
 *
 * `command:*` and `tinker` publish two different shapes for what is one resource to the API, and
 * ours is `tinker`'s. Picking either one changes what an existing consumer receives, so it is a
 * `--json` decision rather than something to quietly correct.
 */
const UNSETTLED = {
  'command.ts': 'Publishes the code-execution shape, not the wider one recorded here.',
}

const types = readFileSync('src/models/types.ts', 'utf8')

/** The keys the model's type declares, which is what actually reaches `--json`. */
function typeKeys(name) {
  const start = types.indexOf(`export type ${name} = {`)

  return start === -1
    ? null
    : [...types.slice(start, types.indexOf('\n}', start)).matchAll(/^ {2}(\w+)\??:/gm)].map(
        (match) => match[1],
      )
}

/** Inline in `fields: [...]`, or lifted to a `const FIELDS` when the model is hand-rolled. */
function declaredFields(source) {
  const block =
    /fields: \[([\s\S]*?)\],/.exec(source)?.[1] ?? /const FIELDS = \[([\s\S]*?)\]/.exec(source)?.[1]

  return block === undefined ? [] : [...block.matchAll(/'([^']+)'/g)].map((match) => match[1])
}

const pascal = (name) => name.replace(/(^|-)(\w)/g, (_, __, letter) => letter.toUpperCase())

const findings = []
const notes = []

for (const file of readdirSync('src/models').sort()) {
  const recorded = published[file.replace(/\.ts$/, '')]

  if (recorded === undefined) {
    continue
  }

  const source = readFileSync(join('src/models', file), 'utf8')
  const fields = declaredFields(source)
  const dropped = recorded.filter((key) => !fields.includes(key))

  if (dropped.length > 0) {
    const where = UNSETTLED[file] === undefined ? findings : notes

    where.push([file, 'no longer published', dropped, []])
  }

  const keys = typeKeys(pascal(file.replace(/\.ts$/, '')))

  if (keys !== null) {
    const unasked = keys.filter((key) => !fields.includes(key))
    const unemitted = fields.filter((key) => !keys.includes(key))

    if (unasked.length > 0 || unemitted.length > 0) {
      findings.push([file, 'type vs fields', unasked, unemitted])
    }
  }
}

function print([file, against, missing, extra]) {
  console.log(`${file.padEnd(30)} ${against}`)

  if (missing.length > 0) {
    console.log(`   missing here: ${JSON.stringify(missing)}`)
  }

  if (extra.length > 0) {
    console.log(`   only here:    ${JSON.stringify(extra)}`)
  }
}

for (const note of notes) {
  print(note)
  console.log(`   unsettled:    ${UNSETTLED[note[0]]}\n`)
}

findings.forEach(print)

console.log(
  findings.length === 0
    ? `${Object.keys(published).length} models still publish everything they promised (${notes.length} unsettled).`
    : `\n${findings.length} findings.`,
)

process.exit(findings.length === 0 ? 0 : 1)
