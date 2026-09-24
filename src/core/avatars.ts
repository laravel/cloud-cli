import type { CloudClient } from '../api/client.js'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Ui } from '../ui/headless.js'
import { getRoot } from './git.js'
import { detectProject, type Project } from './project.js'

/**
 * Finding an icon in the project to use as the application's avatar.
 *
 * Only what the API takes directly is offered. Converting an `.ico` or `.svg` would mean a native
 * image dependency, which would fight a compiled binary for the sake of two file extensions.
 */

/** In the order they are offered. */
const CANDIDATES = [
  'favicon.png',
  'favicon.svg',
  'apple-touch-icon.png',
  'favicon.ico',
  'favicon.jpg',
  'favicon.jpeg',
]

/** Next.js's own names for an icon in the `app` directory, which it serves in place of a favicon. */
const NEXT_CANDIDATES = ['icon.png', 'apple-icon.png', 'icon.jpg', 'icon.jpeg', ...CANDIDATES]

/** Where each kind of project keeps its public files, most specific first. */
function iconDirectories(project: Project | null): Array<[string, readonly string[]]> {
  if (project?.framework === 'nextjs') {
    return [
      ['app', NEXT_CANDIDATES],
      ['src/app', NEXT_CANDIDATES],
      ['public', CANDIDATES],
    ]
  }

  if (project?.runtime === 'python') {
    return [['static', CANDIDATES]]
  }

  if (project?.runtime === 'go') {
    return [
      ['static', CANDIDATES],
      ['public', CANDIDATES],
      ['assets', CANDIDATES],
    ]
  }

  return [['public', CANDIDATES]]
}

/** What the API takes directly; everything else would need converting. */
const UPLOADABLE = new Set(['.png', '.jpg', '.jpeg', '.webp'])

/** Laravel's own icons, shipped so a stock favicon is not offered as though someone chose it. */
const STOCK = fileURLToPath(new URL('../../assets/stock-avatars', import.meta.url))

const digest = (path: string): string => createHash('md5').update(readFileSync(path)).digest('hex')

/** Identical to the icon a fresh Laravel app ships with, so not worth offering. */
function isStock(path: string): boolean {
  const shipped = join(STOCK, path.split('/').pop() ?? '')

  return existsSync(shipped) && digest(shipped) === digest(path)
}

/**
 * Icons in the project's public files that are worth offering, newest-looking first. `root` is the
 * directory to search from — the git root, unless a command knows the application lives in a
 * subdirectory.
 */
export async function avatarCandidates(root?: string): Promise<string[]> {
  const base = root ?? (await getRoot())

  if (base === null) {
    return []
  }

  const directories = iconDirectories(await detectProject(base))

  return directories
    .flatMap(([directory, names]) => names.map((name) => join(base, directory, name)))
    .filter((path) => existsSync(path))
    .filter((path) => UPLOADABLE.has(extname(path).toLowerCase()))
    .filter((path) => !isStock(path))
}

/**
 * The icon to use, as a path or a URL. An icon already in the repository is offered first and
 * `Custom` falls through to the same free-text prompt a repository with no icons goes straight to.
 */
export async function selectAvatar(ui: Ui, root?: string): Promise<string> {
  const base = root ?? (await getRoot())
  const candidates = await avatarCandidates(base ?? undefined)

  if (candidates.length > 0) {
    const chosen = await ui.select({
      label: 'Avatar',
      options: [
        ...candidates.map((path) => ({
          value: path,
          label: base === null ? path : relative(base, path),
        })),
        { value: CUSTOM, label: 'Custom' },
      ],
    })

    if (chosen !== CUSTOM) {
      return chosen
    }
  }

  return ui.text({
    label: 'Avatar',
    required: true,
    hint: 'Path or URL to the avatar image',
    validate: (value) => (existsSync(value) || isUrl(value) ? undefined : 'Invalid path or URL'),
  })
}

const CUSTOM = 'custom'

function isUrl(value: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

// `ArrayBuffer`, not `ArrayBufferLike`: Node's `Blob` refuses a view that might sit on a
// `SharedArrayBuffer`, and a `Buffer` from `readFileSync` is typed as one.
export type Avatar = { bytes: Uint8Array<ArrayBuffer>; extension: string }

/** The bytes to upload, from a local path or a URL — both of which the prompt accepts. */
export async function loadAvatar(path: string): Promise<Avatar> {
  const extension = extname(isUrl(path) ? new URL(path).pathname : path)
    .toLowerCase()
    .replace('.', '')

  if (!UPLOADABLE.has(`.${extension}`)) {
    throw new Error(
      `Cannot upload a .${extension} avatar. Use one of: ${[...UPLOADABLE].join(', ')}`,
    )
  }

  if (!isUrl(path)) {
    return { bytes: new Uint8Array(readFileSync(path)), extension }
  }

  const response = await fetch(path)

  if (!response.ok) {
    throw new Error(`Could not download the avatar from ${path}: HTTP ${response.status}`)
  }

  return { bytes: new Uint8Array(await response.arrayBuffer()), extension }
}

/**
 * The avatar is a **second request** after the application is created or patched, and multipart —
 * so the global JSON content type has to come back off (`null` removes a header in
 * `openapi-fetch`) and `fetch` writes its own with the boundary on it.
 */
export async function uploadAvatar(
  client: CloudClient,
  applicationId: string,
  path: string,
): Promise<void> {
  const { bytes, extension } = await loadAvatar(path)

  await client.POST('/applications/{application}/avatar', {
    params: { path: { application: applicationId } },
    body: { avatar: new Blob([bytes]) },
    bodySerializer: (body) => {
      const form = new FormData()

      form.append('avatar', body.avatar, `avatar.${extension}`)

      return form
    },
    headers: { 'Content-Type': null },
  })
}
