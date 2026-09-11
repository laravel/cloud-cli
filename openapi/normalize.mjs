/**
 * Normalizes the vendored Cloud API spec so `openapi-typescript` can bundle it and so the
 * generated types match what the API actually sends.
 *
 * Every fix here works around an upstream bug, and each one prints what it changed. When the spec
 * is fixed the corresponding output goes quiet and that block can be deleted.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const SRC = new URL('./cloud-api.json', import.meta.url)
const OUT = new URL('./cloud-api.normalized.json', import.meta.url)

const spec = JSON.parse(readFileSync(SRC, 'utf8'))
/** @type {{ discriminators: string[], inlineMerges: string[], nullRequired: string[] }} */
const fixes = { discriminators: [], inlineMerges: [], nullRequired: [] }

const resolveRef = (ref) => {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) {
    return undefined
  }

  return ref
    .slice(2)
    .split('/')
    .reduce((node, segment) => node?.[segment.replaceAll('~1', '/').replaceAll('~0', '~')], spec)
}

/**
 * Discriminator mappings on the database `config` polymorphs point at component schemas that were
 * never emitted (LaravelMysqlConfig, AwsRdsConfig, NeonServerlessConfig) — the oneOf branches are
 * inline instead. A dangling $ref is a hard bundle error, and the mapping carries no type
 * information openapi-typescript would use, so drop the unresolvable entries.
 */
const dropDanglingDiscriminatorMappings = (node, path) => {
  const mapping = node.discriminator?.mapping

  if (!mapping) {
    return
  }

  const dangling = Object.entries(mapping).filter(([, ref]) => resolveRef(ref) === undefined)

  if (dangling.length === 0) {
    return
  }

  for (const [key] of dangling) {
    delete mapping[key]
  }

  const refs = [...new Set(dangling.map(([, ref]) => ref))]

  if (Object.keys(mapping).length === 0) {
    delete node.discriminator
  }

  fixes.discriminators.push(`${path}: dropped ${dangling.length} → ${refs.join(', ')}`)
}

/**
 * Laravel's `mergeWhen()` emits a conditional group of fields that merge inline into the parent
 * object, or serialize as `[]` when the condition is false. The spec generator can't name that
 * group, so it lands as a property called `""` shaped `anyOf: [{the real fields}, {empty array}]`,
 * with a matching `null` in `required`.
 *
 * Left alone, `environment_variables`, a cache/database connection's `username`/`password`, and a
 * websocket app's `key`/`secret` would all be missing from the generated types. Hoist them into
 * the parent as optional — which is what they are — and drop the placeholder. Confirmed against
 * the PHP DTOs, which read them as direct siblings (e.g. WebSocketApplication reads
 * `$attributes['key']`).
 */
const flattenInlineMergeGroup = (node, path) => {
  const group = node.properties?.['']

  if (!group?.anyOf) {
    return
  }

  const merged = group.anyOf.find((branch) => branch?.type === 'object' && branch.properties)
  const emptyArray = group.anyOf.find((branch) => branch?.type === 'array' && branch.maxItems === 0)

  if (!merged || !emptyArray) {
    return
  }

  const hoisted = Object.keys(merged.properties)

  for (const [key, schema] of Object.entries(merged.properties)) {
    if (!Object.hasOwn(node.properties, key)) {
      node.properties[key] = schema
    }
  }

  delete node.properties['']

  // The hoisted fields are conditional, so they must not join `required`.
  if (Array.isArray(node.required)) {
    node.required = node.required.filter((key) => key !== null)
  }

  fixes.inlineMerges.push(`${path}: hoisted ${hoisted.join(', ')}`)
}

/** Any `null` left in a `required` array is the same serialization artifact; it breaks bundling. */
const stripNullRequired = (node, path) => {
  if (!Array.isArray(node.required) || !node.required.some((key) => key === null)) {
    return
  }

  node.required = node.required.filter((key) => key !== null)
  fixes.nullRequired.push(path)
}

const walk = (node, path) => {
  if (node === null || typeof node !== 'object') {
    return
  }

  if (!Array.isArray(node)) {
    dropDanglingDiscriminatorMappings(node, path)
    flattenInlineMergeGroup(node, path)
    stripNullRequired(node, path)
  }

  for (const [key, value] of Object.entries(node)) {
    walk(value, path ? `${path}.${key}` : key)
  }
}

walk(spec, '')

writeFileSync(OUT, `${JSON.stringify(spec, null, 2)}\n`)

const total = Object.values(fixes).reduce((sum, list) => sum + list.length, 0)

if (total === 0) {
  console.log('spec needed no normalization — the workarounds in normalize.mjs can be removed')
} else {
  console.log(`normalized spec with ${total} fix(es):`)

  for (const [kind, entries] of Object.entries(fixes)) {
    for (const entry of entries) {
      console.log(`  [${kind}] ${entry}`)
    }
  }
}
