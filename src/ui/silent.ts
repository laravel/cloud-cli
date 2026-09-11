import type { DataListEntry } from './components/DataList.js'
import type { DataTableRow } from './components/DataTable.js'
import type { Info } from './options.js'
import type { TaskLogger } from './task-log.js'
import { silentLogger } from './task-log.js'
import type { MultiSelectOption } from './components/MultiSelect.js'
import type { SelectOption } from './components/Select.js'
import type { TableRow } from './components/Table.js'

export type Ui = {
  intro: (message: string) => void
  outro: (message?: string) => void
  success: (message: string) => void
  info: (message: string) => void
  warning: (message: string) => void
  error: (message: string) => void
  answered: (label: string, value: string, info?: string) => void
  dataList: (entries: readonly DataListEntry[]) => void
  table: (options: { headers?: readonly string[]; rows: readonly TableRow[] }) => void
  codeBlock: (code: string, language?: string) => void
  text: (options: {
    label: string
    placeholder?: string
    defaultValue?: string
    hint?: string
    required?: boolean | string
    validate?: ((value: string) => string | undefined) | undefined
    transform?: ((value: string) => string) | undefined
  }) => Promise<string>
  number: (options: {
    label: string
    placeholder?: string
    defaultValue?: number
    hint?: string
    min?: number
    max?: number
    step?: number
    required?: boolean | string
    validate?: ((value: number) => string | undefined) | undefined
  }) => Promise<number | null>
  password: (options: {
    label: string
    placeholder?: string
    hint?: string
    required?: boolean | string
    validate?: ((value: string) => string | undefined) | undefined
    transform?: ((value: string) => string) | undefined
  }) => Promise<string>
  autocomplete: (options: {
    label: string
    options: readonly string[] | ((value: string) => readonly string[])
    placeholder?: string
    defaultValue?: string
    hint?: string
    required?: boolean | string
    validate?: ((value: string) => string | undefined) | undefined
    transform?: ((value: string) => string) | undefined
  }) => Promise<string>
  textarea: (options: {
    label: string
    placeholder?: string
    defaultValue?: string
    hint?: string
    required?: boolean | string
    rows?: number
    validate?: ((value: string) => string | undefined) | undefined
    transform?: ((value: string) => string) | undefined
  }) => Promise<string>
  select: (options: {
    label: string
    options: readonly SelectOption[]
    defaultValue?: string
    hint?: string
    info?: Info<SelectOption | undefined>
    scroll?: number
    searchable?: boolean
    validate?: ((value: string) => string | undefined) | undefined
  }) => Promise<string>
  confirm: (options: {
    label: string
    defaultValue?: boolean
    yes?: string
    no?: string
    hint?: string
    info?: Info<boolean>
    required?: boolean | string
    validate?: ((value: boolean) => string | undefined) | undefined
  }) => Promise<boolean>
  multiselect: (options: {
    label: string
    options: readonly MultiSelectOption[]
    defaultValues?: readonly string[]
    hint?: string
    info?: Info<readonly MultiSelectOption[]>
    scroll?: number
    searchable?: boolean
    required?: boolean | string
    validate?: ((values: readonly string[]) => string | undefined) | undefined
  }) => Promise<readonly string[]>
  runDataTable: (options: {
    title?: string | undefined
    headers: readonly string[]
    rows: readonly DataTableRow[]
    scroll?: number
    describe?:
      | ((row: DataTableRow) => {
          value: string
          info?: string | undefined
          title?: string | undefined
        })
      | undefined
  }) => Promise<number | null>
  task: <T>(
    options: { label: string; status?: string; limit?: number; keepSummary?: boolean },
    work: (log: TaskLogger) => Promise<T>,
  ) => Promise<T>
  slideIn: (message: string) => Promise<void>
  withSpinner: <T>(label: string, work: () => Promise<T>) => Promise<T>
}

/**
 * Handed back on JSON runs, which does two things at once: human chrome can never leak into
 * machine output, and Ink, React and yoga are never imported at all.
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
  table: () => {},
  codeBlock: () => {},
  text: () => Promise.resolve(''),
  password: () => Promise.resolve(''),
  number: () => Promise.resolve(null),
  autocomplete: () => Promise.resolve(''),
  textarea: () => Promise.resolve(''),
  select: () => Promise.resolve(''),
  multiselect: () => Promise.resolve([]),
  /** A headless run never destroys anything it was not explicitly told to. */
  confirm: () => Promise.resolve(false),
  runDataTable: () => Promise.resolve(null),
  task: (_options, work) => work(silentLogger),
  slideIn: () => Promise.resolve(),
  withSpinner: (_label, work) => work(),
}
