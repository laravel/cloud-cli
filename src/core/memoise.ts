/**
 * Runs the work once and hands every later caller the same promise.
 *
 * A resolver's parent — the cluster a database is in, the environment an instance belongs to — is
 * looked up lazily, because an identifier that is already an id needs no parent at all. But it is
 * looked up from more than one place once it is needed, and resolving it may ask a question. Twice
 * is one question too many.
 */
export function memoise<T>(work: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined

  return () => {
    pending ??= work()

    return pending
  }
}
