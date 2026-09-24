import { stripVTControlCharacters } from 'node:util'

// Everything below U+0020 except tab and newline, DEL, and the C1 range. A lone ESC or a C1 CSI
// that `stripVTControlCharacters` did not recognize as part of a sequence is still a control.
// oxlint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g

// oxlint-disable-next-line no-control-regex
const ANY_CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/

/**
 * A string with nothing in it a terminal would act on.
 *
 * API strings reach the screen — a log line any visitor to a deployed app can put there, command
 * output, resource names — and a terminal obeys what they carry: OSC 52 writes the clipboard,
 * OSC 8 draws a link that opens somewhere other than it says, and a cursor move overwrites what
 * was printed above it. Whole sequences go first so their parameters do not linger as text.
 */
export function printable(text: string): string {
  if (!ANY_CONTROL.test(text)) {
    return text
  }

  return stripVTControlCharacters(text).replace(CONTROL, '')
}
