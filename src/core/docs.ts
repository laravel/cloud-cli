import { CloudError } from './errors.js'
import { cloud } from './laravel-cli.js'

export type DocsResult = {
  title: string
  url: string
  /** The whole page as markdown, which is what an agent reads next. */
  markdownUrl: string
  page: string
  /** The matching section, as markdown. */
  content: string
}

/**
 * The docs are a Mintlify site, whose MCP endpoint is the one search it serves without a key.
 * It is public and stateless, so a bare `tools/call` needs no session. `CLOUD_DOCS_URL` points it
 * at the feature tests' stub; `CLOUD_BASE_URL` can't, since its docs path only redirects here.
 */
export const docsUrl = (): string =>
  (process.env.CLOUD_DOCS_URL?.trim() || 'https://laravel.com/cloud/docs').replace(/\/$/, '')

const TOOL = 'search_laravel_cloud'
const TIMEOUT_MS = 30_000

export async function searchDocs(query: string): Promise<DocsResult[]> {
  const response = await fetch(`${docsUrl()}/mcp`, {
    method: 'POST',
    headers: {
      'User-Agent': 'Laravel-Cloud-CLI',
      'Content-Type': 'application/json',
      // The endpoint refuses a client that does not take both, then answers as a stream.
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: TOOL, arguments: { query } },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error: unknown) => {
    throw new CloudError(`Could not reach the docs: ${reason(error)}`, { code: 'command_failed' })
  })

  if (!response.ok) {
    throw new CloudError(`Could not search the docs: HTTP ${response.status}.`, {
      code: 'command_failed',
    })
  }

  const message = parseMessage(await response.text())
  const result = message?.result

  if (message?.error !== undefined || result?.isError === true) {
    const reason = message?.error?.message ?? result?.content?.[0]?.text ?? 'unknown error'

    throw new CloudError(`Could not search the docs: ${reason}`, { code: 'command_failed' })
  }

  if (!Array.isArray(result?.content)) {
    throw new CloudError('Could not read the docs search results.', {
      code: 'unreadable_response',
    })
  }

  return result.content.map((item) => toResult(item.text ?? ''))
}

/** Node's fetch says only `fetch failed`; what went wrong (a refused connection, DNS) is its cause. */
function reason(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error)
  }

  return error.cause instanceof Error ? error.cause.message : error.message
}

type RpcMessage = {
  result?: { content?: { type?: string; text?: string }[]; isError?: boolean }
  error?: { message?: string }
}

/** A stream carries the answer on its `data:` lines; a plain JSON answer is the whole body. */
function parseMessage(body: string): RpcMessage | null {
  const data = body
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice('data:'.length).trim())

  for (const candidate of data.length > 0 ? data : [body]) {
    try {
      const parsed = JSON.parse(candidate) as unknown

      if (typeof parsed === 'object' && parsed !== null) {
        return parsed as RpcMessage
      }
    } catch {
      continue
    }
  }

  return null
}

/**
 * Each hit is text, not JSON: `Key: value` header lines, then `Content:`, which runs to the end.
 * A hit without a title or link means the format moved, and is refused rather than shown blank.
 */
function toResult(text: string): DocsResult {
  const marker = text.indexOf('\nContent:')
  const head = marker === -1 ? text : text.slice(0, marker)
  const content = marker === -1 ? '' : text.slice(marker + '\nContent:'.length).trim()

  const fields = new Map(
    head.split('\n').map((line) => {
      const colon = line.indexOf(':')

      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()] as const
    }),
  )

  const title = fields.get('Title') ?? ''
  const url = fields.get('Link') ?? ''

  if (title === '' || !URL.canParse(url)) {
    throw new CloudError('Could not read the docs search results.', {
      code: 'unreadable_response',
    })
  }

  return { title, url, markdownUrl: markdownUrl(url), page: fields.get('Page') ?? '', content }
}

/** Mintlify serves any page as markdown at its path plus `.md`, which is what `llms.txt` lists. */
function markdownUrl(url: string): string {
  const parsed = new URL(url)

  parsed.hash = ''
  parsed.pathname = `${parsed.pathname.replace(/\/$/, '')}.md`

  return parsed.toString()
}

export type DocsPage = {
  page: string
  title: string
  url: string
  markdown: string
}

/**
 * A page path as search hands it back (`compute`, `/resources/caches/valkey`), or a link to one,
 * since an agent holding a result's `url` should not have to cut it down first.
 */
export function pagePath(input: string): string {
  const trimmed = input.trim()
  const path = /^https?:\/\//.test(trimmed) ? new URL(trimmed).pathname : trimmed.split('#')[0]

  return (path ?? '')
    .replace(/^.*?\/docs\//, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.md$/, '')
}

export async function readDocsPage(input: string): Promise<DocsPage | null> {
  const page = pagePath(input)
  const url = `${docsUrl()}/${page}`

  const response = await fetch(`${url}.md`, {
    headers: { 'User-Agent': 'Laravel-Cloud-CLI', Accept: 'text/markdown' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error: unknown) => {
    throw new CloudError(`Could not reach the docs: ${reason(error)}`, { code: 'command_failed' })
  })

  if (response.status === 404) {
    return null
  }

  if (!response.ok) {
    throw new CloudError(`Could not read the docs: HTTP ${response.status}.`, {
      code: 'command_failed',
    })
  }

  const markdown = await response.text()
  const title = /^# (.+)$/m.exec(withoutPreamble(markdown))?.[1]?.trim() ?? page

  return { page, title, url, markdown }
}

/**
 * Every page opens with front matter and a quoted note telling agents where the index is. Both
 * are for agents; a person reading the page in the terminal starts at its title.
 */
export function withoutPreamble(markdown: string): string {
  const body = markdown.replace(/^---\n[\s\S]*?\n---\n/, '')
  const title = body.search(/^# /m)

  return title === -1 ? body.trimStart() : body.slice(title)
}

/**
 * The page and section a link goes to, when it is a link into these docs; null for anywhere else.
 *
 * Pages link to each other at `cloud.laravel.com/docs`, the docs' old home, which only redirects
 * here now, so both roots count. `laravel.com/docs` is Laravel's own documentation, not these.
 */
export function docsTarget(href: string): { page: string; anchor: string | null } | null {
  const roots = [docsUrl(), 'https://cloud.laravel.com/docs']
  const inside = roots.some((root) => href.startsWith(`${root}/`) || href.startsWith(`${root}#`))

  if (!inside) {
    return null
  }

  const page = pagePath(href)
  const hash = href.includes('#') ? href.slice(href.indexOf('#') + 1) : ''

  return page === '' ? null : { page, anchor: hash === '' ? null : decoded(hash) }
}

/** A page's own text can hold a stray `%`, which `decodeURIComponent` throws on. */
function decoded(hash: string): string {
  try {
    return decodeURIComponent(hash)
  } catch {
    return hash
  }
}

/**
 * The line the docs view leaves behind once it closes. The view runs on its own screen, so without
 * this the command's title would be all that is left, with nothing under it.
 */
export function closingLine(visit: { query: string; page: DocsPage | null } | undefined): string {
  if (visit?.page !== null && visit?.page !== undefined) {
    return `Last page read: ${visit.page.url}`
  }

  if (visit !== undefined && visit.query !== '') {
    return `Search again with \`${cloud()} docs ${visit.query}\`.`
  }

  return `Search the docs with \`${cloud()} docs <query>\`.`
}
