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
const fixes = {
  discriminators: [],
  inlineMerges: [],
  nullRequired: [],
  requests: [],
  pagination: [],
  responses: [],
  namedEnums: [],
  includes: [],
  pathParameters: [],
}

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
 * A conditional group of fields merges inline into the parent
 * object, or serialize as `[]` when the condition is false. The spec generator can't name that
 * group, so it lands as a property called `""` shaped `anyOf: [{the real fields}, {empty array}]`,
 * with a matching `null` in `required`.
 *
 * Left alone, `environment_variables`, a cache/database connection's `username`/`password`, and a
 * websocket app's `key`/`secret` would all be missing from the generated types. Hoist them into
 * the parent as optional — which is what they are — and drop the placeholder. Confirmed against
 * what the API actually serves: a websocket application sends `key` as a direct sibling of every
 * other attribute, not nested under anything.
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

/**
 * Request schemas that disagree with the API they describe. Each was found by the compiler
 * refusing a body the endpoint accepts in practice, so the endpoint is the authority here and the
 * schema is the thing that is wrong.
 */
const fixRequestSchemas = () => {
  const schemas = spec.components?.schemas ?? {}

  // `version` is required and its enum is `[""]`, which nothing could satisfy. It stays required —
  // the API rejects a create without it — and loses the enum, so a real version can be sent.
  const version = schemas.StoreDatabaseRequest?.properties?.version

  if (version?.enum !== undefined) {
    delete version.enum
    fixes.requests.push('StoreDatabaseRequest: version is a plain string — its enum was [""]')
  }

  // `polling_interval` is on the instance resource, so the API stores it, and it is accepted on
  // both create and update — but no request schema declares it.
  const polling = schemas.InstanceResource?.properties?.attributes?.properties?.polling_interval

  for (const name of ['CreateInstanceRequest', 'UpdateInstanceRequest']) {
    const schema = schemas[name]

    if (
      polling === undefined ||
      schema?.properties === undefined ||
      schema.properties.polling_interval
    ) {
      continue
    }

    schema.properties.polling_interval = polling
    fixes.requests.push(`${name}: added polling_interval, which no request schema declares`)
  }

  // `threshold_cents` is `exclude_unless:auto_top_up,true` then `required`; the generator reads only
  // the `required`. Turning auto top-up off sends no threshold.
  const topUp = schemas.TopUpModelGatewayCreditsRequest

  if (topUp?.required?.includes('threshold_cents')) {
    topUp.required = topUp.required.filter((key) => key !== 'threshold_cents')
    fixes.requests.push(
      'TopUpModelGatewayCreditsRequest: threshold_cents is required only with auto_top_up',
    )
  }
}

/**
 * A top-up answers `202` with the credits (`ModelGatewayCreditsResource`, not a JSON:API document)
 * — the generator saw only the `match` around it and wrote a bare `200` object.
 */
const restoreTopUpResponse = () => {
  const responses = spec.paths?.['/model-gateway/credits/top-ups']?.post?.responses

  if (responses === undefined || !isBareObject(responses['200']?.content?.['application/json'])) {
    return
  }

  delete responses['200']
  responses['202'] = {
    description: '',
    content: {
      'application/json': {
        schema: {
          type: 'object',
          properties: { data: { $ref: '#/components/schemas/ModelGatewayCreditsResource' } },
          required: ['data'],
        },
      },
    },
  }
  fixes.responses.push('POST /model-gateway/credits/top-ups: restored the 202 credits body')
}

/**
 * Some writes lost their response body upstream: each declares `application/json` as a bare
 * `object` — alone, or beside the real document for deployments — so the client types `data` as
 * `{}`. The API still answers with the JSON:API document it always has, so restore it.
 */
const RESOURCE_RESPONSES = {
  'POST /buckets/{filesystem}/keys': ['FilesystemKeyResource', ['FilesystemResource']],
  'POST /databases/clusters/{database}/restore': ['DatabaseResource', ['DatabaseSchemaResource']],
  'POST /databases/clusters/{database}/snapshots': [
    'DatabaseSnapshotResource',
    ['DatabaseResource'],
  ],
  'POST /applications/{application}/environments': [
    'EnvironmentResource',
    [
      'ApplicationResource',
      'BranchResource',
      'DeploymentResource',
      'DomainResource',
      'InstanceResource',
      'DatabaseSchemaResource',
      'CacheResource',
      'FilesystemResource',
      'WebsocketApplicationResource',
      'SecretResource',
    ],
  ],
}

const isBareObject = (content) => JSON.stringify(content?.schema) === '{"type":"object"}'

