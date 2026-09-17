import type { CodeExecutionAttributes } from '../api/undocumented.js'
import type { FieldPath } from './define-model.js'
import type { CodeExecution } from './types.js'

/**
 * A snippet `tinker` ran, and what it printed.
 *
 * Hand-rolled rather than a `defineModel`: the resource is `#[ExcludeAllRoutesFromDocs]` in the
 * Cloud application, so `code_executions` is not one of the types the generated schema knows and
 * there is nothing for `ResourceOfType` to resolve.
 *
 * **`code` comes from the caller, not the wire.** `CodeExecutionResource` has no `code` attribute
 * — the snippet is not on the resource at all — so anything reading it off the response gets an
 * empty string. `tinker` knows what it submitted, so it fills in the one thing it is certain of.
 */

const FIELDS = [
  'id',
  'code',
  'status',
  'output',
  'exitCode',
  'failureReason',
  'startedAt',
  'finishedAt',
  'createdAt',
] as const satisfies readonly FieldPath<CodeExecution>[]

export const CodeExecutionModel = {
  fields: FIELDS,
  defaultIncludes: [],
  mask: (execution: CodeExecution): CodeExecution => execution,
}

export function fromResource(
  resource: { id: string; attributes?: CodeExecutionAttributes },
  code: string,
): CodeExecution {
  const attributes = resource.attributes

  return {
    id: resource.id,
    code,
    status: attributes?.status ?? '',
    output: attributes?.output ?? null,
    exitCode: attributes?.exit_code ?? null,
    failureReason: attributes?.failure_reason ?? null,
    startedAt: attributes?.started_at ?? null,
    finishedAt: attributes?.finished_at ?? null,
    createdAt: attributes?.created_at ?? null,
  }
}
