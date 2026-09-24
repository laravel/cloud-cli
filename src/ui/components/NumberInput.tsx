import { Text } from './Text.js'
import type { Edit } from '../edit.js'
import type { TextInputProps } from './TextInput.js'
import { TextInput } from './TextInput.js'

/**
 * `TextInput` that only accepts a number: the arrow keys step it, and `▲▼` in the box show which
 * way there is left to go.
 */

/** No mask, and the caller's `validate` is given a number rather than the typed string. */
export type NumberInputProps = Omit<TextInputProps, 'mask' | 'onKey' | 'trailing' | 'validate'> & {
  min?: number | undefined
  max?: number | undefined
  step?: number | undefined
  validate?: ((value: number) => string | undefined) | undefined
}

/**
 * `Number('')` is 0 and `Number(' ')` is 0, so the blank check comes first. Everything else that
 * survives `Number` — `1e3`, `-4`, `1.5` — is a number as far as a person is concerned.
 */
export const isNumeric = (value: string): boolean =>
  value.trim() !== '' && Number.isFinite(Number(value))

function Arrows({
  value,
  min,
  max,
}: {
  value: string
  min?: number | undefined
  max?: number | undefined
}) {
  const current = isNumeric(value) ? Number(value) : undefined
  const atMin = current !== undefined && min !== undefined && current <= min
  const atMax = current !== undefined && max !== undefined && current >= max

  return (
    <Text>
      <Text {...(atMax ? { dimColor: true } : { color: 'cyan' })}>▲</Text>
      <Text {...(atMin ? { dimColor: true } : { color: 'cyan' })}>▼</Text>
      {/* The box pads its left edge by two; this is the right edge's share of it. */}
      <Text> </Text>
    </Text>
  )
}

export function NumberInput({ min, max, step = 1, validate, ...props }: NumberInputProps) {
  const clamp = (value: number): number =>
    Math.min(max ?? Number.MAX_SAFE_INTEGER, Math.max(min ?? Number.MIN_SAFE_INTEGER, value))

  /** Stepping an empty field starts at the nearest bound, so one press always lands in range. */
  const stepBy = (current: Edit, delta: number): Edit => {
    if (!isNumeric(current.value)) {
      const start = delta > 0 ? (min ?? 1) : (max ?? 0)

      return { value: String(start), cursor: String(start).length }
    }

    const next = String(clamp(Math.trunc(Number(current.value)) + delta))

    return { value: next, cursor: next.length }
  }

  const check = (value: string): string | undefined => {
    if (value.trim() === '') {
      return undefined
    }

    if (!isNumeric(value)) {
      return 'Must be a number.'
    }

    const current = Number(value)

    if (min !== undefined && current < min) {
      return `Must be at least ${min}.`
    }

    if (max !== undefined && current > max) {
      return `Must be at most ${max}.`
    }

    return validate?.(current)
  }

  return (
    <TextInput
      {...props}
      validate={check}
      onKey={(current, _input, key) => {
        if (key.upArrow) {
          return stepBy(current, step)
        }

        if (key.downArrow) {
          return stepBy(current, -step)
        }

        return null
      }}
      trailing={(value) => <Arrows value={value} min={min} max={max} />}
    />
  )
}
