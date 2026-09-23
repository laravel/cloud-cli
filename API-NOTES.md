# API notes

Places where the Cloud API, its OpenAPI spec and this CLI disagree — kept so the list can be taken
to the API team rather than rediscovered one bug at a time.

Every entry says what was found, how it surfaced, and what the CLI does about it. Anything marked
**worked around** has code standing in for something the API could answer itself; those are the
ones worth fixing upstream, because a workaround is a rule that can drift and two of them already
have.

Add to this whenever a gap turns up. Ground truth is the Cloud application at `~/Herd/cloud`; the
spec is generated from it and is sometimes wrong, the app is not.

---

## Missing from the public API

### `supports_pitr` and `earliest_restore_time`

`app/Http/Resources/Dashboard/DatabaseResource.php` exposes both. The public database resource
exposes neither, and together they are the entire answer to _can this cluster be restored to a
moment, and how far back_.

- `supports_pitr` is `DatabaseType::supportsPitr()` — false for `laravel_mysql`, true for the rest.
  A MySQL cluster's `retention_days` governs snapshots, not point-in-time, so reading it as a PITR
  window offers a picker the API must reject.
- `earliest_restore_time` is the real lower bound: `restorable_from` capped at
  `now - retention_days`, and for non-PITR types the earliest PITR-enabled snapshot instead.

**Worked around.** `supportsPointInTime` in `src/core/database-types.ts` mirrors the `match`
statement, and `database-restore:create` approximates the window from `config.retention_days` —
generous at the far end, since a cluster younger than its retention has less history than that.

**Ask:** both on the public database resource.

### `hibernation_timeout` can be written and never read

`UpdateInstanceRequest` takes it — null to switch scale-to-zero off, 1–60 for the minutes of quiet
before it starts — and Cloud marks the older `uses_sleep_mode` + `sleep_timeout` pair `@deprecated`
in its favor. No public resource sends the value back: `InstanceResource` has neither, and
`EnvironmentResource` carries only the `uses_hibernation` boolean and
`hibernation_wake_up_interval`. The column itself lives on the environment.

So the CLI can set the delay and can never show it. `instance:update` cannot open its prompt on the
setting in force, cannot report what the value was changing _from_, and `instance:get` cannot print
it at all.

**Worked around.** `DEFAULT_TIMEOUT` in `src/commands/instance/update.ts` seeds the prompt with 5 —
the figure Cloud's own request docblock gives as its example — rather than with the truth.

**Ask:** `hibernation_timeout` on the instance resource, or on the environment beside
`uses_hibernation`.

### A cache's `eviction_policy` can be written and never read

`StoreCacheRequest` and `UpdateCacheRequest` both take it — the eight Valkey policies — and
`CacheResource` carries none of it. The same shape as `hibernation_timeout` above.

So `cache:update --eviction-policy` can set the policy, cannot open its prompt on the one in
force, and cannot say what it changed _from_: the change report prints a dim dash where the old
value goes, and `cache:get` cannot show the setting at all.

**Ask:** `eviction_policy` on the cache resource.

### `allowed_origins` is deprecated on both filesystem requests

`StoreFilesystemRequest` and `UpdateFilesystemRequest` still take a top-level `allowed_origins`,
annotated "deprecated and will be removed May 17th, 2026. Please use `cors_settings.allowed_origins`
instead" — a date that has passed while the rule is still there. `bucket:create` sends
`cors_settings.allowed_origins` now.

The rest of `cors_settings` — methods, headers, expose headers, max age — is reachable by nobody:
`bucket:create` sets origins only, `bucket:update` sets none of it, and `Bucket` publishes the
flat `allowedOrigins` rather than the object the API keeps.

### A repeated edge-cache purge is dropped in silence

`PurgeEdgeCacheController` dispatches the purge through `RateLimiter::attempt(…, 1, …)` keyed on
the environment and the purge (everything, or the path, prefix or tag hashed), with Laravel's
default 60-second window. A second identical purge inside that minute is never dispatched, and the
response is the same 200 with the environment either way. The purge itself is a queued job, so
even a dispatched one has not happened when the response arrives.

**Worked around.** `environment:purge-edge-cache` says the purge was _queued_, never that the
cache was purged.

**Ask:** a 429, or a field in the response saying whether the purge was dispatched.

