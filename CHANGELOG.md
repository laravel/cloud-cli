# Release Notes

## [Unreleased](https://github.com/laravel/cloud-cli-php/compare/v0.8.19...main)

### Breaking

- `--fields` now emits `{}` for an object it matches nothing in, where it used to emit `[]`. A filtered list keeps one type throughout: `[{"database":{"name":"main"}},{},{}]` rather than `[{"database":{"name":"main"}},[],[]]`.
- `websocket-application:get --json` emits `"key": null` and `"secret": null` when the token may not view credentials, where it used to emit `""` and `"*****"`.
- `environment:vanity-domain` needs `--force` when nobody can confirm. The old domain stops working at once and can't be changed back for 30 minutes.
- A named environment (argument or `.cloud/config.json`) that can't be found is now an error, rather than falling back to the git branch or a picker.
- `managed-queue:delete-failed-job --json` emits `{"message": "Failed jobs queued for deletion."}` when it deletes several jobs or uses `--failed-before`, where it used to emit `"Failed jobs deleted."`. Cloud queues these deletions and answers before they finish.
- `usage --json` reports each database's costs as `storage`, `compute`, `dataTransfer` and `backup`, each `{"cents", "units", "unitLabel"}` or `null`. These replace `storageGb`, `storageCents`, `computeUnits`, `computeUnitLabel`, `computeCents`, `backupsGb` and `backupsCents`, which were always zero.
- `bucket:list` refuses a `--type`, `--status` or `--visibility` the API doesn't know, where it used to send it and list nothing.
- `managed-queue:create` and `ship --queue=managed` send `visibility_timeout` and `shutdown_timeout` only when `--visibility-timeout` or `--shutdown-timeout` is given, where they used to send 60 and 90. Laravel Cloud chooses them otherwise, and applies custom values only for organizations with the advanced managed queues entitlement.
- Headless `domain:create` leaves `cloudflare_strategy` and `allow_downtime` to the API unless `--cloudflare-strategy` or `--allow-downtime` is given, where it used to send `none` and `true`.
- `environment:logs --json` emits `{"logs": [...], "cursor": ...}`, where it used to emit a bare array (and `{"logs": []}` for an empty window). Pass the cursor to `--cursor` for the older page before it; `--fields` reaches the entries as `logs.message`.
- An application named by argument or `.cloud/config.json` that can't be found is now an error, where it used to fall back to the git remote or the list, which could act on an application nobody named.
- `deploy` exits 1 when the deployment is cancelled, where it used to report it deployed and exit 0. `deploy:monitor` exits 1 when the deployment it watched failed or was cancelled.
- Headless `ship` creates a database cluster only for a Laravel app, or when `--database` or `--database-preset` names one, where it used to create one for every stack. `--database=none` skips it.
- `database-cluster`, `deployment`, `environment` and `instance` no longer publish `updatedAt`. The API never sends it for these resources, so it was always `null`.

## [v0.8.19](https://github.com/laravel/cloud-cli-php/compare/v0.8.18...v0.8.19) - 2026-12-22

### What's Changed