const restoreResourceResponses = () => {
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const [method, operation] of Object.entries(item)) {
      const key = `${method.toUpperCase()} ${path}`

      for (const [status, response] of Object.entries(operation?.responses ?? {})) {
        const content = response.content

        if (!status.startsWith('2') || !isBareObject(content?.['application/json'])) {
          continue
        }

        if (content['application/vnd.api+json'] !== undefined) {
          delete content['application/json']
          fixes.responses.push(`${key}: dropped a bare object beside the JSON:API document`)

          continue
        }

        const restored = RESOURCE_RESPONSES[key]

        if (restored === undefined) {
          continue
        }

        const [data, included] = restored

        response.content = {
          'application/vnd.api+json': {
            schema: {
              type: 'object',
              properties: {
                data: { $ref: `#/components/schemas/${data}` },
                included: {
                  type: 'array',
                  items: {
                    anyOf: included.map((name) => ({ $ref: `#/components/schemas/${name}` })),
                  },
                },
              },
              required: ['data'],
            },
          },
        }
        fixes.responses.push(`${key}: restored the ${data} document`)
      }
    }
  }
}

/**
 * The environment logs answer lost their entry type upstream: `data` became an array of strings,
 * `meta` went, and `NormalizedLogResource` dropped out of the components with nothing left to
 * reference it. The API still answers with structured entries and a `meta.cursor`, which is how
 * `environment:logs` pages back and tails, so restore both.
 */
const NORMALIZED_LOG_RESOURCE = {
  type: 'object',
  properties: {
    message: { type: 'string' },
    level: { type: 'string', enum: ['info', 'warning', 'error', 'debug'] },
    type: { type: 'string', enum: ['access', 'application', 'exception', 'error', 'system'] },
    logged_at: { type: 'string' },
    data: {
      anyOf: [
        {
          type: 'object',
          properties: {
            status: { type: 'integer' },
            method: { type: 'string' },
            path: { type: 'string' },
            duration_ms: { type: ['number', 'null'] },
            bytes_sent: { type: ['integer', 'null'] },
            ip: { type: ['string', 'null'] },
            user_agent: { type: ['string', 'null'] },
            country: { type: ['string', 'null'] },
          },
          required: [
            'status',
            'method',
            'path',
            'duration_ms',
            'bytes_sent',
            'ip',
            'user_agent',
            'country',
          ],
        },
        {
          type: 'object',
          properties: {
            channel: { type: ['string', 'null'] },
            context: { type: ['object', 'null'], additionalProperties: {} },
            extra: { type: ['object', 'null'], additionalProperties: {} },
          },
          required: ['channel', 'context', 'extra'],
        },
        {
          type: 'object',
          properties: {
            class: { type: ['string', 'null'] },
            code: { type: ['integer', 'null'] },
            file: { type: ['string', 'null'] },
            trace: { type: ['array', 'null'], items: { type: 'string' } },
            context: { type: ['object', 'null'], additionalProperties: {} },
            extra: { type: ['object', 'null'], additionalProperties: {} },
          },
          required: ['class', 'code', 'file', 'trace', 'context', 'extra'],
        },
        {
          type: 'object',
          properties: {
            file: { type: ['string', 'null'] },
            trace: { type: ['array', 'null'], items: { type: 'string' } },
            channel: { type: ['string', 'null'] },
            context: { type: ['object', 'null'], additionalProperties: {} },
            extra: { type: ['object', 'null'], additionalProperties: {} },
          },
          required: ['file', 'trace', 'channel', 'context', 'extra'],
        },
        { type: 'object', additionalProperties: {} },
        { type: 'null' },
      ],
    },
  },
  required: ['message', 'level', 'type', 'logged_at', 'data'],
  title: 'NormalizedLogResource',
}

const restoreLogsResponse = () => {
  const schema =
    spec.paths?.['/environments/{environment}/logs']?.get?.responses?.['200']?.content?.[
      'application/json'
    ]?.schema

  if (schema?.properties?.data?.items?.type !== 'string') {
    return
  }

  spec.components.schemas.NormalizedLogResource ??= NORMALIZED_LOG_RESOURCE
  schema.properties.data.items = { $ref: '#/components/schemas/NormalizedLogResource' }
  schema.properties.meta = {
    type: 'object',
    properties: {
      cursor: { type: 'string' },
      type: { anyOf: [{ type: 'string' }, { type: 'string', enum: ['all'] }] },
      from: { type: 'string' },
      to: { type: 'string' },
    },
    required: ['cursor', 'type', 'from', 'to'],
  }
  schema.required = ['data', 'meta']
  fixes.responses.push(
    'GET /environments/{environment}/logs: restored the NormalizedLogResource entries and meta',
  )
}

/**
 * Query `include`s an operation lost from the export though the API still honors them.
 *
 * The Model gateway key routes stopped declaring `include` when they joined the export, though
 * the list's own description still says to include `environments`, both answers still declare
 * `included` environments, and the resource keeps its `environments` relationship. Without it the
 * typed client refuses the one way to learn which environments a key is attached to.
 *
 * The WebSocket application list lost every parameter when the exporter timed out on it (its
 * description says so: "Cannot generate request documentation"). Its answer still declares
 * `included` servers, and `include=server` is how an application's cluster is known.
 */