### Which settings a cache type has is not in the public API

`/caches/types` publishes `supports_auto_upgrade` and nothing else. Two more capabilities decide
what a cache can be asked:

- `CacheType::supportsEvictionPolicy()` — true for `laravel_valkey`, `aws_elasticache_redis` and
  `aws_elasticache_valkey`.
- `CacheType::supportsHibernation()` — true for `laravel_valkey` alone. Scale to zero also depends
  on the **size**, through `CloudPricing::cacheSizeScalesToZero`, which is equally unpublished.

The dashboard's own `CacheResource` carries `supports_hibernation`; the public one does not.

**Worked around, and deliberately not trusted.** `EVICTION_POLICY_TYPES` and
`SCALE_TO_ZERO_TYPES` in `src/core/cache-types.ts` mirror the two `match` statements, and decide
only which questions are asked. A flag naming a setting the type is believed to lack is still
sent, because Cloud answers that with a 422 naming the field and a mirrored rule that refused it
here would outrank the API. The size half is left to the API for the same reason.

This rule has already been wrong once. `cache:create` had eviction policy as Valkey-only, which
hid the two ElastiCache types — and while the mirror was the thing doing the refusing, that made
a working flag an error.

**Ask:** `supports_eviction_policy` and `supports_hibernation` on `/caches/types`, and whether a
size scales to zero beside it.

### Instance settings that belong to another instance type are dropped in silence

Scale-to-zero is two different fields depending on what the instance is, and the API accepts both
from either — then throws one away without a word:

- **App cluster** (`type: app`): `hibernation_timeout`, the minutes of quiet before it sleeps.
  `UpdateInstance` runs that whole block inside `if ($instance->type === InstanceType::APP)`, along
  with `uses_octane` and `uses_inertia_ssr`, and `unset`s all of them for every other type.
- **Worker cluster** (`type: service`): `sleep_with_app`, following the app cluster down and waking
  on traffic. `UpdateInstanceRequest` excludes it with
  `Rule::excludeIf($this->instance->type !== InstanceType::SERVICE)`.

Nothing on the public resource says which of its settings are live, so a `PATCH` naming the wrong
one returns 200 with the resource unchanged. The dashboard encodes the rule client-side:
`instanceScalesToZero = type === 'service' ? sleep_with_app : uses_sleep_mode`.

`CreateInstanceRequest` takes `sleep_with_app` and no hibernation field at all, so switching an app
cluster to scale-to-zero is always a create followed by an update.

**Worked around.** `scaleToZero` in `src/commands/instance/update.ts` presents the two as the one
setting they are to a person — `--scale-to-zero`, minutes on an app cluster and yes/no on a worker
— and picks the field from the instance it already resolved. Every descriptor carries the types it
applies to, so the rest are left out of the multiselect and a flag naming one is refused rather
than sent and ignored.

**Ask:** reject an inapplicable field instead of dropping it — a 422 naming it would need no
client-side table at all.

### Whether an organization may set the managed-queue timeouts

`visibility_timeout` and `shutdown_timeout` are `Rule::excludeIf($isManagedQueuesV2 && !
$advancedManagedQueuesEntitled)` on both instance requests, so on a current-generation queue an
organization without the advanced managed queues entitlement gets a 200 with neither field
applied. Nothing on any public resource says who is entitled, and `shutdown_timeout`'s ceiling is
the organization's plan and the queue's size (`maxShutdownTimeout`), which is equally unsaid.

**Worked around.** `instance:update` compares what it sent against what came back and warns by
flag name — stderr JSON on a headless run, since the payload there is the instance and by itself
reads as a change that happened. The ceiling is left to the API: no maximum on the prompt, and a
422 comes back through the form to be asked again.

**Ask:** the entitlement and the shutdown-timeout ceiling on the organization resource.

### Which of the sizes `/instances/sizes` lists an organization may actually use

`InstanceSizesController` serves every case of `App\Enums\InstanceSize`, grouped into `general`
and `managed_queue`. Which of them a request will be allowed to use is decided by three things the
public API never sends:

- **the plan's entitlement** — `InstanceSizes::make($organization)->included()` for a general size,
  `ManagedQueueSizes::make($organization)->included()` for a queue;
- **the environment's cluster tenancy** — `dedicated.*` sizes only on a dedicated cluster, and the
  public `EnvironmentResource` carries no cluster at all;
