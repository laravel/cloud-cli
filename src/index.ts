/**
 * oclif's `strategy: 'explicit'` reads this instead of scanning the filesystem, which is what
 * lets the CLI be bundled into a single file and keeps startup off the disk.
 */
import { commandNotFound } from '@laravel/baton/oclif'
import CloudHelp from './ui/help.js'
import ApplicationCreate from './commands/application/create.js'
import ApplicationDelete from './commands/application/delete.js'
import ApplicationDeleteAvatar from './commands/application/delete-avatar.js'
import ApplicationGet from './commands/application/get.js'
import ApplicationList from './commands/application/list.js'
import ApplicationUpdate from './commands/application/update.js'
import Auth from './commands/auth.js'
import AuthToken from './commands/auth/token.js'
import BackgroundProcessCreate from './commands/background-process/create.js'
import BackgroundProcessDelete from './commands/background-process/delete.js'
import BackgroundProcessGet from './commands/background-process/get.js'
import BackgroundProcessList from './commands/background-process/list.js'
import BackgroundProcessUpdate from './commands/background-process/update.js'
import Browser from './commands/browser.js'
import BucketCreate from './commands/bucket/create.js'
import BucketDelete from './commands/bucket/delete.js'
import BucketGet from './commands/bucket/get.js'
import BucketKeyCreate from './commands/bucket-key/create.js'
import BucketKeyDelete from './commands/bucket-key/delete.js'
import BucketKeyGet from './commands/bucket-key/get.js'
import BucketKeyList from './commands/bucket-key/list.js'
import BucketKeyUpdate from './commands/bucket-key/update.js'
import BucketList from './commands/bucket/list.js'
import BucketUpdate from './commands/bucket/update.js'
import CacheCreate from './commands/cache/create.js'
import CacheDelete from './commands/cache/delete.js'
import CacheGet from './commands/cache/get.js'
import CacheList from './commands/cache/list.js'
import CacheMetrics from './commands/cache/metrics.js'
import CacheStart from './commands/cache/start.js'
import CacheStop from './commands/cache/stop.js'
import CacheTypes from './commands/cache/types.js'
import CacheUpdate from './commands/cache/update.js'
import CommandGet from './commands/command/get.js'
import CommandList from './commands/command/list.js'
import CommandRun from './commands/command/run.js'
import Completions from './commands/completions.js'
import Dashboard from './commands/dashboard.js'
import DatabaseClusterCreate from './commands/database-cluster/create.js'
import DatabaseClusterDelete from './commands/database-cluster/delete.js'
import DatabaseClusterGet from './commands/database-cluster/get.js'
import DatabaseClusterList from './commands/database-cluster/list.js'
import DatabaseClusterMetrics from './commands/database-cluster/metrics.js'
import DatabaseClusterStart from './commands/database-cluster/start.js'
import DatabaseClusterStop from './commands/database-cluster/stop.js'
import DatabaseClusterTypes from './commands/database-cluster/types.js'
import DatabaseClusterUpdate from './commands/database-cluster/update.js'
import DatabaseCreate from './commands/database/create.js'
import DatabaseDelete from './commands/database/delete.js'
import DatabaseGet from './commands/database/get.js'
import DatabaseList from './commands/database/list.js'
import DatabaseOpen from './commands/database/open.js'
import DatabaseRestoreCreate from './commands/database-restore/create.js'
import DatabaseSnapshotCreate from './commands/database-snapshot/create.js'
import DatabaseSnapshotDelete from './commands/database-snapshot/delete.js'
import DatabaseSnapshotGet from './commands/database-snapshot/get.js'
import DatabaseSnapshotList from './commands/database-snapshot/list.js'
import DatabaseUserCreate from './commands/database-user/create.js'
import DatabaseUserDelete from './commands/database-user/delete.js'
import DatabaseUserGet from './commands/database-user/get.js'
import DatabaseUserList from './commands/database-user/list.js'
import DatabaseUserUpdate from './commands/database-user/update.js'
import Daydream from './commands/daydream.js'
import DedicatedClusterList from './commands/dedicated-cluster/list.js'
import Deploy from './commands/deploy.js'
import DeployMonitor from './commands/deploy/monitor.js'
import DeployRollback from './commands/deploy/rollback.js'
import DeploymentCancel from './commands/deployment/cancel.js'
import DeploymentGet from './commands/deployment/get.js'
import DeploymentList from './commands/deployment/list.js'
import DeploymentLogs from './commands/deployment/logs.js'
import Docs from './commands/docs.js'
import DocsRead from './commands/docs/read.js'
import DomainCreate from './commands/domain/create.js'
import DomainDelete from './commands/domain/delete.js'
import DomainGet from './commands/domain/get.js'
import DomainList from './commands/domain/list.js'
import DomainUpdate from './commands/domain/update.js'
import DomainVerify from './commands/domain/verify.js'
import EdgeNetworkList from './commands/edge-network/list.js'
import EnvironmentCreate from './commands/environment/create.js'
import EnvironmentDelete from './commands/environment/delete.js'
import EnvironmentGet from './commands/environment/get.js'
import EnvironmentLogs from './commands/environment/logs.js'
import EnvironmentMetrics from './commands/environment/metrics.js'
import EnvironmentPrimaryDomain from './commands/environment/primary-domain.js'
import EnvironmentPurgeEdgeCache from './commands/environment/purge-edge-cache.js'
import EnvironmentStart from './commands/environment/start.js'
import EnvironmentStop from './commands/environment/stop.js'
import EnvironmentVanityDomain from './commands/environment/vanity-domain.js'
import EnvironmentList from './commands/environment/list.js'
import EnvironmentSecretAttach from './commands/environment-secret/attach.js'
import EnvironmentSecretDetach from './commands/environment-secret/detach.js'
import EnvironmentSecretList from './commands/environment-secret/list.js'
import EnvironmentUpdate from './commands/environment/update.js'
import EnvironmentVariables from './commands/environment/variables.js'
import Feedback from './commands/feedback.js'
import InstanceCreate from './commands/instance/create.js'
import InstanceDelete from './commands/instance/delete.js'
import InstanceGet from './commands/instance/get.js'
import InstanceList from './commands/instance/list.js'
import InstanceSizes from './commands/instance/sizes.js'
import InstanceUpdate from './commands/instance/update.js'
import IpAddresses from './commands/ip/addresses.js'
import ModelGatewayCredits from './commands/model-gateway/credits.js'
import ModelGatewayLogs from './commands/model-gateway/logs.js'
import ModelGatewayMetrics from './commands/model-gateway/metrics.js'
import ModelGatewayTopUp from './commands/model-gateway/top-up.js'
import ModelGatewayKeyCreate from './commands/model-gateway-key/create.js'
import ModelGatewayKeyGet from './commands/model-gateway-key/get.js'
import ModelGatewayKeyList from './commands/model-gateway-key/list.js'
import ModelGatewayKeyRevoke from './commands/model-gateway-key/revoke.js'
import ModelGatewayKeyUpdate from './commands/model-gateway-key/update.js'
import ModelGatewayModelGet from './commands/model-gateway-model/get.js'
import ModelGatewayModelList from './commands/model-gateway-model/list.js'
import ManagedQueueCreate from './commands/managed-queue/create.js'
import ManagedQueueDeleteFailedJob from './commands/managed-queue/delete-failed-job.js'
import ManagedQueueFailedJobs from './commands/managed-queue/failed-jobs.js'
import ManagedQueuePause from './commands/managed-queue/pause.js'
import ManagedQueuePurge from './commands/managed-queue/purge.js'
import ManagedQueueResume from './commands/managed-queue/resume.js'
import ManagedQueueRetryFailedJob from './commands/managed-queue/retry-failed-job.js'
import ManagedQueueSetDefault from './commands/managed-queue/set-default.js'
import RegionList from './commands/region/list.js'
import RepoConfig from './commands/repo/config.js'
import ResendAttach from './commands/resend/attach.js'
import ResendDetach from './commands/resend/detach.js'
import ResendDomains from './commands/resend/domains.js'
import ResendKeys from './commands/resend/keys.js'
import ResendUpdate from './commands/resend/update.js'
import ScheduledCommandCreate from './commands/scheduled-command/create.js'
import ScheduledCommandDelete from './commands/scheduled-command/delete.js'
import ScheduledCommandGet from './commands/scheduled-command/get.js'
import ScheduledCommandList from './commands/scheduled-command/list.js'
import ScheduledCommandUpdate from './commands/scheduled-command/update.js'
import SecretCreate from './commands/secret/create.js'
import SecretDelete from './commands/secret/delete.js'
import SecretList from './commands/secret/list.js'
import SecretUpdate from './commands/secret/update.js'
import SelfUpdate from './commands/self-update.js'
import New from './commands/new.js'
import Ship from './commands/ship.js'
import Tinker from './commands/tinker.js'
import SkillsInstall from './commands/skills/install.js'
import Usage from './commands/usage.js'
import Watchtower from './commands/watchtower.js'
import WebhookEndpointCreate from './commands/webhook-endpoint/create.js'
import WebhookEndpointDeliveries from './commands/webhook-endpoint/deliveries.js'
import WebhookEndpointDelete from './commands/webhook-endpoint/delete.js'
import WebhookEndpointGet from './commands/webhook-endpoint/get.js'
import WebhookEndpointList from './commands/webhook-endpoint/list.js'
import WebhookEndpointRotateSecret from './commands/webhook-endpoint/rotate-secret.js'
import WebhookEndpointTest from './commands/webhook-endpoint/test.js'
import WebhookEndpointUpdate from './commands/webhook-endpoint/update.js'
import WebsocketApplicationCreate from './commands/websocket-application/create.js'
import WebsocketApplicationDelete from './commands/websocket-application/delete.js'
import WebsocketApplicationGet from './commands/websocket-application/get.js'
import WebsocketApplicationList from './commands/websocket-application/list.js'
import WebsocketApplicationMetrics from './commands/websocket-application/metrics.js'
import WebsocketApplicationUpdate from './commands/websocket-application/update.js'
import WebsocketClusterCreate from './commands/websocket-cluster/create.js'
import WebsocketClusterDelete from './commands/websocket-cluster/delete.js'
import WebsocketClusterGet from './commands/websocket-cluster/get.js'
import WebsocketClusterList from './commands/websocket-cluster/list.js'
import WebsocketClusterMetrics from './commands/websocket-cluster/metrics.js'
import WebsocketClusterStart from './commands/websocket-cluster/start.js'
import WebsocketClusterStop from './commands/websocket-cluster/stop.js'
import WebsocketClusterTypes from './commands/websocket-cluster/types.js'
import WebsocketClusterUpdate from './commands/websocket-cluster/update.js'

