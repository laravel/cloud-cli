/**
 * oclif's `strategy: 'explicit'` reads this instead of scanning the filesystem, which is what
 * lets the CLI be bundled into a single file and keeps startup off the disk.
 */
import ApplicationCreate from './commands/application/create.js'
import ApplicationDelete from './commands/application/delete.js'
import ApplicationGet from './commands/application/get.js'
import ApplicationList from './commands/application/list.js'
import ApplicationUpdate from './commands/application/update.js'
import EnvironmentGet from './commands/environment/get.js'
import EnvironmentList from './commands/environment/list.js'
import { PLAYGROUND_COMMANDS } from './commands/playground.js'

export const COMMANDS = {
  'application:create': ApplicationCreate,
  'application:delete': ApplicationDelete,
  'application:get': ApplicationGet,
  'application:list': ApplicationList,
  'application:update': ApplicationUpdate,
  'environment:get': EnvironmentGet,
  'environment:list': EnvironmentList,
  ...PLAYGROUND_COMMANDS,
}