- **the `managed_queues_v2` feature flag** — an organization that has it may create only the
  dot-separated `mq.*` sizes, one that has not may create only the older `mq-*` ones.

`CreateInstanceRequest::after()` applies all three and answers every failure with the same
sentence, "The size value is invalid.", naming no reason. The dashboard has the entitlements, the
feature flags and `environment.cluster.tenancy_type` as page props and narrows the list before
anyone can pick; the CLI has none of them.

**How it surfaced:** `managed-queue:create` failed with "Size: The size value is invalid." for
every size it offered. It filtered the flat list to the `mq-pro` prefix — a rule written before
the current generation existed, and by now selecting exactly the six deprecated sizes a v2
organization may not create. `instance:create` and `instance:update` had the
matching bug from the other side: they offered the flattened list, managed-queue sizes included, to
instances that can never take one.

**Worked around.** `fetchInstanceSizes` takes the group by name, so an instance is sized from the
group the API put it in, and the flat list is gone. `managed-queue:create` orders current-generation
sizes first so the picker does not open on a deprecated one, and shapes the body to match the size
chosen — see the next entry.

**Ask:** filter `/instances/sizes` to what the caller's organization may create, or flag each size
with whether it is available and why not. `/caches/types` already answers exactly this question for
caches.

### The managed-queue generation changes which fields a create takes

`CreateInstanceRequest` branches on `supportsManagedQueuesV2()` throughout, and one of the branches
is a rejection rather than a silent exclusion:

- `min_replicas` is **`prohibited`** for a previous-generation queue and `sometimes` for a current
  one. Sending `1` unconditionally, as this did, 422s on an organization without the feature.
- `polling_interval` is `Rule::excludeIf($isManagedQueuesV2)`, so it is dropped in silence for a
  current-generation queue.
- `visibility_timeout` and `shutdown_timeout` are dropped in silence for a current-generation queue
  unless the organization has the advanced managed queues entitlement, which nothing exposes.

**Worked around.** `managed-queue:create` reads the generation off the size the user chose — the
current names are dot-separated, which is Cloud's own `isManagedQueueV2()` — then sends
`min_replicas` only for a current-generation queue and `polling_interval` only for a previous one,
and skips the polling question rather than asking something that will be thrown away. The two
timeouts are still asked for, because there is no way to tell whether they will be kept.

**Ask:** put the generation and the advanced-queues entitlement on something the CLI can read, and
reject a field that does not apply instead of dropping it.

### A deployment's `slug`, which is the only thing standing between the CLI and a link to it

The dashboard route is
`Route::get('deployments/{deployment:slug}/{hash}')` — so the page for one deployment is
`{baseUrl}/{organization.slug}/{application.slug}/{environment.name}/deployments/{deployment.slug}/{short_commit_hash}`,
and `DeploymentController::show` `abort_unless($deployment->short_commit_hash === $hash, 404)`.

Every part of that is on the public API except `slug`, which is the deployment's ordinal within its
environment (`CreateDeployment` sets it to `$environment->deployments_count`). `DeploymentResource`
sends `commit_hash` and the rest and not that, and the public id is the `identifier` — `depl-…` —
which the route does not accept.

It cannot be worked out from this side either. Counting a page of `/environments/{environment}/deployments`
gives the position in that page, not the ordinal, and it would drift the first time a deployment
was removed or the ordering changed. A link that 404s is worse than no link, so `deploy` prints the
environment's URL and nothing else.

**Ask:** `slug` on the public deployment resource — or, better, the dashboard URL itself as a
`links.dashboard`, which is what every consumer actually wants and would survive the route changing
shape.

### `/ip`, `/cli/auth-sessions` and `/cli/auth-sessions/exchange`

Three routes the CLI calls that the spec does not describe at all — the first behind
`ip:addresses`, the other two behind `auth`.

**Worked around.** `src/api/undocumented.ts` declares them by hand and merges them into `paths`, so
they still go through the same client, headers and error handling. Delete an entry when the spec
catches up.

**Ask:** document all three.

---

## The spec disagrees with the API

Each of these is fixed in `openapi/normalize.mjs`, which prints every fix it applies — so the
output goes quiet as they are fixed upstream. Run `pnpm run api:normalize` to see the current list.

