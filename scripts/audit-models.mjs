import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Compares what each model emits against the PHP DTO it was ported from.
 *
 * This is the `--json` contract — the thing agents and skills actually read — and it is invisible
 * to `audit-php.mjs`, which only ever looks at a command's chrome. It caught `command:get`
 * emitting the wrong key for the command itself, and a missing `failure_reason`.
 *
 * `parity/php-contract.json` is generated from the PHP repo; regenerate it when the DTOs move.
 */

const CONTRACT = 'parity/php-contract.json'

if (!existsSync(CONTRACT)) {
  console.log(`No ${CONTRACT} — skipping.`)
  process.exit(0)
}

const { dtos } = JSON.parse(readFileSync(CONTRACT, 'utf8'))

/** Our model file → the PHP DTO it ports, and the name of our own type when it differs. */
const MODELS = {
  'application.ts': { dto: 'Application' },
  'background-process.ts': { dto: 'BackgroundProcess' },
  'bucket-key.ts': { dto: 'BucketKey' },
  'bucket.ts': { dto: 'ObjectStorageBucket', type: 'Bucket' },
  'cache.ts': { dto: 'Cache' },
  // OPEN QUESTION: `command:get`/`:list`/`:run` declare `App\\Dto\\Command` in the PHP, not
  // `CodeExecution` — see `parity/php-contract.json`'s `commands` half. Checked against `Command`
  // this model is missing `command`, `updatedAt`, `environment`, `instance` and `initiator`, and
  // emits `code` where the wire and the DTO both say `command`. Left pointing at `CodeExecution`
  // until that is decided, because recording it as an accepted divergence would be a lie.
  'command.ts': { dto: 'CodeExecution', type: 'Command' },
  'code-execution.ts': { dto: 'CodeExecution' },
  'database-cluster.ts': { dto: 'DatabaseCluster' },
  'database-snapshot.ts': { dto: 'DatabaseSnapshot' },
  'database.ts': { dto: 'Database' },
  'dedicated-cluster.ts': { dto: 'DedicatedCluster' },
  'deployment.ts': { dto: 'Deployment' },
  'domain.ts': { dto: 'Domain' },
  'environment-log.ts': { dto: 'EnvironmentLog' },
  'environment.ts': { dto: 'Environment' },
  'instance.ts': { dto: 'EnvironmentInstance', type: 'Instance' },
  'managed-queue-failed-job.ts': { dto: 'ManagedQueueFailedJob' },
  'organization.ts': { dto: 'Organization' },
  'secret.ts': { dto: 'Secret' },
  'websocket-application.ts': { dto: 'WebsocketApplication' },
  'websocket-cluster.ts': { dto: 'WebsocketCluster' },
}

/** Keys we emit that the PHP does not, on purpose. */
const ADDED = {
  'command.ts': { environmentId: 'Saves a second call to find the environment a command ran in.' },
  'instance.ts': {
    environmentId: 'Saves a second call; the PHP carries the whole environment and no id.',
    sleepWithApp: 'On the resource and settable on create and update; the DTO never read it.',
  },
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

const findings = []

for (const file of readdirSync('src/models').sort()) {
  const model = MODELS[file]

  if (model === undefined) {
    continue
  }

  const source = readFileSync(join('src/models', file), 'utf8')
  const fields = declaredFields(source)
  const php = (dtos[model.dto] ?? []).map((property) => property.name)
  const added = ADDED[file] ?? {}

  const missing = php.filter((key) => !fields.includes(key))
  const extra = fields.filter((key) => !php.includes(key) && added[key] === undefined)

  if (missing.length > 0 || extra.length > 0) {
    findings.push([file, model.dto, missing, extra])
  }

  // `fields` drives `--fields`; the type drives the payload. A key in one and not the other is a
  // path that silently filters to nothing, or a value nobody can ask for.
  const keys = typeKeys(model.type ?? model.dto)

  if (keys !== null) {
    const unasked = keys.filter((key) => !fields.includes(key))
    const unemitted = fields.filter((key) => !keys.includes(key))

    if (unasked.length > 0 || unemitted.length > 0) {
      findings.push([file, 'type vs fields', unasked, unemitted])
    }
  }
}

for (const [file, against, missing, extra] of findings) {
  console.log(`${file.padEnd(30)} ${against}`)
  console.log(`   missing here: ${JSON.stringify(missing)}`)
  console.log(`   only here:    ${JSON.stringify(extra)}`)
}

const recorded = Object.values(ADDED).reduce((total, keys) => total + Object.keys(keys).length, 0)

console.log(
  findings.length === 0
    ? `${Object.keys(MODELS).length} models match their DTO (allowing ${recorded} recorded additions).`
    : `\n${findings.length} findings.`,
)

process.exit(findings.length === 0 ? 0 : 1)
