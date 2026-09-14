/**
 * Piped input, so a secret can be fed in rather than typed and never reach shell history or the
 * process list. Port of `Support/Stdin`.
 */

/** A non-TTY stdin that is never written and never closed would otherwise block forever. */
const FIRST_CHUNK_TIMEOUT_MS = 50

export async function readPipedInput(): Promise<string | null> {
  if (process.stdin.isTTY === true) {
    return null
  }

  const chunks: Buffer[] = []
  const arrived = await new Promise<boolean>((resolve) => {
    const waiting = setTimeout(() => resolve(false), FIRST_CHUNK_TIMEOUT_MS)

    const settle = (value: boolean): void => {
      clearTimeout(waiting)
      resolve(value)
    }

    process.stdin.on('data', (chunk: Buffer) => {
      chunks.push(chunk)
      settle(true)
    })

    process.stdin.once('end', () => settle(chunks.length > 0))
    process.stdin.once('error', () => settle(false))
  })

  if (!arrived) {
    process.stdin.removeAllListeners('data')

    return null
  }

  // Something is there, so it is worth waiting for the rest of it.
  await new Promise<void>((resolve) => {
    if (process.stdin.readableEnded) {
      resolve()

      return
    }

    process.stdin.once('end', resolve)
    process.stdin.once('error', () => resolve())
  })

  const piped = Buffer.concat(chunks).toString('utf8').trim()

  return piped === '' ? null : piped
}
