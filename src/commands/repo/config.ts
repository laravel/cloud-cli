import { Args, Flags } from '@oclif/core'
import ansis from 'ansis'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { getRoot, isRepo, remoteRepo } from '../../core/git.js'
import { localApplicationId, setLocalConfig } from '../../core/local-config.js'
import { OrganizationModel } from '../../models/organization.js'
import type { Application, Organization } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { fetchApplications } from '../../core/resolvers.js'
import { allOf } from '@laravel/baton/core'
import { CloudError } from '../../core/errors.js'
import { cloud } from '../../core/laravel-cli.js'

/**
 * What this repository should default to. Writes `.cloud/config.json` at the git root, which is
 * what every other command reads when it is given no application.
 */
export default class RepoConfig extends CloudCommand {
  static override description = 'Configure Laravel Cloud defaults for the current repository'

  static override args = {
    application: Args.string({ description: 'The application ID or name to use as the default' }),
  }

  static override examples = cli('repo:config', 'repo:config my-app --organization=acme')

  static override flags = {
    organization: Flags.string({
      description: 'The organization ID, name, or slug to use as the default',
    }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(RepoConfig)
    const ui = this.open('Configure Repository Defaults', flags)

    if (!(await isRepo())) {
      throw new CloudError('This directory is not a Git repository.')
    }

    if ((await getRoot()) === null) {
      throw new CloudError('Could not determine Git repository root.')
    }

    // The stored default is what this command is about to rewrite, so it is not consulted.
    const { client } = await this.connect(ui, {
      organization: flags.organization,
      ignoreLocalConfig: true,
    })

    const organization = await this.resolveOrganization(ui, client, flags.organization)
    const application = await this.selectApplication(ui, client, args.application)

    const path = await setLocalConfig({
      organization_id: organization.id,
      application_id: application.id,
    })

    ui.success(`Configuration saved to \`${path}\`.`)
  }

  /**
   * With one stored token there is nothing to choose between, so `--organization` has been ignored
   * up to here. Check it against the organization the token actually belongs to.
   */
  private async resolveOrganization(
    ui: Ui,
    client: CloudClient,
    requested?: string,
  ): Promise<Organization> {
    const organization = await ui.spin('Fetching organization...', async () => {
      const { data } = await client.GET('/meta/organization')

      return data === undefined ? null : OrganizationModel.fromResource(data.data)
    })

    if (organization === null) {
      throw new CloudError('Unable to read the organization for this API token.')
    }

    const matches =
      requested === undefined ||
      [organization.id, organization.name, organization.slug].includes(requested)

    if (!matches) {
      throw new CloudError(
        `Unable to resolve organization [${requested}]. This API token belongs to ${organization.name}. Run \`${cloud()} auth:token --list\` to see your tokens.`,
      )
    }

    return organization
  }

  private async selectApplication(
    ui: Ui,
    client: CloudClient,
    identifier?: string,
  ): Promise<Application> {
    const [applications, current, repository] = await ui.spin('Fetching applications...', () =>
      Promise.all([
        allOf((page) => fetchApplications(client, page), 'applications'),
        localApplicationId(),
        remoteRepo().catch(() => ''),
      ]),
    )

    const [sole] = applications

    if (applications.length === 0) {
      throw new CloudError('No applications found for this organization.')
    }

    if (identifier !== undefined) {
      const match = applications.find(
        (application) => application.id === identifier || application.name === identifier,
      )

      if (match === undefined) {
        throw new CloudError(
          `Unable to resolve application [${identifier}]. Run \`${cloud()} application:list --json -n\` to see available applications.`,
        )
      }

      ui.value('Application', match.name)

      return match
    }

    if (applications.length === 1 && sole !== undefined) {
      ui.value('Application', sole.name)

      return sole
    }

    if (!this.isInteractive) {
      throw new CloudError(
        `Multiple applications found. Provide an application ID or name: \`${cloud()} repo:config {application} -n\`.`,
      )
    }

    // A default already written wins; failing that, the application deployed from this checkout.
    const preselected =
      applications.find((application) => application.id === current) ??
      (repository === ''
        ? undefined
        : applications.find((application) => application.repositoryFullName === repository))

    const chosen = await ui.select({
      label: 'Application',
      defaultValue: preselected?.id ?? '',
      options: applications.map((application) => ({
        value: application.id,
        label:
          application.id === current
            ? `${application.name}${ansis.dim(' (current default)')}`
            : application.name,
      })),
    })

    const selected = applications.find((application) => application.id === chosen)

    if (selected === undefined) {
      throw new CloudError('Unable to resolve the selected application.')
    }

    return selected
  }
}
