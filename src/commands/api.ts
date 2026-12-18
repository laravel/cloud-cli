import { readFileSync } from 'node:fs'
import { writeWarningJson } from '@laravel/baton/core'
import { cli, listFlags, truncatedMessage } from '@laravel/baton/oclif'
import { Args, Flags } from '@oclif/core'
import { CloudApiError } from '../api/errors.js'
import { PER_PAGE } from '../api/pages.js'
import { oneOf } from '../api/requests.js'
import { baseUrl } from '../core/cloud.js'
import { CloudCommand } from '../core/cloud-command.js'
import { CloudError } from '../core/errors.js'
import { localApplicationId, localEnvironmentId } from '../core/local-config.js'
import type { Ui } from '../ui/headless.js'

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

type Method = (typeof METHODS)[number]

type Query = Record<string, string | string[]>

type Init = {
  params?: { query?: Query }
  body?: unknown
  headers?: Record<string, string>
  bodySerializer?: (body: unknown) => string
}

/**
 * The client with the spec's typing taken off. `openapi-fetch` types every call against the
 * spec's paths, and here the path is whatever was typed, so no type can check it. Everything else
 * — the token, idempotency keys, the redirect refusal, the error mapping — is the same client.
 */
type RawClient = {
  request(method: string, path: string, init: Init): Promise<{ data?: unknown; response: Response }>
}

type Document = {
  data?: unknown
  included?: unknown
  meta?: { current_page?: unknown; last_page?: unknown; total?: unknown }
}

export default class Api extends CloudCommand {
  static override description =
    'Make an authenticated request to the Laravel Cloud API and print the response'

  static override examples = cli(
    'api',
    'api /applications',
    'api /applications --paginate --fields=data',
    'api /environments/{environment}/commands -F command="php artisan about"',
    'api /caches/cache-1 -X PATCH -F config[maxmemory_policy]=allkeys-lru',
    'api /caches/cache-1 -X DELETE --force',
  )

  static override args = {
    endpoint: Args.string({
      description:
        'A path under /api, such as /applications. {application} and {environment} are filled in from .cloud/config.json',
      required: true,
    }),
  }

