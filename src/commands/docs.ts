import { Args } from '@oclif/core'
import { cli } from '@laravel/baton/oclif'
import { CloudCommand, hidingOrganization } from '../core/cloud-command.js'
import { closingLine, docsTarget, docsUrl, readDocsPage, searchDocs } from '../core/docs.js'
import { CloudError } from '../core/errors.js'
import { openUrl } from '../core/open.js'

export default class Docs extends CloudCommand {
  static override baseFlags = hidingOrganization(CloudCommand.baseFlags)

  static override description = 'Search the Laravel Cloud documentation'

  /** `cloud docs scale to zero` reads better unquoted, so every positional is the query. */
  static override strict = false

  static override args = {
    query: Args.string({ description: 'What to search for' }),
  }

  static override examples = cli('docs', 'docs scale to zero', 'docs "queue workers" --json')

  async run(): Promise<void> {
    const { argv, flags } = await this.parse(Docs)
    // The docs are public, so there is no client to connect.
    const ui = this.open('Search Docs', flags)

    const query = argv
      .filter((value): value is string => typeof value === 'string')
      .join(' ')
      .trim()

    if (this.isInteractive) {
      const visit = await ui.docs({
        query,
        search: searchDocs,
        read: readDocsPage,
        open: openUrl,
        target: docsTarget,
        root: docsUrl(),
      })

      ui.info(closingLine(visit))

      return
    }

    if (query === '') {
      throw new CloudError('Provide something to search for: `cloud docs <query>`.', {
        code: 'invalid_usage',
      })
    }

    this.respond(await searchDocs(query))
  }
}
