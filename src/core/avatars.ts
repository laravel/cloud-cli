import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Ui } from '../ui/headless.js'
import { getRoot } from './git.js'

/**
 * Finding an icon in the project to use as the application's avatar. Port of
 * `Concerns\HandlesAvatars`.
 *
 * One divergence, and it is forced: the PHP converts an `.ico` or `.svg` through Imagick, and Node
 * has no equivalent without a native dependency that would fight a compiled binary. Those two are
 * therefore not offered — which is exactly what the PHP itself does when Imagick is absent, so the
 * behaviour is one the API already sees.
 */

/** In the order the PHP looks for them. */
const CANDIDATES = [
  'favicon.png',
  'favicon.svg',
  'apple-touch-icon.png',
  'favicon.ico',
  'favicon.jpg',
  'favicon.jpeg',
]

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
 * Icons under `public/` that are worth offering, newest-looking first. `root` is the directory to
 * search from — the git root, unless a command knows the application lives in a subdirectory.
 */
export async function avatarCandidates(root?: string): Promise<string[]> {
  const base = root ?? (await getRoot())

  if (base === null) {
    return []
  }

  return CANDIDATES.map((name) => join(base, 'public', name))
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

export type Avatar = { bytes: Uint8Array; extension: string }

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
    return { bytes: readFileSync(path), extension }
  }

  const response = await fetch(path)

  if (!response.ok) {
    throw new Error(`Could not download the avatar from ${path}: HTTP ${response.status}`)
  }

  return { bytes: new Uint8Array(await response.arrayBuffer()), extension }
}