### The `*/metrics` responses carry more, and less, than the spec says

Found building `environment:metrics`, from `EnvironmentMetricsProps` and the metric controllers:

- **A metric Cloud could not read is `{ "error": true }`** in place of its series. Each metric is
  read separately, so one failing leaves the rest. The spec types every metric as always present.
- **For a count, `average` holds the sum.** `formatHttpResponseCount` fills it with
  `$timeSeries->sums()`; the name says otherwise and nothing in the spec says which.
- **`min`, `max` and `total` are sent and not documented.** They are the dashboard's chart hints.
- **The units are nowhere on the wire.** CPU and memory are ratios of the instance's limit, memory
  on a database is bytes, rates are per second; the only statement of any of it is `formatMetric`
  in `resources/js/Support/number.ts`.

**Worked around.** `readSeries` in `src/core/metrics.ts` reads anything without its series as
`null`, and `--json` publishes it that way. Each command says whether a metric's figure is an
average or a total, and the units are mirrored from `formatMetric` — a mirror that can drift.

**Ask:** the error in the spec, a `sum` field for counts, and a `unit` on every metric.

Found building the other four `*:metrics` commands, from `CacheMetricsProps`,
`DatabaseMetricsProps` and `WebsocketServerUsage::toArray`:

- **Most metrics are one line, not the labelled series the spec describes.** Every database and
  WebSocket metric, and a cache's `size` and `bandwidth_usage`, arrive as
  `{ data: [{ x, y: number }], … }` with no `labels`, and a scalar summary whose key varies:
  `average`, `total` or `current`, with `min`/`max` beside some. The controllers' `@response`
  docblocks say otherwise, which is where the spec gets it.
- **`total` means two things on one cache.** For `size` it is the latest point; for
  `bandwidth_usage` it is the calendar month so far, whatever the period.
- **`replica_lag` is always `[]`.** The public route passes no replica to `DatabaseMetricsProps`,
  which only fills the lag for one.
- **A failure on a cache or database takes the whole response down.** `resolveOrFail` wraps all
  of the metrics, so a failed read is `['error' => true]` in place of every one, and the
  controller then indexes it by metric name — an undefined key, not the per-metric error an
  environment gets. Read from the code, not seen against the API.

**Worked around.** `readLine` in `src/core/metrics.ts` reads a single line into the same
`MetricSeries` as the rest, named for the resource, with the summary each metric carries in
`average`. `replica_lag` is not published.

### `StoreDatabaseRequest.version` is required with an enum of `[""]`

Nothing could satisfy it. The workaround kept the field _required_ and dropped the enum, because
the API genuinely rejects a create without a version — `['required', 'string', Rule::in($creatable)]`.

**How it surfaced:** every `database-cluster:create` failed with "The selected database version is
invalid". The earlier workaround dropped `version` from `required` instead, which switched off the
only check that would have caught it. A normalize entry that makes a field _optional_ hides bugs;
prefer correcting the schema to relaxing it.

### `config_schema[].enum` is typed `list<string>` and carries numbers

`/databases/types` sends the Neon compute units as `[0.25, 0.5, 1, 2, 4, 8, 10]` — numbers, against
a schema that says strings.

**How it surfaced:** `includes(String(value))` never matched, so every Neon preset was reported as
invalid against its own schema.

**Worked around.** `toConfigField` maps them through `String` at the wire boundary.

### `CreateInstanceRequest` requires `visibility_timeout` and `shutdown_timeout`

Only a managed queue sets them; a plain instance omits both and the API accepts the request.

### `CreateInstanceRequest` requires `min_replicas`, which a previous-generation queue may not send

The same field is `prohibited` by the validation rules for a managed queue on an organization
without the `managed_queues_v2` feature, so the schema describes a body the API refuses.

**Worked around.** `normalize.mjs` drops it from `required`.

### `polling_interval` is on the instance resource and in no request schema

The API stores it and it is sent on create and update, but nothing declares it.

**Worked around.** `normalize.mjs` copies it from `InstanceResource.attributes` into
`CreateInstanceRequest` and `UpdateInstanceRequest`.

### `StoreEnvironmentSecretsRequest.secrets.maxItems` is `0`

It was `30`. The rule is `max:` followed by `EnvironmentMaxSecrets` for the environment's
organization, so the generator wrote down whatever it resolved to when the spec was built. Read
literally, no secret can ever be attached.