  static override flags = {
    ...listFlags,
    method: Flags.string({
      char: 'X',
      description: 'GET, POST, PUT, PATCH or DELETE (default: GET, or POST when a field is given)',
    }),
    'raw-field': Flags.string({
      char: 'f',
      description: 'A string field, key=value (repeatable; key[sub] and key[] nest)',
      multiple: true,
    }),
    field: Flags.string({
      char: 'F',
      description:
        'A typed field, key=value: true, false, null and numbers are converted, @file reads a file and @- reads stdin (repeatable)',
      multiple: true,
    }),
    header: Flags.string({
      char: 'H',
      description: 'A request header, key:value (repeatable)',
      multiple: true,
    }),
    input: Flags.string({
      description: 'A file to send as the request body, or - for stdin; fields go to the query',
    }),
    paginate: Flags.boolean({
      description: 'Fetch every page and merge them into one document (GET only)',
    }),
    include: Flags.boolean({
      char: 'i',
      description: 'Include the status and response headers',
    }),
    silent: Flags.boolean({ description: 'Do not print the response body' }),
    force: Flags.boolean({ description: 'Skip the confirmation for DELETE' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Api)

    // Everything that can be refused is refused before a token is chosen or a request is sent.
    const fields = [
      ...(flags['raw-field'] ?? []).map((pair) => field(pair, '-f')),
      ...(await Promise.all((flags.field ?? []).map(async (pair) => typed(field(pair, '-F'))))),
    ]

    const method = methodFrom(flags.method, fields.length > 0 || flags.input !== undefined)

    if (flags.paginate && method !== 'GET') {
      throw new CloudError('--paginate only works with GET.', { code: 'invalid_usage' })
    }

    const { path, query } = await endpoint(args.endpoint)
    const headers = Object.fromEntries((flags.header ?? []).map(header))
    const body = flags.input === undefined ? undefined : await readInput(flags.input)

    // GET and DELETE carry fields in the query, as does a request whose body is `--input`.
    const inQuery = method === 'GET' || method === 'DELETE' || body !== undefined

    const init: Init = {
      params: { query: inQuery ? { ...query, ...flatten(fields) } : query },
      ...(Object.keys(headers).length === 0 ? {} : { headers }),
      ...(body !== undefined
        ? { body, bodySerializer: (raw: unknown) => raw as string }
        : inQuery
          ? {}
          : { body: nest(fields) }),
    }

    const { ui, client } = await this.begin('API Request', flags)
    const raw = client as unknown as RawClient
    const request = `${method} ${path}`

    if (method === 'DELETE') {
      await this.confirmDestructive(ui, `Send \`${request}\`?`)
    }

    try {
      const answer = flags.paginate
        ? await this.paginate(raw, path, init, ui)
        : await ui.spin(`Sending \`${request}\`...`, () => raw.request(method, path, init))

      const { status, headers: received } = answer.response
      const payload = flags.include
        ? { status, headers: headerMap(received), body: answer.data ?? null }
        : (answer.data ?? null)

      if (!flags.silent) {
        this.emitJson(payload)
        this.show(ui, request, answer.data, flags.include ? { status, headers: received } : null)
      }

      ui.success(`\`${request}\` returned ${status}.`)
    } catch (error) {
      // The API's own words about what went wrong are the most useful thing to hand back.
      if (error instanceof CloudApiError && error.body !== undefined && !flags.silent) {
        this.emitJson(flags.include ? { status: error.status, body: error.body } : error.body)
        this.show(ui, request, error.body, null, 'failure')
      }

      throw error
    }
  }

  /** The body as a person reads it, masked the way the JSON is. */
  private show(
    ui: Ui,
    request: string,
    body: unknown,
    included: { status: number; headers: Headers } | null,
    state?: 'failure',
  ): void {
    if (this.jsonEnabled()) {
      return
    }

    if (included !== null) {
      const lines = Object.entries(headerMap(included.headers)).map(
        ([name, value]) => `${name}: ${value}`,
      )

      ui.codeBlock([`HTTP ${included.status}`, ...lines].join('\n'), 'output', {
        title: 'Response headers',
      })
    }

    if (body === undefined) {
      return
    }

    // A response is output, not code: Baton titles every code block "Code" and drops its state.
    ui.codeBlock(JSON.stringify(this.maskForOutput(body), null, 2), 'result', {
      title: request,
      fit: true,
      ...(state === undefined ? {} : { state }),
    })
  }

  /**
   * Walks Laravel's page numbers from `meta`, never `links.next`: following an absolute URL out of
   * a response would send the token wherever it points. A document with no `last_page` is the only
   * page, as in `toPage`, so a walk can't run forever.
   */
  private async paginate(
    client: RawClient,
    path: string,
    init: Init,
    ui: Ui,
  ): Promise<{ data: unknown; response: Response }> {
    const query = init.params?.query ?? {}
    const start = Math.max(1, Number(query.page ?? 1) || 1)
    let lastPage: number | null = null

    const fetchPage = async (n: number): Promise<{ document: Document; response: Response }> => {
      const label =
        lastPage === null ? `Fetching page ${n}...` : `Fetching page ${n} of ${lastPage}...`

      const answer = await ui.spin(label, () =>
        client.request('GET', path, {
          ...init,
          params: { query: { per_page: String(PER_PAGE), ...query, page: String(n) } },
        }),
      )

      return { document: (answer.data ?? {}) as Document, response: answer.response }
    }

    const first = await fetchPage(start)
    let response = first.response
    const last = first.document.meta?.last_page

    if (!Array.isArray(first.document.data) || typeof last !== 'number') {
      return { data: first.document, response }
    }

    lastPage = last

    const included = new Map<string, unknown>()

    const keep = (document: Document): void => {
      for (const resource of Array.isArray(document.included) ? document.included : []) {
        const { type, id } = (resource ?? {}) as { type?: unknown; id?: unknown }

        included.set(`${String(type)}:${String(id)}`, resource)
      }
    }

    keep(first.document)

    const source = this.listing<unknown>(async (page) => {
      const current = start + page - 1
      const { document, response: latest } = page === 1 ? first : await fetchPage(current)

      if (page !== 1) {
        response = latest
        keep(document)
      }

      return {
        items: Array.isArray(document.data) ? [...(document.data as unknown[])] : [],
        last: current >= last,
        total: typeof document.meta?.total === 'number' ? document.meta.total : null,
      }
    })

    await source.all()

    if (source.truncated) {
      const message = truncatedMessage(source.items.length, source.total, !this.jsonEnabled())

      if (this.jsonEnabled()) {
        writeWarningJson(message)
      } else {
        ui.info(message)
      }
    }

    return {
      data: {
        data: source.items,
        ...(included.size === 0 ? {} : { included: [...included.values()] }),
      },
      response,
    }
  }
}

function headerMap(headers: Headers): Record<string, string> {
  const map: Record<string, string> = {}

  headers.forEach((value, name) => {
    map[name] = value
  })

  return map
}

function methodFrom(flag: string | undefined, sendsSomething: boolean): Method {
  if (flag === undefined) {
    return sendsSomething ? 'POST' : 'GET'
  }

  const method = oneOf(METHODS, flag.toUpperCase())

  if (method === undefined) {
    throw new CloudError(`--method must be one of: ${METHODS.join(', ')}.`, {
      code: 'invalid_usage',
    })
  }

  return method
}

/**
 * The path under `/api`, its placeholders filled, its query split off for the client to write.
 * A full URL is taken only on the API's own origin, so the token never leaves for another host.
 */
async function endpoint(input: string): Promise<{ path: string; query: Query }> {
  let target = input.trim()

  if (/^https?:\/\//i.test(target)) {
    const url = new URL(target)
    const origin = new URL(baseUrl()).origin

    if (url.origin !== origin) {
      throw new CloudError(
        `Only ${origin} can be called, since your API token is sent with the request.`,
        { code: 'invalid_usage' },
      )
    }

    target = `${url.pathname}${url.search}`
  }

  const split = target.indexOf('?')
  const search = split === -1 ? '' : target.slice(split + 1)
  let path = split === -1 ? target : target.slice(0, split)

  path = path.startsWith('/') ? path : `/${path}`
  path = path === '/api' || path.startsWith('/api/') ? path.slice(4) || '/' : path

  for (const [placeholder, read, hint] of [
    ['{application}', localApplicationId, 'application_id'],
    ['{environment}', localEnvironmentId, 'environment_id'],
  ] as const) {
    if (!path.includes(placeholder)) {
      continue
    }

    const id = await read()

    if (id === null) {
      throw new CloudError(
        `\`${placeholder}\` needs an ${hint} in .cloud/config.json. Run \`cloud repo:config\` to link this directory.`,
        { code: 'invalid_usage' },
      )
    }

    path = path.replaceAll(placeholder, encodeURIComponent(id))
  }

  const unfilled = /\{[^/}]*\}/.exec(path)

