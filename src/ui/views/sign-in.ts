import { textPrompt, type Prompt } from '@laravel/baton/components'

/**
 * The wait for the browser to come back, with a text input for when it can't. A browser on another
 * machine (the CLI on a remote VM, over SSH, in a container) redirects to a localhost that is not
 * this one, but its address bar still holds the URL, code and state included.
 *
 * The view owns the keys; the caller owns both ways in. Whichever answers first ends the view, and
 * the cleanup stops the callback, so the port is free once the code is in.
 */

export type SignInOptions = {
  /** Resolves with the callback's code, or null once it gives up. Stops when `signal` aborts. */
  callback: (signal: AbortSignal) => Promise<string | null>
  /** The code in a pasted URL, or null when it is not this session's. */
  accept: (url: string) => string | null
}

type TextState = ReturnType<typeof textPrompt>['state']

export function signInPrompt({
  callback,
  accept,
}: SignInOptions): Prompt<TextState, string | null> {
  const input = textPrompt({
    label: 'Redirected URL',
    placeholder: 'http://localhost:…',
    hint: 'Browser on another machine? Paste the URL it was redirected to.',
    required: 'Paste the URL from the browser’s address bar.',
    transform: (url) => url.trim(),
    validate: (url) =>
      accept(url) === null ? 'That URL does not carry a sign-in code for this session.' : undefined,
  })

  return {
    ...input,
    keypress: (state, key, details, done) =>
      input.keypress?.(state, key, details, (url) => done(accept(url))) ?? state,
    // Nothing worth keeping: the lines that follow say who was signed in.
    answer: () => null,
    start: ({ done }) => {
      const stop = new AbortController()

      void callback(stop.signal).then(done)

      return () => stop.abort()
    },
  }
}
