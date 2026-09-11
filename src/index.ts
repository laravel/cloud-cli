/**
 * oclif's `strategy: 'explicit'` reads this instead of scanning the filesystem, which is what
 * lets the CLI be bundled into a single file and keeps startup off the disk.
 */
import ApplicationGet from './commands/application/get.js'
import ApplicationList from './commands/application/list.js'
import { PLAYGROUND_COMMANDS } from './commands/playground.js'

export const COMMANDS = {
  'application:get': ApplicationGet,
  'application:list': ApplicationList,
  ...PLAYGROUND_COMMANDS,
}
