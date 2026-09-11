import type { DataListEntry } from './components/DataList.js'

/**
 * The human output surface, declared once so both implementations must satisfy it.
 */
export type Ui = {
  intro: (message: string) => void
  outro: (message?: string) => void
  success: (message: string) => void
  info: (message: string) => void
  warning: (message: string) => void
  error: (message: string) => void
  answered: (label: string, value: string, info?: string) => void
  dataList: (entries: readonly DataListEntry[]) => void
  withSpinner: <T>(label: string, work: () => Promise<T>) => Promise<T>
}

/**
 * Every call a no-op.
 *
 * `CloudCommand.ui()` hands this back on JSON runs, which does two things at once: human chrome
 * can never leak into machine output, and Ink, React and yoga are never imported at all. It
 * replaces the PHP's `SuppressOutputIfJson` middleware and its `Renderer::$suppressOutput` static.
 */
export const silentUi: Ui = {
  intro: () => {},
  outro: () => {},
  success: () => {},
  info: () => {},
  warning: () => {},
  error: () => {},
  answered: () => {},
  dataList: () => {},
  withSpinner: (_label, work) => work(),
}