const RESTORED_INCLUDES = {
  '/model-gateway/keys': ['environments'],
  '/model-gateway/keys/{modelGatewayKey}': ['environments'],
  '/websocket-servers/{websocketServer}/applications': ['server'],
}

const restoreIncludes = () => {
  for (const [path, values] of Object.entries(RESTORED_INCLUDES)) {
    const operation = spec.paths?.[path]?.get

    if (operation === undefined) {
      continue
    }

    const parameters = (operation.parameters ??= [])

    if (parameters.some((parameter) => parameter.in === 'query' && parameter.name === 'include')) {
      continue
    }

    parameters.push({
      name: 'include',
      in: 'query',
      schema: { type: 'array', items: { type: 'string', enum: values } },
      explode: false,
    })
    fixes.includes.push(`GET ${path}: restored include=${values.join(',')}`)
  }
}

/**
 * Every `{name}` in a path template is a required path parameter, but an operation the exporter
 * gave up on declares none. Without them the typed client has nowhere to put the identifier, so
 * declare each missing one the way the spec declares the rest: a required string.
 */
const declareTemplateParameters = () => {
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    const names = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1])

    for (const [method, operation] of Object.entries(item)) {
      if (!METHODS.has(method)) {
        continue
      }

      const parameters = (operation.parameters ??= [])
      const declared = new Set(
        [...(item.parameters ?? []), ...parameters]
          .filter((p) => p.in === 'path')
          .map((p) => p.name),
      )
      const missing = names.filter((name) => !declared.has(name))

      for (const name of missing) {
        parameters.unshift({ name, in: 'path', required: true, schema: { type: 'string' } })
      }

      if (missing.length > 0) {
        fixes.pathParameters.push(`${method.toUpperCase()} ${path}: declared ${missing.join(', ')}`)
      }
    }
  }
}

const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete'])

/**
 * Every list endpoint answers with a Laravel paginator — `links`, `meta.current_page`,
 * `meta.last_page` — and not one declares the `page` that moves it. Without it the typed client
 * refuses the only way to reach anything past the first 100. `per_page` is declared too: the API
 * ignores it today (`paginate(100)` is a literal), and sending it costs nothing if that changes.
 */
const addPageParameters = () => {
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    const operation = item.get

    if (!(operation?.responses?.['200']?.description ?? '').startsWith('Paginated set')) {
      continue
    }

    const parameters = (operation.parameters ??= [])
    const declared = new Set(parameters.filter((p) => p.in === 'query').map((p) => p.name))
    const added = ['page', 'per_page'].filter((name) => !declared.has(name))

    for (const name of added) {
      parameters.push({ name, in: 'query', schema: { type: 'integer', minimum: 1 } })
    }

    if (added.length > 0) {
      fixes.pagination.push(`GET ${path}: added ${added.join(', ')}`)
    }
  }
}

/**
 * Enums that lost their name and were copied inline into each parameter. Only a named schema gets
 * a generated `*Values` array, which is what the CLI offers and checks against, so lift each one
 * back into a component and point the parameters at it.
 */
const NAMED_PARAMETER_ENUMS = { period: 'MetricPeriod' }

/**
 * The gateway offers fewer periods than a resource's metrics, so its own name keeps the first
 * enum seen from widening it to the other's.
 */
const enumName = (path, parameter) =>
  path.startsWith('/model-gateway/') && parameter === 'period'
    ? 'ModelGatewayPeriod'
    : NAMED_PARAMETER_ENUMS[parameter]

const nameParameterEnums = () => {
  const schemas = (spec.components ??= {}).schemas ?? {}

  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const [method, operation] of Object.entries(item)) {
      for (const parameter of operation?.parameters ?? []) {
        const name = enumName(path, parameter.name)
        const values = parameter.schema?.enum

        if (name === undefined || !Array.isArray(values)) {
          continue
        }

        const nonNull = values.filter((value) => value !== null)

        schemas[name] ??= { type: 'string', enum: nonNull, title: name }
        parameter.schema =
          nonNull.length === values.length
            ? { $ref: `#/components/schemas/${name}` }
            : { anyOf: [{ $ref: `#/components/schemas/${name}` }, { type: 'null' }] }
        fixes.namedEnums.push(`${method.toUpperCase()} ${path}: ${parameter.name} → ${name}`)
      }
    }
  }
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
fixRequestSchemas()
addPageParameters()
restoreResourceResponses()
restoreTopUpResponse()
restoreLogsResponse()
declareTemplateParameters()
restoreIncludes()
nameParameterEnums()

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
