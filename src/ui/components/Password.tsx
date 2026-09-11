import type { TextInputProps } from './TextInput.js'
import { TextInput } from './TextInput.js'

/**
 * `TextInput` with the value bulleted. Prompts keeps these as separate classes and so do we —
 * the caller asking for a password should not have to remember which character to mask with.
 */

export const PASSWORD_MASK = '•'

/** No default: a pre-filled secret nobody can read is a trap. */
export type PasswordProps = Omit<TextInputProps, 'mask' | 'defaultValue'>

export function Password(props: PasswordProps) {
  return <TextInput {...props} mask={PASSWORD_MASK} />
}
