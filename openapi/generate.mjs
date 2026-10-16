import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import openapiTS, { astToString, COMMENT_HEADER } from 'openapi-typescript'
import ts from 'typescript'

/**
 * Generates `src/api/schema.ts` from the normalized spec.
 *
 * The CLI would do this in one line, but it has no way to reach the `transform` hook, and without
 * it `format: binary` lands as `string` — so the avatar upload's body would type as text and the
 * only way to send a file would be a cast. One hook, so the compiler still checks the body.
 *
 * `enumValues` emits each enum as a runtime array beside its type, so a prompt that offers the
 * values the API takes reads them from the spec rather than from a copy that goes stale.
 */

const BLOB = ts.factory.createTypeReferenceNode(ts.factory.createIdentifier('Blob'))

const spec = new URL('cloud-api.normalized.json', import.meta.url)
const out = fileURLToPath(new URL('../src/api/schema.ts', import.meta.url))

const ast = await openapiTS(spec, {
  enumValues: true,
  // A request field with a default is one the server fills in when it is left out, so it stays
  // optional; left on, `create_default_database` became required on every cluster create.
  defaultNonNullable: false,
  transform: (schema) => (schema.format === 'binary' ? BLOB : undefined),
})

writeFileSync(out, `${COMMENT_HEADER}${astToString(ast)}`)

console.log(`Wrote ${out}.`)
