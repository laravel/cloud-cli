import { CloudApiError } from '../api/errors.js'
import type { CloudClient } from '../api/client.js'
import { ApplicationModel } from '../models/application.js'
import type { Application } from '../models/types.js'
import { CloudError } from './errors.js'

/** The relationships the endpoint knows how to side-load. */
type ApplicationInclude = 'organization' | 'environments' | 'defaultEnvironment'

/**
 * Turning what someone typed into a resource.
 *
 * The API only knows ids, so a name has to be found by listing. Narrower than the PHP, which
 * catches every throwable before falling back and so hides an expired token or a dropped
 * connection behind "not found".
 */

export async function findApplication(
  client: CloudClient,
  identifier: string,
  includes: readonly ApplicationInclude[] = [],
): Promise<Application> {
  const byId = await fetch(client, identifier, includes)

  if (byId !== null) {
    return byId
  }

  const { data } = await client.GET('/applications')
  const wanted = identifier.toLowerCase()

  const match = (data?.data ?? []).find((resource) => {
    const { name, slug } = resource.attributes ?? {}

    return name?.toLowerCase() === wanted || slug?.toLowerCase() === wanted
  })

  if (match === undefined) {
    throw new CloudError(
      `Application [${identifier}] was not found. Run \`cloud application:list --json\` to see what is available.`,
      { code: 'resource_not_found' },
    )
  }

  const byName = await fetch(client, match.id, includes)

  if (byName === null) {
    throw new CloudError(`Application [${identifier}] was not found.`, {
      code: 'resource_not_found',
    })
  }

  return byName
}

/** Null only for a 404. Anything else is a real failure and belongs to the caller. */
async function fetch(
  client: CloudClient,
  id: string,
  includes: readonly ApplicationInclude[],
): Promise<Application | null> {
  try {
    const { data } = await client.GET('/applications/{application}', {
      params: { path: { application: id }, query: { include: [...includes] } },
    })

    return data === undefined ? null : ApplicationModel.fromResource(data.data, data.included)
  } catch (error) {
    if (error instanceof CloudApiError && error.isNotFound) {
      return null
    }

    throw error
  }
}
