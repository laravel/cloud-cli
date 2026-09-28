import { Completions as NibCompletions } from '@laravel/nib/oclif'
import { CloudCommand } from '../core/cloud-command.js'

/** nib's, with Cloud's global flags so its help reads like every other command's. */
export default class Completions extends NibCompletions {
  static override baseFlags = CloudCommand.baseFlags
}
