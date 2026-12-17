import { Args } from '@oclif/core'
import { cli } from '@laravel/baton/oclif'
import { CloudCommand, hidingOrganization } from '../../core/cloud-command.js'
import {
  closingLine,
  docsTarget,
  docsUrl,
  pagePath,
  readDocsPage,
  searchDocs,
} from '../../core/docs.js'
import { CloudError } from '../../core/errors.js'
import { openUrl } from '../../core/open.js'

export default class DocsRead extends CloudCommand {
  static override baseFlags = hidingOrganization(CloudCommand.baseFlags)

  static override description = 'Read a page of the Laravel Cloud documentation'

  static override args = {
    page: Args.string({
      description: 'The page path, as `docs` returns it (compute, resources/caches/valkey)',
      required: true,
    }),
  }

  static override examples = cli('docs:read', 'docs:read compute', 'docs:read compute --json')

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DocsRead)
    // The docs are public, so there is no client to connect.
    const ui = this.open('Read Docs', flags)

    if (pagePath(args.page) === '') {
      throw new CloudError('Provide a page to read: `cloud docs:read <page>`.', {
        code: 'invalid_usage',
      })
    }

    const page = await ui.spin('Fetching page...', () => readDocsPage(args.page))

    if (page === null) {
      throw new CloudError(
        `No docs page \`${pagePath(args.page)}\`. Find one with \`cloud docs <query>\`.`,
        { code: 'resource_not_found' },
      )
    }

    this.respond(page)

    const visit = await ui.docs({
      page,
      search: searchDocs,
      read: readDocsPage,
      open: openUrl,
      target: docsTarget,
      root: docsUrl(),
    })

    ui.info(closingLine(visit ?? { query: '', page }))
  }
}
