import { Completions as BatonCompletions } from '@laravel/baton/oclif'
import { CloudCommand, hidingOrganization } from '../core/cloud-command.js'

/** Baton's, with Cloud's global flags so its help reads like every other command's. */
export default class Completions extends BatonCompletions {
  static override baseFlags = hidingOrganization(CloudCommand.baseFlags)
}
