/**
 * oclif's `strategy: 'explicit'` reads this instead of scanning the filesystem, which is what
 * lets the CLI be bundled into a single file and keeps startup off the disk.
 */
import ApplicationCreate from './commands/application/create.js'
import ApplicationDelete from './commands/application/delete.js'
import ApplicationGet from './commands/application/get.js'
import ApplicationList from './commands/application/list.js'
import ApplicationUpdate from './commands/application/update.js'
import CacheGet from './commands/cache/get.js'
import CacheList from './commands/cache/list.js'
import DatabaseClusterGet from './commands/database-cluster/get.js'
import DatabaseClusterList from './commands/database-cluster/list.js'
import DeploymentGet from './commands/deployment/get.js'
import DeploymentList from './commands/deployment/list.js'
import EnvironmentCreate from './commands/environment/create.js'
import EnvironmentDelete from './commands/environment/delete.js'
import EnvironmentGet from './commands/environment/get.js'
import EnvironmentList from './commands/environment/list.js'
import EnvironmentUpdate from './commands/environment/update.js'
import DomainGet from './commands/domain/get.js'
import DomainList from './commands/domain/list.js'
import InstanceGet from './commands/instance/get.js'
import InstanceList from './commands/instance/list.js'
import BackgroundProcessGet from './commands/background-process/get.js'
import BackgroundProcessList from './commands/background-process/list.js'
import BucketGet from './commands/bucket/get.js'
import BucketKeyGet from './commands/bucket-key/get.js'
import BucketKeyList from './commands/bucket-key/list.js'
import BucketList from './commands/bucket/list.js'
import CommandGet from './commands/command/get.js'
import CommandList from './commands/command/list.js'
import DatabaseGet from './commands/database/get.js'
import DatabaseList from './commands/database/list.js'
import DatabaseSnapshotGet from './commands/database-snapshot/get.js'
import DatabaseSnapshotList from './commands/database-snapshot/list.js'
import DedicatedClusterList from './commands/dedicated-cluster/list.js'
import SecretList from './commands/secret/list.js'
import WebsocketApplicationGet from './commands/websocket-application/get.js'
import WebsocketApplicationList from './commands/websocket-application/list.js'
import WebsocketClusterGet from './commands/websocket-cluster/get.js'
import WebsocketClusterList from './commands/websocket-cluster/list.js'
import EnvironmentSecretList from './commands/environment-secret/list.js'
import ManagedQueueFailedJobList from './commands/managed-queue/failed-jobs.js'
import { PLAYGROUND_COMMANDS } from './commands/playground.js'

export const COMMANDS = {
  'application:create': ApplicationCreate,
  'application:delete': ApplicationDelete,
  'application:get': ApplicationGet,
  'application:list': ApplicationList,
  'application:update': ApplicationUpdate,
  'cache:get': CacheGet,
  'cache:list': CacheList,
  'database-cluster:get': DatabaseClusterGet,
  'database-cluster:list': DatabaseClusterList,
  'deployment:get': DeploymentGet,
  'deployment:list': DeploymentList,
  'environment:create': EnvironmentCreate,
  'environment:delete': EnvironmentDelete,
  'environment:get': EnvironmentGet,
  'environment:list': EnvironmentList,
  'environment:update': EnvironmentUpdate,
  'domain:get': DomainGet,
  'domain:list': DomainList,
  'instance:get': InstanceGet,
  'instance:list': InstanceList,
  'background-process:get': BackgroundProcessGet,
  'background-process:list': BackgroundProcessList,
  'bucket:get': BucketGet,
  'bucket-key:get': BucketKeyGet,
  'bucket-key:list': BucketKeyList,
  'bucket:list': BucketList,
  'command:get': CommandGet,
  'command:list': CommandList,
  'database:get': DatabaseGet,
  'database:list': DatabaseList,
  'database-snapshot:get': DatabaseSnapshotGet,
  'database-snapshot:list': DatabaseSnapshotList,
  'dedicated-cluster:list': DedicatedClusterList,
  'secret:list': SecretList,
  'websocket-application:get': WebsocketApplicationGet,
  'websocket-application:list': WebsocketApplicationList,
  'websocket-cluster:get': WebsocketClusterGet,
  'websocket-cluster:list': WebsocketClusterList,
  'environment-secret:list': EnvironmentSecretList,
  'managed-queue:failed-jobs': ManagedQueueFailedJobList,
  ...PLAYGROUND_COMMANDS,
}