**Left alone.** It has no effect on the generated types, and the API is what enforces the limit.

### Database `config` discriminators map to schemas that are never emitted

Eleven mappings pointing at nothing, which is a hard bundle error rather than a warning.

### `mergeWhen()` groups serialize as a property named `""`

A Laravel resource quirk. Left alone, `environment_variables`, connection `username`/`password` and
websocket `key`/`secret` vanish from the generated types entirely.

### `null` entries in `required`

Self-explanatory; filtered out.

### No list operation declares `page`

Twenty operations answer with a Laravel paginator — `links`, `meta.current_page`,
`meta.last_page`, `meta.total` — and the response is described as a "Paginated set". None
declares the `page` query parameter that moves it, so a client generated from the spec cannot
reach anything past the first 100. Every controller calls `->paginate(100)` with the number fixed,
so `per_page` is not honored either.

**Worked around.** `normalize.mjs` adds `page` and `per_page` to every paginated operation. The
CLI sends both; `per_page` is always 100, the size it gets anyway.

---

## Undocumented but relied upon

Things that work, that the CLI depends on, and that no contract promises.

### `/databases/types` version ordering

The array arrives oldest-first, which is how `DatabaseType::versions()` builds it, but the spec
types it `list<string>` and nothing on the wire says so.

**Worked around.** `byVersion` sorts the dotted numbers, so "newest" is true by construction rather
than by convention.

**Ask:** either document the order or send the newest flag per version — `creatableVersions()`
already knows.

### Retired database types appear in `/databases/types` with `versions: []`

Correct and deliberate — `DatabaseTypesController` appends `LegacyDatabaseType` cases for backwards
compatibility — but it means the list contains types that cannot be created without also sending
the version they imply. The CLI filters them out.

### `CacheSize` is every size that has ever existed

The enum behind `size` on both `StoreCacheRequest` and `UpdateCacheRequest` lists all 58 cases of
`app/Enums/CacheSize.php` together: the eight retired bare names (`250mb`, `1gb`, …), the current
per-type ones (`valkey-flex-250mb`, `valkey-pro.5gb`), and every Elasticache node type. Nothing in
the schema says which of them a given cache may actually be set to.

The real answer is three rules the API applies and never states: the size must be one the
organization's plan includes (`CacheSizes::make($organization)->included()`), the cache's type must
support it (`CacheType::supportsSize()`), and the cache's own current size is always allowed so a
no-op update goes through. `/caches/types` answers the first two together, per type.

**How it surfaced:** `cache:update` carried a hard-coded list of the retired names and rejected
every resize with "The selected size is invalid", while `cache:create` — which reads
`/caches/types` — accepted the same cache happily. Same shape as the MySQL preset sizes: a list
copied out of the API once and left to drift.

**Worked around.** `sizesFor` in `src/commands/cache/update.ts` reads `/caches/types`, takes the
entry matching the cache's type, and prepends the current size when the type no longer lists it.

**Ask:** either narrow the enum per type, or put the allowed sizes on the cache resource the way
`config_schema` sits on a database type.

### A background process's `config` keeps whatever type it was sent

`config` is a free-form JSON column on the daemon — the spec types it `array` with no items, and
the only description of its contents is the validation on
`CreateBackgroundProcessRequest`: `config.tries`, `config.backoff`, `config.sleep`, `config.rest`
and `config.timeout` are `integer`, `config.force` is `bool`, `config.connection` and
`config.queue` are strings.

Laravel's `integer` rule **accepts a numeric string and does not cast it**, so `"tries": "3"` is
stored verbatim and read back as a string, while a client that sends `3` gets a number. The same
worker can hold both, depending on which client last wrote which field.

**How it surfaced:** six of the sixteen rows in `background-process:get` printed `—`, and `--json`
emitted `null` for every numeric worker setting. Our model required `typeof value === 'number'`.
`--json` therefore disagreed with the contract on the value while agreeing on the key, which is
exactly the shape `audit:models` cannot see.

**Worked around.** The model coerces on read, and `background-process:create` now sends each
setting as the type it is — `background-process:update` already did, so a worker's config depended
on which command last touched it.

**Ask:** cast on write, or describe `config` properly in the spec so the types are checkable.

### A relationship is absent unless it is asked for

