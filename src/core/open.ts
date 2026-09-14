/**
 * Handing something to the desktop. `open` gets darwin, win32, linux and WSL right, which the
 * PHP's `rundll32` branch does not.
 */

export async function openUrl(url: string): Promise<void> {
  const { default: open } = await import('open')

  await open(url).catch(() => undefined)
}

/** Shows the file in Finder or Explorer, rather than opening it. */
export async function revealFile(path: string): Promise<void> {
  const { default: open } = await import('open')

  if (process.platform === 'darwin') {
    const { execa } = await import('execa')

    await execa('open', [path, '-R'], { reject: false })

    return
  }

  if (process.platform === 'win32') {
    const { execa } = await import('execa')

    await execa('explorer', [`/select,${path}`], { reject: false })

    return
  }

  await open(path.slice(0, path.lastIndexOf('/'))).catch(() => undefined)
}