export const COMMANDS = {
  'application:create': ApplicationCreate,
  'application:delete': ApplicationDelete,
  'application:delete-avatar': ApplicationDeleteAvatar,
  'application:get': ApplicationGet,
  'application:list': ApplicationList,
  'application:update': ApplicationUpdate,
  auth: Auth,
  'auth:token': AuthToken,
  'background-process:create': BackgroundProcessCreate,
  'background-process:delete': BackgroundProcessDelete,
  'background-process:get': BackgroundProcessGet,
  'background-process:list': BackgroundProcessList,
  'background-process:update': BackgroundProcessUpdate,
  browser: Browser,
  'bucket-key:create': BucketKeyCreate,
  'bucket-key:delete': BucketKeyDelete,
  'bucket-key:get': BucketKeyGet,
  'bucket-key:list': BucketKeyList,
  'bucket-key:update': BucketKeyUpdate,
  'bucket:create': BucketCreate,
  'bucket:delete': BucketDelete,
  'bucket:get': BucketGet,
  'bucket:list': BucketList,
  'bucket:update': BucketUpdate,
  'cache:create': CacheCreate,
  'cache:delete': CacheDelete,
  'cache:get': CacheGet,
  'cache:list': CacheList,
  'cache:metrics': CacheMetrics,
  'cache:start': CacheStart,
  'cache:stop': CacheStop,
  'cache:types': CacheTypes,
  'cache:update': CacheUpdate,
  'command:get': CommandGet,
  'command:list': CommandList,
  'command:run': CommandRun,
  completions: Completions,
  dashboard: Dashboard,
  'database-cluster:create': DatabaseClusterCreate,
  'database-cluster:delete': DatabaseClusterDelete,
  'database-cluster:get': DatabaseClusterGet,
  'database-cluster:list': DatabaseClusterList,
  'database-cluster:metrics': DatabaseClusterMetrics,
  'database-cluster:start': DatabaseClusterStart,
  'database-cluster:stop': DatabaseClusterStop,
  'database-cluster:types': DatabaseClusterTypes,
  'database-cluster:update': DatabaseClusterUpdate,
  'database-restore:create': DatabaseRestoreCreate,
  'database-snapshot:create': DatabaseSnapshotCreate,
  'database-snapshot:delete': DatabaseSnapshotDelete,
  'database-snapshot:get': DatabaseSnapshotGet,
  'database-snapshot:list': DatabaseSnapshotList,
  'database-user:create': DatabaseUserCreate,
  'database-user:delete': DatabaseUserDelete,
  'database-user:get': DatabaseUserGet,
  'database-user:list': DatabaseUserList,
  'database-user:update': DatabaseUserUpdate,
  'database:create': DatabaseCreate,
  'database:delete': DatabaseDelete,
  'database:get': DatabaseGet,
  'database:list': DatabaseList,
  'database:open': DatabaseOpen,
  daydream: Daydream,
  'dedicated-cluster:list': DedicatedClusterList,
  deploy: Deploy,
  'deploy:monitor': DeployMonitor,
  'deploy:rollback': DeployRollback,
  'deployment:cancel': DeploymentCancel,
  'deployment:get': DeploymentGet,
  'deployment:list': DeploymentList,
  'deployment:logs': DeploymentLogs,
  docs: Docs,
  'docs:read': DocsRead,
  'domain:create': DomainCreate,
  'domain:delete': DomainDelete,
  'domain:get': DomainGet,
  'domain:list': DomainList,
  'domain:update': DomainUpdate,
  'domain:verify': DomainVerify,
  'edge-network:list': EdgeNetworkList,
  'environment-secret:attach': EnvironmentSecretAttach,
  'environment-secret:detach': EnvironmentSecretDetach,
  'environment-secret:list': EnvironmentSecretList,
  'environment:create': EnvironmentCreate,
  'environment:delete': EnvironmentDelete,
  'environment:get': EnvironmentGet,
  'environment:list': EnvironmentList,
  'environment:logs': EnvironmentLogs,
  'environment:metrics': EnvironmentMetrics,
  'environment:primary-domain': EnvironmentPrimaryDomain,
  'environment:purge-edge-cache': EnvironmentPurgeEdgeCache,
  'environment:start': EnvironmentStart,
  'environment:stop': EnvironmentStop,
  'environment:vanity-domain': EnvironmentVanityDomain,
  'environment:update': EnvironmentUpdate,
  'environment:variables': EnvironmentVariables,
  feedback: Feedback,
  'instance:create': InstanceCreate,
  'instance:delete': InstanceDelete,
  'instance:get': InstanceGet,
  'instance:list': InstanceList,
  'instance:sizes': InstanceSizes,
  'instance:update': InstanceUpdate,
  'ip:addresses': IpAddresses,
  'model-gateway:credits': ModelGatewayCredits,
  'model-gateway:logs': ModelGatewayLogs,
  'model-gateway:metrics': ModelGatewayMetrics,
  'model-gateway:top-up': ModelGatewayTopUp,
  'model-gateway-key:create': ModelGatewayKeyCreate,
  'model-gateway-key:get': ModelGatewayKeyGet,
  'model-gateway-key:list': ModelGatewayKeyList,
  'model-gateway-key:revoke': ModelGatewayKeyRevoke,
  'model-gateway-key:update': ModelGatewayKeyUpdate,
  'model-gateway-model:get': ModelGatewayModelGet,
  'model-gateway-model:list': ModelGatewayModelList,
  'managed-queue:create': ManagedQueueCreate,
  'managed-queue:delete-failed-job': ManagedQueueDeleteFailedJob,
  'managed-queue:failed-jobs': ManagedQueueFailedJobs,
  'managed-queue:pause': ManagedQueuePause,
  'managed-queue:purge': ManagedQueuePurge,
  'managed-queue:resume': ManagedQueueResume,
  'managed-queue:retry-failed-job': ManagedQueueRetryFailedJob,
  'managed-queue:set-default': ManagedQueueSetDefault,
  'region:list': RegionList,
  'repo:config': RepoConfig,
  'resend:attach': ResendAttach,
  'resend:detach': ResendDetach,
  'resend:domains': ResendDomains,
  'resend:keys': ResendKeys,
  'resend:update': ResendUpdate,
  'scheduled-command:create': ScheduledCommandCreate,
  'scheduled-command:delete': ScheduledCommandDelete,
  'scheduled-command:get': ScheduledCommandGet,
  'scheduled-command:list': ScheduledCommandList,
  'scheduled-command:update': ScheduledCommandUpdate,
  'secret:create': SecretCreate,
  'secret:delete': SecretDelete,
  'secret:list': SecretList,
  'secret:update': SecretUpdate,
  'self-update': SelfUpdate,
  new: New,
  ship: Ship,
  tinker: Tinker,
  'skills:install': SkillsInstall,
  usage: Usage,
  watchtower: Watchtower,
  'webhook-endpoint:create': WebhookEndpointCreate,
  'webhook-endpoint:deliveries': WebhookEndpointDeliveries,
  'webhook-endpoint:delete': WebhookEndpointDelete,
  'webhook-endpoint:get': WebhookEndpointGet,
  'webhook-endpoint:list': WebhookEndpointList,
  'webhook-endpoint:rotate-secret': WebhookEndpointRotateSecret,
  'webhook-endpoint:test': WebhookEndpointTest,
  'webhook-endpoint:update': WebhookEndpointUpdate,
  'websocket-application:create': WebsocketApplicationCreate,
  'websocket-application:delete': WebsocketApplicationDelete,
  'websocket-application:get': WebsocketApplicationGet,
  'websocket-application:list': WebsocketApplicationList,
  'websocket-application:metrics': WebsocketApplicationMetrics,
  'websocket-application:update': WebsocketApplicationUpdate,
  'websocket-cluster:create': WebsocketClusterCreate,
  'websocket-cluster:delete': WebsocketClusterDelete,
  'websocket-cluster:get': WebsocketClusterGet,
  'websocket-cluster:list': WebsocketClusterList,
  'websocket-cluster:metrics': WebsocketClusterMetrics,
  'websocket-cluster:start': WebsocketClusterStart,
  'websocket-cluster:stop': WebsocketClusterStop,
  'websocket-cluster:types': WebsocketClusterTypes,
  'websocket-cluster:update': WebsocketClusterUpdate,
}

/** Declared in `package.json` under `oclif.hooks`, resolved the same way `COMMANDS` is. */
export const COMMAND_NOT_FOUND = commandNotFound

/** Declared in `package.json` as `oclif.helpClass`, resolved the same way. */
export const HELP = CloudHelp
