import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { byVersion } from './database-types.js'

const DAY = 24 * 60 * 60 * 1000

export const DEFAULT_REGISTRY = 'https://registry.npmjs.org'

export const latestUrl = (registry: string, name: string): string =>
  `${registry.replace(/\/$/, '')}/${name}/latest`

/** What the last background check found, or nothing when none has finished. */
export type LastCheck = { latest: string; checkedAt: number }

export function readLastCheck(file: string): LastCheck | null {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<LastCheck>

    return typeof parsed.latest === 'string' && typeof parsed.checkedAt === 'number'
      ? { latest: parsed.latest, checkedAt: parsed.checkedAt }
      : null
  } catch {
    return null
  }
}

/** The newer version to tell a person about, at most once a day. */
export function newerToMention(
  check: LastCheck | null,
  current: string,
  lastNoticeAt: number | null,
  now: number,
): string | null {
  if (check === null || byVersion(check.latest, current) <= 0) {
    return null
  }

  return lastNoticeAt !== null && now - lastNoticeAt < DAY ? null : check.latest
}

export const needsCheck = (check: LastCheck | null, now: number): boolean =>
  check === null || now - check.checkedAt >= DAY

/**
 * In a detached child, so the registry never holds up a command or keeps the process alive after
 * it ends. The answer is read on a later run.
 */
const CHECK = `
const [, url, file] = process.argv
fetch(url, { signal: AbortSignal.timeout(10000) })
  .then((response) => (response.ok ? response.json() : null))
  .then((body) => {
    if (typeof body?.version === 'string') {
      require('node:fs').mkdirSync(require('node:path').dirname(file), { recursive: true })
      require('node:fs').writeFileSync(file, JSON.stringify({ latest: body.version, checkedAt: Date.now() }))
    }
  })
  .catch(() => {})
`

/**
 * For a person at a terminal: say once a day when a newer version is out, and start a check in the
 * background when the last one is a day old. Never fails the command it runs under.
 */
export function updateNotice(options: {
  cacheDir: string
  name: string
  current: string
  registry: string
  now?: number
}): string | null {
  const now = options.now ?? Date.now()
  const checkFile = join(options.cacheDir, 'latest-version.json')
  const noticeFile = join(options.cacheDir, 'last-update-notice')

  try {
    const check = readLastCheck(checkFile)

    if (needsCheck(check, now)) {
      spawn(process.execPath, ['-e', CHECK, latestUrl(options.registry, options.name), checkFile], {
        detached: process.platform !== 'win32',
        stdio: 'ignore',
      }).unref()
    }

    const newer = newerToMention(check, options.current, lastNoticeAt(noticeFile), now)

    if (newer !== null) {
      mkdirSync(options.cacheDir, { recursive: true })
      writeFileSync(noticeFile, '')
    }

    return newer
  } catch {
    return null
  }
}

function lastNoticeAt(file: string): number | null {
  try {
    return statSync(file).mtimeMs
  } catch {
    return null
  }
}