  if (unfilled !== null) {
    throw new CloudError(
      `\`${unfilled[0]}\` is not a placeholder the CLI can fill. Only \`{application}\` and \`{environment}\` are.`,
      { code: 'invalid_usage' },
    )
  }

  return { path, query: flatten([...new URLSearchParams(search).entries()]) }
}

function field(pair: string, flag: string): [string, string] {
  const split = pair.indexOf('=')

  if (split < 1) {
    throw new CloudError(`${flag} takes key=value, not \`${pair}\`.`, { code: 'invalid_usage' })
  }

  return [pair.slice(0, split), pair.slice(split + 1)]
}

function header(pair: string): [string, string] {
  const split = pair.indexOf(':')

  if (split < 1) {
    throw new CloudError(`-H takes key:value, not \`${pair}\`.`, { code: 'invalid_usage' })
  }

  return [pair.slice(0, split).trim(), pair.slice(split + 1).trim()]
}

/** gh's typing: literals and numbers become JSON values, `@` reads a file or stdin. */
async function typed([key, value]: [string, string]): Promise<[string, unknown]> {
  if (value === 'true' || value === 'false') {
    return [key, value === 'true']
  }

  if (value === 'null') {
    return [key, null]
  }

  if (/^-?\d+(\.\d+)?$/.test(value)) {
    return [key, Number(value)]
  }

  if (value.startsWith('@')) {
    return [key, await readInput(value.slice(1))]
  }

  return [key, value]
}

async function readInput(source: string): Promise<string> {
  if (source !== '-') {
    try {
      return readFileSync(source, 'utf8')
    } catch {
      throw new CloudError(`Could not read \`${source}\`.`, { code: 'invalid_usage' })
    }
  }

  const chunks: Buffer[] = []

  for await (const chunk of process.stdin) {
    chunks.push(Buffer.from(chunk as Uint8Array))
  }

  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Fields as query parameters, keys kept as typed: Laravel reads `config[timezone]=UTC` and
 * repeated `ids[]` itself, and `serializeQuery` repeats a `[]` key. Any other repeat keeps the last.
 */
function flatten(fields: readonly (readonly [string, unknown])[]): Query {
  const query: Query = {}

  for (const [key, value] of fields) {
    if (value === null) {
      continue
    }

    const text = String(value)
    const existing = query[key]

    query[key] = key.endsWith('[]') ? [...(Array.isArray(existing) ? existing : []), text] : text
  }

  return query
}

/** Fields as a JSON body, with Laravel's brackets read as nesting: `a[b]=1`, `ids[]=x`. */
function nest(fields: readonly (readonly [string, unknown])[]): Record<string, unknown> {
  const body: Record<string, unknown> = {}

  for (const [key, value] of fields) {
    if (!/^[^[\]]+(\[[^\]]*\])*$/.test(key)) {
      throw new CloudError(`\`${key}\` is not a field name.`, { code: 'invalid_usage' })
    }

    const parts = (key.match(/^[^[]+|\[[^\]]*\]/g) ?? []).map((part) =>
      part.replace(/^\[|\]$/g, ''),
    )

    let node: Record<string, unknown> | unknown[] = body

    for (const [index, part] of parts.entries()) {
      const isLast = index === parts.length - 1
      const next = parts[index + 1]

      if (Array.isArray(node)) {
        if (isLast) {
          node.push(value)

          break
        }

        const child: Record<string, unknown> | unknown[] = next === '' ? [] : {}

        node.push(child)
        node = child

        continue
      }

      if (isLast) {
        node[part] = value

        break
      }

      const existing = node[part]

      node[part] =
        typeof existing === 'object' && existing !== null ? existing : next === '' ? [] : {}
      node = node[part] as Record<string, unknown> | unknown[]
    }
  }

  return body
}