* Sync spec: Resend requests gain `delivery_method` by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/127
* Bump the npm group with 4 updates by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/128
* Sync spec: Resend delivery method gains `smtp` by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/129
* Fix live views repeating when text has a line break by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/130
* Bump [@laravel](https://github.com/laravel)/baton to 0.1.7 by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/131

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.18...v0.8.19

## [v0.8.18](https://github.com/laravel/cloud-cli-php/compare/v0.8.17...v0.8.18) - 2026-12-21

### What's Changed

* Sync Model gateway: publish a model's type; refresh instance sizes by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/113
* Bump the npm group with 4 updates by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/115
* Sync spec: organization domains gain the `custom` source by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/116
* Bump wrap-ansi from 10.0.2 to 11.0.0 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/121
* Sync spec: dedicated clusters gain the `postgres-databases` type by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/122
* Bump the npm group across 1 directory with 6 updates by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/120
* Add --value-stdin and --token-stdin for slow writers by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/124
* Bump [@laravel](https://github.com/laravel)/baton to 0.1.6 by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/125
* Mutation audit 2026-12-21 by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/123
* Let auth take a pasted redirect URL when the browser is on another machine by [@martinssipenko](https://github.com/martinssipenko) in https://github.com/laravel/cloud-cli/pull/119
* Rerun a mutation area when the test harness changes by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/126

### New Contributors

* [@martinssipenko](https://github.com/martinssipenko) made their first contribution in https://github.com/laravel/cloud-cli/pull/119

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.17...v0.8.18

## [v0.8.17](https://github.com/laravel/cloud-cli-php/compare/v0.8.16...v0.8.17) - 2026-12-17

### What's Changed

* Add a global --organization flag by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/114

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.16...v0.8.17

## [v0.8.16](https://github.com/laravel/cloud-cli-php/compare/v0.8.15...v0.8.16) - 2026-12-16

### What's Changed

* Refresh the vendored API spec; restore the snapshot and logs response bodies by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/107
* Bump the npm group with 2 updates by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/109
* Sync instances: health check probes are always sent by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/111
* Sync environments: post-deploy command and build add-ons are always sent by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/110
* Sync Model gateway: models publish their pricing by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/112

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.15...v0.8.16

## [v0.8.15](https://github.com/laravel/cloud-cli-php/compare/v0.8.14...v0.8.15) - 2026-12-15

### What's Changed

* Add a self-update command by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/106

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.14...v0.8.15

## [v0.8.14](https://github.com/laravel/cloud-cli-php/compare/v0.8.13...v0.8.14) - 2026-12-15

### What's Changed

* Search and read the docs from the terminal by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/105

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.13...v0.8.14

## [v0.8.13](https://github.com/laravel/cloud-cli-php/compare/v0.8.12...v0.8.13) - 2026-12-14

### What's Changed

* Break default region ties by the newest application by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/101
* Offer only added variables when shipping Laravel Go and Laravel Rust apps by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/102
* Ask what to do when ship's database name is taken by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/103
* Upgrade Baton to 0.1.4 by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/104

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.12...v0.8.13

## [v0.8.12](https://github.com/laravel/cloud-cli-php/compare/v0.8.11...v0.8.12) - 2026-12-14

### What's Changed

* Sync model gateway keys: publish spend, remaining budget and reset time by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/87
* Sync WebSockets: activity timeout of 30-60s, max connections not an enum by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/88
* Bump [@oclif](https://github.com/oclif)/core from 5.1.16 to 5.1.17 in the npm group by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/89
* Sync caches: publish the ElastiCache public endpoint status by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/94
* Sync dedicated clusters: accept the decommissioning status by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/90
* Bump the npm group with 2 updates by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/92
* Ignore major [@types](https://github.com/types)/node bumps by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/96
* Bump [@types](https://github.com/types)/node from 22.20.2 to 22.20.8 in the npm group by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/97
* Mutation audit 2026-12-14 by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/95
* Read mutation survivors from the report, not Stryker's output by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/98
* Act on the first mutation audit's proposals by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/99
* Find Serverless Postgres clusters by their Neon id by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/100

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.11...v0.8.12

## [v0.8.11](https://github.com/laravel/cloud-cli-php/compare/v0.8.10...v0.8.11) - 2026-12-10

### What's Changed

* Treat a blank env value as unset when offering to save a gateway key by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/86

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.10...v0.8.11

## [v0.8.10](https://github.com/laravel/cloud-cli-php/compare/v0.8.9...v0.8.10) - 2026-12-10

### What's Changed

* Sync applications: send the entrypoint Cloud cannot detect by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/83
* Bump the npm group with 3 updates by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/84
* Offer to save a new model gateway key to the env file by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/85

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.9...v0.8.10

## [v0.8.9](https://github.com/laravel/cloud-cli-php/compare/v0.8.8...v0.8.9) - 2026-12-09

### What's Changed

* Sync model gateway: publish a model's data retention by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/78
* Bump [@oclif](https://github.com/oclif)/plugin-commands from 5.0.14 to 5.0.15 in the npm group by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/79
* Ignore TypeScript major updates in Dependabot by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/81
* Don't offer an internal model gateway key with --save-env by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/82

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.8...v0.8.9

## [v0.8.8](https://github.com/laravel/cloud-cli-php/compare/v0.8.7...v0.8.8) - 2026-12-08

### What's Changed

* Bump [@oclif](https://github.com/oclif)/plugin-commands from 5.0.13 to 5.0.14 in the npm group by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/75
* Bump [@laravel](https://github.com/laravel)/baton to 0.1.3 by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/77
* Bump pnpm/action-setup from 4 to 6 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/74
* Bump type-fest from 5.9.0 to 6.0.3 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/76

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.7...v0.8.8

## [v0.8.7](https://github.com/laravel/cloud-cli-php/compare/v0.8.6...v0.8.7) - 2026-12-07

### What's Changed

* Sync domains: update the www redirect and wildcard by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/68
* Pin tsx to 4.23.13 and guard oclif's source mapping by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/69
* Load src directly in tests and pnpm dev by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/70
* Add mutation testing for a weekly audit by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/71
* Override qs to 6.17.1 by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/72
* Check cache:create and cache:update mask the connection they emit by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/73

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.6...v0.8.7

## [v0.8.6](https://github.com/laravel/cloud-cli-php/compare/v0.8.5...v0.8.6) - 2026-12-07

### What's Changed

* Bump minimatch from 11.0.9 to 11.0.10 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/54
* Wait out a database cluster that is still being updated by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/55
* Merge Dependabot's patch and minor updates once CI passes by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/56
* Fix daydream test by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/62
* Bump actions/upload-artifact from 4 to 7 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/57
* Bump peter-evans/create-pull-request from 7 to 8 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/58
* Bump actions/setup-node from 4 to 7 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/59
* Bump actions/checkout from 4 to 7 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/60
* Bump actions/download-artifact from 4 to 8 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/61
* Bump supports-hyperlinks from 4.5.0 to 5.0.0 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/66
* Bump oclif from 5.0.1 to 6.0.19 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/67
* Bump the npm group with 10 updates by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/63
* Bump string-width from 8.2.2 to 9.0.0 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/64

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.5...v0.8.6

## [v0.8.5](https://github.com/laravel/cloud-cli-php/compare/v0.8.4...v0.8.5) - 2026-12-04

### What's Changed

* Sync applications: accept the GitHub Enterprise source provider by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/47
* Sync databases: find clusters by name through filter\[name\] by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/48
* Sync commands: type command:list's status filter as CommandStatus by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/49
* Sync environments: record the slug's 63-character cap by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/51
* Sync applications: cap the slug at 63 characters by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/50
* Sync databases: accept the new 24xlarge and 48xlarge RDS sizes by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/52
* Sync environments: offer PHP 8.6 by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/53

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.4...v0.8.5

## [v0.8.4](https://github.com/laravel/cloud-cli-php/compare/v0.8.3...v0.8.4) - 2026-12-02

### What's Changed

* Agent kit starter by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/40
* Sync environments: publish attached bucket keys by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/41
* Sync webhook endpoints: read them from the vendored spec by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/42
* Bundle Baton by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/43
* Mask the nested environment's variables in instance JSON by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/44
* Bump ws from 8.22.2 to 8.23.1 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/45
* Fail the build when a model forgets to mask a nested model by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/46

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.3...v0.8.4

## [v0.8.3](https://github.com/laravel/cloud-cli-php/compare/v0.8.2...v0.8.3) - 2026-12-01

### What's Changed

* Drop the Baton checkout from CI by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/35
* Bump cross-spawn from 7.0.6 to 7.1.2 by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli/pull/34
* Sync environments: publish edge network, vanity domain and Nightwatch state by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/36
* Sync caches: publish the dedicated cluster a cache runs on by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/37
* Sync database clusters: publish version and dedicated cluster by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/38
* Make the update field list searchable by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/39

### New Contributors

* [@dependabot](https://github.com/dependabot)\[bot\] made their first contribution in https://github.com/laravel/cloud-cli/pull/34

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.2...v0.8.3

## [v0.8.2](https://github.com/laravel/cloud-cli-php/compare/v0.8.1...v0.8.2) - 2026-12-01

### What's Changed

- Bump homebrew retries by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/30
- Type an environment's serving as the object the API sends by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/31
- Sync applications: accept every name and slug the API does by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/33
- Sync environments: build add-ons, and environment:stop no longer cancels by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/32

**Full Changelog**: https://github.com/laravel/cloud-cli/compare/v0.8.1...v0.8.2

## [v0.8.1](https://github.com/laravel/cloud-cli-php/compare/v0.6.0...v0.8.1) - 2026-11-30

### What's Changed

- Project detector primitives by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/1
- Add PKCE and state checking to `cloud auth` by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/2
- Pilot by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/3
- Sync environments with the current API spec by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/7
- Sync environments with the current Cloud API spec: Model gateway key by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/8
- Sync environments with the current API spec: read-only build token by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/9
- Add cache:start and cache:stop by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/10
- Add database-cluster:start and database-cluster:stop by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/11
- Add websocket-cluster:start and websocket-cluster:stop by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/12
- Sync environments: primary domain, dedicated cluster and AWS role by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/13
- Read error logs in environment:logs by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/14
- Publish an application's source control provider by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/15
- Publish why Cloud started a deployment by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/16
- Send an idempotency key with every POST and PATCH by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/17
- Add Model gateway commands by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/18
- Wait out a queued deployment in environment:start by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/19
- Bucket keys on environment:update, a feedback command, and smaller fixes by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/20
- Add webhook-endpoint commands by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/21
- Homebrew tap by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/22
- Point URLs at the renamed repositories by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/24
- Fix CI test timeout by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/23
- Budget for model keys by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/26
- Use basename for file names so Windows paths work by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/27
- Offer the laravel-go and laravel-rust starter kits in new by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli/pull/28

### New Contributors

- [@joetannenbaum](https://github.com/joetannenbaum) made their first contribution in https://github.com/laravel/cloud-cli/pull/1

**Full Changelog**: https://github.com/laravel/cloud-cli/commits/v0.8.1

## [v0.6.0](https://github.com/laravel/cloud-cli-php/compare/v0.5.3...v0.6.0) - 2026-09-04

### What's Changed

- Support GitLab as a source provider by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/217
- Support Bitbucket as a source provider by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/218
- Bound the site-readiness poll in ship and survive connection failures by [@usamamuneerchaudhary](https://github.com/usamamuneerchaudhary) in https://github.com/laravel/cloud-cli-php/pull/216
- Drop several fields that are ultimately unused by the API by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/219

**Full Changelog**: https://github.com/laravel/cloud-cli-php/compare/v0.5.3...v0.6.0

## [v0.5.3](https://github.com/laravel/cloud-cli-php/compare/v0.5.2...v0.5.3) - 2026-09-03

### What's Changed

- Package updates by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/199
- Mask API tokens in auth:token --list by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/200
- Replace `selectWithContext` with `select` by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/201
- Dropped handrolled notification for Prompts by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/202
- Swap handrolled dynamic spinner component for Prompts task component by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/203
- Add Claude.md by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/204
- Add commands for managing secrets by [@ryangjchandler](https://github.com/ryangjchandler) in https://github.com/laravel/cloud-cli-php/pull/209
- fix database API compatibility by [@jewei](https://github.com/jewei) in https://github.com/laravel/cloud-cli-php/pull/205
- Add --root-directory support to application:create and ship by [@WendellAdriel](https://github.com/WendellAdriel) in https://github.com/laravel/cloud-cli-php/pull/208
- Fix bucket key secret never being returned by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/211
- Document managed-queue, tinker and skills:install commands in README by [@usamamuneerchaudhary](https://github.com/usamamuneerchaudhary) in https://github.com/laravel/cloud-cli-php/pull/210
- Fix database-snapshot:get and :delete hitting a 404 by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/212
- Replace the dead env var replace action with delete by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/213
- Add the missing stopped websocket server status by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/214
- Prepare CLI to be released with Bosun by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/215

### New Contributors

- [@ryangjchandler](https://github.com/ryangjchandler) made their first contribution in https://github.com/laravel/cloud-cli-php/pull/209
- [@jewei](https://github.com/jewei) made their first contribution in https://github.com/laravel/cloud-cli-php/pull/205
- [@WendellAdriel](https://github.com/WendellAdriel) made their first contribution in https://github.com/laravel/cloud-cli-php/pull/208
- [@usamamuneerchaudhary](https://github.com/usamamuneerchaudhary) made their first contribution in https://github.com/laravel/cloud-cli-php/pull/210

**Full Changelog**: https://github.com/laravel/cloud-cli-php/compare/v0.5.2...v0.5.3

## [v0.5.2](https://github.com/laravel/cloud-cli-php/compare/v0.5.1...v0.5.2) - 2026-08-18

### What's Changed

- Read the API token from LARAVEL_CLOUD_TOKEN and make auth:token scriptable by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/197
- Fix self-update 404 by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/198

**Full Changelog**: https://github.com/laravel/cloud-cli-php/compare/v0.5.1...v0.5.2

## [v0.5.1](https://github.com/laravel/cloud-cli-php/compare/v0.5.0...v0.5.1) - 2026-08-18

### What's Changed

- Add Dependabot cooldown of 5 days by [@nunomaduro](https://github.com/nunomaduro) in https://github.com/laravel/cloud-cli-php/pull/166
- Enable Dependabot auto-merge by [@nunomaduro](https://github.com/nunomaduro) in https://github.com/laravel/cloud-cli-php/pull/167
- Bump actions/checkout from 6.0.2 to 6.0.3 in the github-actions group by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli-php/pull/169
- Bump shivammathur/setup-php from 2.37.1 to 2.37.2 in the github-actions group by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli-php/pull/170
- Bump actions/checkout from 6.0.3 to 7.0.0 in the github-actions group by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli-php/pull/171
- Bump actions/checkout from 7.0.0 to 7.0.1 in the github-actions group by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli-php/pull/176
- Reduce PHAR size with new build script by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/180
- Fix missing corners on header-less tables by [@WaleedHU](https://github.com/WaleedHU) in https://github.com/laravel/cloud-cli-php/pull/178
- Upgrade to Laravel 13 by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/181
- Rename hibernation to scale to zero across user-facing output by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/184
- Respect CLOUD_BASE_URL in built binaries by [@fideloper](https://github.com/fideloper) in https://github.com/laravel/cloud-cli-php/pull/182
- Fix static analysis workflow by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/185
- Mask credentials in JSON output, not just environment variables by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/186
- Fix database-restore:create fataling on every invocation by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/187
- Fix database-cluster:update ignoring every option by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/188
- Fix instance:create scaling type handling by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/189
- Include database, cache and websocket relationships when fetching environments by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/190
- Register prompt fallbacks for our custom prompts so they work on Windows by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/191
- Make repo:config work non-interactively by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/192
- Scope form fields per resource, and stop retrying requests that cannot succeed by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/193
- Fail with a readable error when the API sends back something that is not JSON by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/194
- Add merged PRs to the release script by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/195

### New Contributors

- [@WaleedHU](https://github.com/WaleedHU) made their first contribution in https://github.com/laravel/cloud-cli-php/pull/178
- [@fideloper](https://github.com/fideloper) made their first contribution in https://github.com/laravel/cloud-cli-php/pull/182

**Full Changelog**: https://github.com/laravel/cloud-cli-php/compare/v0.5.0...v0.5.1

## [v0.5.0](https://github.com/laravel/cloud-cli-php/compare/v0.4.2...v0.5.0) - 2026-06-01

### What's Changed

- Bump shivammathur/setup-php from 2.37.0 to 2.37.1 in the github-actions group across 1 directory by [@dependabot](https://github.com/dependabot)\[bot\] in https://github.com/laravel/cloud-cli-php/pull/161
- Add managed queue commands by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/164

### New Contributors

- [@dependabot](https://github.com/dependabot)\[bot\] made their first contribution in https://github.com/laravel/cloud-cli-php/pull/161

**Full Changelog**: https://github.com/laravel/cloud-cli-php/compare/v0.4.2...v0.5.0

## [v0.4.2](https://github.com/laravel/cloud-cli-php/compare/v0.4.1...v0.4.2) - 2026-05-18

### What's Changed

- Fix ASCII art alignment by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/159
- Fix command history spinner by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/160
- Pin GitHub Actions to commit SHAs and add Dependabot config by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/156

**Full Changelog**: https://github.com/laravel/cloud-cli-php/compare/v0.4.1...v0.4.2

## [v0.4.1](https://github.com/laravel/cloud-cli-php/compare/v0.4.0...v0.4.1) - 2026-05-16

**Full Changelog**: https://github.com/laravel/cloud-cli-php/compare/v0.4.0...v0.4.1

## [v0.4.0](https://github.com/laravel/cloud-cli-php/compare/v0.3.0...v0.4.0) - 2026-05-16

### What's Changed

- Add --history flag to command:run by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/157
- Autocomplete artisan commands in command:run prompt by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/158

**Full Changelog**: https://github.com/laravel/cloud-cli-php/compare/v0.3.0...v0.4.0

## [v0.3.0](https://github.com/laravel/cloud-cli-php/compare/v0.2.6...v0.3.0) - 2026-04-30

### What's Changed

- feat(billing): add usage command by [@Frostist](https://github.com/Frostist) in https://github.com/laravel/cloud-cli-php/pull/153

### New Contributors

- [@Frostist](https://github.com/Frostist) made their first contribution in https://github.com/laravel/cloud-cli-php/pull/153

**Full Changelog**: https://github.com/laravel/cloud-cli-php/compare/v0.2.6...v0.3.0

## [v0.2.6](https://github.com/laravel/cloud-cli-php/compare/v0.2.5...v0.2.6) - 2026-04-28

### What's Changed

- Mask environment variable values in JSON output by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/155

**Full Changelog**: https://github.com/laravel/cloud-cli-php/compare/v0.2.5...v0.2.6

## [v0.2.5](https://github.com/laravel/cloud-cli-php/compare/v0.2.4...v0.2.5) - 2026-04-21

### What's Changed

- Attach database, cache, and WebSocket app via environment:update by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/147
- Accept bucket arg on bucket-key:delete and bucket-key:update by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/148
- Return SUCCESS when list commands find no results by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/149
- Fix websocket-cluster:create in non-interactive mode by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/150
- Fix websocket-application:create in non-interactive mode by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/151
- Fix instance:create in non-interactive mode by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/152

**Full Changelog**: https://github.com/laravel/cloud-cli-php/compare/v0.2.4...v0.2.5

## [v0.2.4](https://github.com/laravel/cloud-cli-php/compare/v0.2.3...v0.2.4) - 2026-04-20

### What's Changed

- Removed redundant null coalesce by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/145
- Added install skills middleware by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/146

**Full Changelog**: https://github.com/laravel/cloud-cli-php/compare/v0.2.3...v0.2.4

## [v0.2.3](https://github.com/laravel/cloud-cli-php/compare/v0.2.2...v0.2.3) - 2026-04-20

- Move all packages from `require` to `require-dev` to avoid conflicts on installation by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/144

## [v0.2.2](https://github.com/laravel/cloud-cli-php/compare/v0.2.1...v0.2.2) - 2026-04-10

- Add `skills:install` command by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/143

## [v0.2.1](https://github.com/laravel/cloud-cli-php/compare/v0.2.0...v0.2.1) - 2026-04-10

- Allow `tinker` to run non-interactively by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/142

## [v0.2.0](https://github.com/laravel/cloud-cli-php/compare/v0.1.18...v0.2.0) - 2026-04-10

- Add `tinker` Command by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/141
- \[main\] \[bug\] Catch RequestException instead of Throwable in DatabaseDelete by [@JoshSalway](https://github.com/JoshSalway) in https://github.com/laravel/cloud-cli-php/pull/138
- \[main\] \[cleanup\] Remove commented-out dead code from EnvironmentVariables by [@JoshSalway](https://github.com/JoshSalway) in https://github.com/laravel/cloud-cli-php/pull/137
- \[main\] \[bug\] Guard against empty token list in auth:token --remove by [@JoshSalway](https://github.com/JoshSalway) in https://github.com/laravel/cloud-cli-php/pull/134
- \[main\] \[bug\] Use self::FAILURE constant in InstanceDelete by [@JoshSalway](https://github.com/JoshSalway) in https://github.com/laravel/cloud-cli-php/pull/133
- \[main\] \[bug\] Remove credential leak in database:open by [@JoshSalway](https://github.com/JoshSalway) in https://github.com/laravel/cloud-cli-php/pull/132
- \[main\] \[bug\] Fix method typo getWorkerDefult in BackgroundProcessCreate by [@JoshSalway](https://github.com/JoshSalway) in https://github.com/laravel/cloud-cli-php/pull/131
- \[main\] \[bug\] Fix Saloon RequestException import in 7 delete commands by [@JoshSalway](https://github.com/JoshSalway) in https://github.com/laravel/cloud-cli-php/pull/104

## [v0.1.18](https://github.com/laravel/cloud-cli-php/compare/v0.1.17...v0.1.18) - 2026-04-03

- Tell non-interactive users that deploy command is switching to ship by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/129

## [v0.1.17](https://github.com/laravel/cloud-cli-php/compare/v0.1.16...v0.1.17) - 2026-04-03

- Optimize CLI for AI agents in non-interactive mode by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/118
- Fix Font::load crash on Windows by [@JoshSalway](https://github.com/JoshSalway) in https://github.com/laravel/cloud-cli-php/pull/111
- De-dupe tokens on successful auth by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/119
- \[main\] \[bug\] Fix browser and file manager commands on Windows and Linux by [@JoshSalway](https://github.com/JoshSalway) in https://github.com/laravel/cloud-cli-php/pull/117
- Fix TypeError when startedAt is null in monitor renderers by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/120
- Global `--fields` option to reduce `--json` payload by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/121
- Monitor commands non-interactively by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/122
- Better confirm destructive in non interactive mode by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/123
- Include sent values for errors in non-interactive mode by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/124
- Update `deploy` description to point towards `ship` for new apps by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/125
- Added aliases for both human and agent friendly, guessable command names by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/126
- Fix: undefined index on IP Address table by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/127
- `deploy` ships in non-interactive mode if no app exists by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/128

## [v0.1.16](https://github.com/laravel/cloud-cli-php/compare/v0.1.15...v0.1.16) - 2026-03-30

- Upgrade saloonphp/saloon from v3 to v4 by [@pushpak1300](https://github.com/pushpak1300) in https://github.com/laravel/cloud-cli-php/pull/116

## [v0.1.15](https://github.com/laravel/cloud-cli-php/compare/v0.1.14...v0.1.15) - 2026-03-16

- Fixed Safari auth flow by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/59

## [v0.1.14](https://github.com/laravel/cloud-cli-php/compare/v0.1.13...v0.1.14) - 2026-03-12

- Send CLI version by [@mateusjatenee](https://github.com/mateusjatenee) in https://github.com/laravel/cloud-cli-php/pull/19
- Don't require an auth token for completions by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/20
- Better non-interactive mode detection by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/21

## [v0.1.13](https://github.com/laravel/cloud-cli-php/compare/v0.1.12...v0.1.13) - 2026-03-11

- Makes imports consistent by [@nunomaduro](https://github.com/nunomaduro) in https://github.com/laravel/cloud-cli-php/pull/17
- PHPStan and CI flow by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/18

## [v0.1.12](https://github.com/laravel/cloud-cli-php/compare/v0.1.11...v0.1.12) - 2026-03-10

- Detect agent and terminal by [@mateusjatenee](https://github.com/mateusjatenee) in https://github.com/laravel/cloud-cli-php/pull/12
- Composer update by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/15
- Fix: RepoConfig select LazyCollection error by [@joetannenbaum](https://github.com/joetannenbaum) in https://github.com/laravel/cloud-cli-php/pull/16

## [v0.1.11](https://github.com/laravel/cloud-cli-php/compare/v0.1.10...v0.1.11) - 2026-03-02

## [v0.1.10](https://github.com/laravel/cloud-cli-php/compare/v0.1.9...v0.1.10) - 2026-03-02

## [v0.1.9](https://github.com/laravel/cloud-cli-php/compare/v0.1.8...v0.1.9) - 2026-03-02

## [v0.1.8](https://github.com/laravel/cloud-cli-php/compare/v0.1.7...v0.1.8) - 2026-03-02

## [v0.1.7](https://github.com/laravel/cloud-cli-php/compare/v0.1.6...v0.1.7) - 2026-03-02

## [v0.1.6](https://github.com/laravel/cloud-cli-php/compare/v0.1.5...v0.1.6) - 2026-03-02

## [v0.1.5](https://github.com/laravel/cloud-cli-php/compare/v0.1.4...v0.1.5) - 2026-03-02

## [v0.1.4](https://github.com/laravel/cloud-cli-php/compare/v0.1.3...v0.1.4) - 2026-03-02

## [v0.1.3](https://github.com/laravel/cloud-cli-php/compare/v0.1.2...v0.1.3) - 2026-03-02

## v0.1.2 - 2026-03-02

Initial release.
