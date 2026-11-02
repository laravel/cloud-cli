import type { Page } from '@laravel/baton/core'

/**
 * The wire half of pagination: what to ask for, and Laravel's paginator read into Baton's `Page`.
 * Walking the pages is Baton's `listing`.
 */

/** What every list endpoint serves today, whatever `per_page` asks for. */
export const PER_PAGE = 100

/**
 * `per_page` goes too, though the API ignores it: asking for the size we already get costs nothing
 * and keeps working the day it is honored.
 */
export const pageQuery = (page: number): { page: number; per_page: number } => ({
  page,
  per_page: PER_PAGE,
})

type Paginated<R> = {
  data?: readonly R[]
  meta?: { current_page?: number; last_page?: number; total?: number }
}

/**
 * A response with no `meta` is treated as the only page. A missing `last_page` must not read as
 * "more to come", or a walk over an endpoint that stopped paginating would never end.
 */
export function toPage<R, T>(document: Paginated<R> | undefined, map: (resource: R) => T): Page<T> {
  const items = (document?.data ?? []).map(map)
  const meta = document?.meta
  const current = meta?.current_page
  const lastPage = meta?.last_page

  return {
    items,
    last: current === undefined || lastPage === undefined || current >= lastPage,
    total: meta?.total ?? null,
  }
}
