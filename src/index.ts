/**
 * oclif's `strategy: 'explicit'` reads this instead of scanning the filesystem, which is what
 * lets the CLI be bundled into a single file and keeps startup off the disk.
 */
import ApplicationCreate from './commands/application/create.js'
import ApplicationDelete from './commands/application/delete.js'
import ApplicationGet from './commands/application/get.js'
import ApplicationList from './commands/application/list.js'
import ApplicationUpdate from './commands/application/update.js'
import EnvironmentCreate from './commands/environment/create.js'
import EnvironmentDelete from './commands/environment/delete.js'
import EnvironmentGet from './commands/environment/get.js'
import EnvironmentList from './commands/environment/list.js'
import EnvironmentUpdate from './commands/environment/update.js'
import { PLAYGROUND_COMMANDS } from './commands/playground.js'

export const COMMANDS = {
  'application:create': ApplicationCreate,
  'application:delete': ApplicationDelete,
  'application:get': ApplicationGet,
  'application:list': ApplicationList,
  'application:update': ApplicationUpdate,
  'environment:create': EnvironmentCreate,
  'environment:delete': EnvironmentDelete,
  'environment:get': EnvironmentGet,
  'environment:list': EnvironmentList,
  'environment:update': EnvironmentUpdate,
  ...PLAYGROUND_COMMANDS,
}
