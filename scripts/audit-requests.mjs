import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Every required field of every request we send, against the spec.
 *
 * The PHP diff cannot catch this on its own: `websocket-cluster:create` was omitting a required
 * `type` that the PHP hard-codes into its request class, and nothing comparing prompts or output
 * would ever have seen it — the command simply 422'd every time.
 *
 * A field is "sent" if the command mentions it at all. That is loose on purpose: a body may be
 * assembled from a table of field descriptors, and the alternative is a parser for our own source.
 * Loose still catches an omission, which is the failure that matters.
 */

const SPEC = 'openapi/cloud-api.json'

if (!existsSync(SPEC)) {
  console.log(`No ${SPEC} — skipping.`)
  process.exit(0)
}

const spec = JSON.parse(readFileSync(SPEC, 'utf8'))

/** Fields the spec calls required that neither CLI sends, and the API accepts regardless. */
const ALLOWED = {
  'database-cluster/create.ts': {
    version: 'Its enum is [""] — a spec artefact. The PHP does not send it either.',
  },
  'instance/create.ts': {
    visibility_timeout: 'Only a managed queue sets these; the PHP nulls them and strips nulls.',
    shutdown_timeout: 'Same.',
  },
}

const requiredFor = (path, method) => {
  const ref = spec.paths[path]?.[method]?.requestBody?.content?.['application/json']?.schema?.$ref

  return ref === undefined ? [] : (spec.components.schemas[ref.split('/').pop()]?.required ?? [])
}

const files = []

const walk = (directory) => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name)

    if (entry.isDirectory()) {
      walk(full)
    } else if (entry.name.endsWith('.ts') && entry.name !== 'playground.ts') {
      files.push(full)
    }
  }
}

walk('src/commands')

let findings = 0

for (const file of files.sort()) {
  const text = readFileSync(file, 'utf8')
  const name = file.replace('src/commands/', '')
  const allowed = ALLOWED[name] ?? {}

  for (const [, method, path] of text.matchAll(/client\.(POST|PATCH|PUT)\(\s*'([^']+)'/g)) {
    const missing = requiredFor(path, method.toLowerCase()).filter(
      (key) => allowed[key] === undefined && !new RegExp(`\\b${key}\\b`).test(text),
    )

    if (missing.length > 0) {
      findings += 1
      console.log(
        `${name.padEnd(36)} ${method} ${path}\n   never mentions: ${JSON.stringify(missing)}`,
      )
    }
  }
}

const recorded = Object.values(ALLOWED).reduce((total, keys) => total + Object.keys(keys).length, 0)

console.log(
  findings === 0
    ? `Every required request field is sent (allowing ${recorded} the spec asks for and the API does not).`
    : `\n${findings} requests missing a required field.`,
)

process.exit(findings === 0 ? 0 : 1)