`timacdonald/json-api` serializes relationships `->only($this->requestedIncludes($request))`, so a
resource fetched without `?include=` carries no `relationships` key at all — not even the
identifiers. Nothing in the response distinguishes "this resource has no instance" from "you did
not ask about its instance".

**How it surfaced:** `background-process:get` printed no instance id, and `instanceId` was `null`
in `--json`. Six models declared ids they could never populate — background process → `instance`,
domain → `environment`, command → `environment`, websocket application → `server`, websocket
cluster → `applications`, bucket → `keys` — and instance advertised `backgroundProcessIds` while
asking only for `environment`.

The environment resolver was the expensive one, because two commands act on what it reads rather
than printing it: with `application` as its only include, `environment:get` reported
`Instances: 0` for every environment, and `environment:update` saw `cacheId`, `databaseSchemaId`
and `websocketApplicationId` as null — so it believed nothing was attached, reported every change
as coming from nothing, and never offered to detach.

**Worked around.** Every resolver now requests the relationships its model reads.

Two cannot be fixed from this side:

- **`GET /caches/{cache}` has no `include` parameter**, though `GET /caches` allows `environments`.
  So a cache's `environmentIds` is populated from the list and empty from the detail endpoint.
- **`GET /environments/{environment}` does not allow `domains`**, so `domainIds` is always empty.
  `primaryDomain` is includable and `domains` is not.

**Ask:** `include=environments` on `/caches/{cache}` and `include=domains` on
`/environments/{environment}` — and, more usefully, serialize relationship identifiers whether or
not the related resource was asked for. `include` is about what lands in `included`; an identifier
costs one foreign key that is already loaded.

### The logs cursor walks backwards

`EnvironmentLogsController` asks the provider for the page _after_ the cursor, and
`VictoriaLogProvider` answers that sorted `_time desc`, a hundred to a page, trimmed further to a
byte budget. Each page is reversed before it is sent, so it reads oldest first, and `meta.cursor`
is built from the oldest entry. So the first page is the newest, and following the cursor goes
back in time. The public route has no way to ask for what came after — the provider's `before()`
is not reachable from it. Read from the Cloud application; nothing in the spec says any of it.

**Relied upon.** `watchtower` reads the newest page and walks the cursor back until it covers the
window, six pages at most, and says `sampled` when it stops short.

**Unverified, and worth checking:** `environment:logs --live` follows the cursor expecting _newer_
entries. By the code above it would get older ones, all of which the first page already covered —
so a live tail may never show a new line. Not yet run against the API.

### A 302 to the web app in place of an error

Some requests answer with a redirect rather than a status — a repository the organization cannot
reach, for one. Following it turns a meaningful 302 into a 200 carrying a login page.

**Worked around.** The client sets `redirect: 'manual'` and reports the destination.

### `command`, not `code`

`CodeExecution` sends the command under `attributes.command` while the `--json` contract
advertises `code`. Reading `code` straight off the resource emits an empty string every time, so
the model maps one onto the other.

---

## Open questions

### A bare `/databases` family exists alongside `/databases/clusters`

`GET`/`POST /databases` and `GET`/`PATCH`/`DELETE /databases/{database}` sit in the spec beside the
`/databases/clusters` routes every command here uses. Unclear whether they are current,
deprecated, or a different resource wearing the same name.

## Code executions are absent from the public spec, on purpose

`POST /environments/{environment}/code-executions` and `GET /code-executions/{codeExecution}` back
`tinker`, and neither appears in `openapi/cloud-api.json`: `CodeExecutionController` carries
`#[ExcludeAllRoutesFromDocs]`. **Worked around** — `src/api/undocumented.ts` declares both by hand,
read from the Cloud application rather than guessed at, so the call still goes through the same
client, headers and error handling as everything else.

That makes the request and response shapes a hard-coded rule of exactly the kind this file exists
to track. Two details it pins:

- **`CodeExecutionResource` has no `code` attribute.** The snippet is not on the resource at all,
  so anything reading `code` off the response publishes an empty string. Ours fills it from what it
  sent.
- **Output expires.** `show` aborts 403 with "The output has expired." five minutes after the
  execution finished, or a minute after the output was last read. Nothing in the response says how
  long is left.

Worth asking for: the pair in the spec, and `code` on the resource.
