import { Command } from '@oclif/core'
import { bulleted, heading, keyValue, link, numbered } from '../ui/elements.js'
import type { EnvironmentLog } from '../models/types.js'
import type { Poll } from '../ui/output.js'

/**
 * Scaffolding for eyeballing the UI components in each of their states — `pnpm dev
 * playground:select` and friends.
 *
 * Hidden rather than dev-only: the command ids come from `oclif.manifest.json`, so anything
 * registered conditionally is simply unreachable once a build has been run.
 */

/** Dynamic, so the lazy-UI guard stays green — nothing static may pull Ink into the entry. */
const output = () => import('../ui/output.js')

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

abstract class PlaygroundCommand extends Command {
  static override hidden = true

  /** oclif warns about a command that never parses, and each of these takes no input. */
  protected async start(): Promise<typeof import('../ui/output.js')> {
    await this.parse()

    return output()
  }
}

const COMPONENTS: readonly (readonly [string, string])[] = [
  ['playground:select', 'Select prompt — scrolling, wrapping, validation'],
  ['playground:confirm', 'Confirm — y/n, toggling, required'],
  ['playground:multiselect', 'Multi-select — toggle, toggle all, required'],
  ['playground:text', 'Text input — placeholder, default, validation'],
  ['playground:password', 'Password — masked input, required, validation'],
  ['playground:textarea', 'Textarea — wrapping, row movement, Ctrl-D to submit'],
  ['playground:autocomplete', 'Autocomplete — ghost text, tab to accept'],
  ['playground:number', 'Number — arrow stepping, min/max, validation'],
  ['playground:table', 'Data table — scrolling viewport, search, selection'],
  ['playground:pagedtable', 'Paged data table — 2,500 rows, loaded as you scroll, searched'],
  ['playground:statictable', 'Static table — multi-line cells, no interaction'],
  ['playground:notes', 'Notes, the answered box and data lists'],
  ['playground:callout', 'Callout — headings, lists, key/value pairs and links'],
  ['playground:datetime', 'Date and time — a bounded moment, a field at a time'],
  ['playground:codeblock', 'Code block — highlighted source and its result'],
  ['playground:spinner', 'Spinner'],
  ['playground:slidein', 'Slide in — the ASCII announcement'],
  ['playground:task', 'Task — status, messages and a window onto its output'],
  ['playground:monitor', 'Deploy monitor — idle, in flight, and what it leaves behind'],
  ['playground:logs', 'Log view — the four kinds of entry, printed and then tailed'],
  ['playground:metrics', 'Metrics — sparklines, a shared and a per-row scale, a gap, a failure'],
  ['playground:watchtower', 'Watchtower — the full screen, live, with a deployment in flight'],
]

export class Playground extends PlaygroundCommand {
  static override description = 'List the component playgrounds'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Playground')
    ui.dataList(COMPONENTS.map(([id, description]) => [id, description] as const))
  }
}

const REGIONS = [
  { value: 'us-east-1', label: 'N. Virginia (us-east-1)' },
  { value: 'us-east-2', label: 'Ohio (us-east-2)' },
  { value: 'us-west-1', label: 'N. California (us-west-1)' },
  { value: 'us-west-2', label: 'Oregon (us-west-2)' },
  { value: 'eu-west-1', label: 'Ireland (eu-west-1)' },
  { value: 'eu-central-1', label: 'Frankfurt (eu-central-1)' },
  { value: 'ap-southeast-1', label: 'Singapore (ap-southeast-1)' },
  { value: 'ap-southeast-2', label: 'Sydney (ap-southeast-2)' },
  { value: 'ap-northeast-1', label: 'Tokyo (ap-northeast-1)' },
  { value: 'sa-east-1', label: 'São Paulo (sa-east-1)' },
]

export class PlaygroundSelect extends PlaygroundCommand {
  static override description = 'Select prompt — scrolling, wrapping, validation'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Select')

    await ui.select({
      label: 'Which region?',
      searchable: true,
      info: (option) => option?.value,
      hint: 'Arrows, j/k, tab. `/` filters, esc clears.',
      options: REGIONS,
    })

    await ui.select({
      label: 'Deployment type',
      defaultValue: 'worker',
      hint: 'Short enough not to scroll. Pick the scheduler to see the warning state.',
      options: [
        { value: 'web', label: 'Web' },
        { value: 'worker', label: 'Worker' },
        { value: 'scheduler', label: 'Scheduler' },
      ],
      validate: (value) =>
        value === 'scheduler' ? 'Schedulers are not available on this plan.' : undefined,
    })
  }
}

export class PlaygroundConfirm extends PlaygroundCommand {
  static override description = 'Confirm — y/n, toggling, required'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Confirm')

    await ui.confirm({
      label: 'Deploy to production?',
      hint: 'y / n, or anything that moves a cursor.',
      info: (value) => (value ? 'will deploy' : 'will stop'),
    })

    // A backticked name in a box title: dim everywhere but the name, which stays full cyan. Chalk
    // nests, so this only works because `CodeSpans` styles the text *around* the span.
    await ui.confirm({
      label: 'Delete cache `sessions` and detach from associated environments?',
      defaultValue: false,
      yes: 'Delete it',
      no: 'Keep it',
      hint: 'The name reads the same here as it does in the success line afterwards.',
    })

    await ui.confirm({
      label: 'Delete this application?',
      defaultValue: false,
      yes: 'Delete it',
      no: 'Keep it',
      required: 'Say yes or cancel with ctrl-c.',
      hint: 'Answering no shows the warning state.',
    })
  }
}

export class PlaygroundMultiSelect extends PlaygroundCommand {
  static override description = 'Multi-select — toggle, toggle all, required'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Multi-select')

    await ui.multiselect({
      label: 'Which regions?',
      searchable: true,
      hint: 'Space toggles, ctrl-a toggles what is on screen, `/` filters.',
      info: (picked) => (picked.length === 0 ? 'none' : `${picked.length} of ${REGIONS.length}`),
      defaultValues: ['us-east-2'],
      options: REGIONS,
    })

    await ui.multiselect({
      label: 'Deployment types',
      hint: 'Short enough not to scroll. Submit nothing to see the warning state.',
      required: 'Pick at least one type.',
      options: [
        { value: 'web', label: 'Web' },
        { value: 'worker', label: 'Worker' },
        { value: 'scheduler', label: 'Scheduler' },
      ],
    })
  }
}

export class PlaygroundText extends PlaygroundCommand {
  static override description = 'Text input — placeholder, default, validation'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Text input')

    await ui.text({
      label: 'Application name',
      placeholder: 'my-application',
      hint: 'Letters, numbers and dashes.',
    })

    await ui.text({
      label: 'Root directory',
      defaultValue: '/',
      required: 'A root directory is required.',
      validate: (value) => (value.startsWith('/') ? undefined : 'Must start with a slash.'),
    })
  }
}

const ARTISAN_COMMANDS = [
  'migrate',
  'migrate:fresh',
  'migrate:rollback',
  'migrate:status',
  'queue:work',
  'queue:restart',
  'cache:clear',
  'config:cache',
  'route:list',
  'storage:link',
]

export class PlaygroundAutoComplete extends PlaygroundCommand {
  static override description = 'Autocomplete — ghost text, tab to accept'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Autocomplete')

    await ui.autocomplete({
      label: 'Command',
      options: ARTISAN_COMMANDS,
      placeholder: 'migrate',
      hint: 'Up and down cycle the suggestion, tab or right accepts it.',
      required: true,
    })
  }
}

export class PlaygroundTextarea extends PlaygroundCommand {
  static override description = 'Textarea — wrapping, row movement, Ctrl-D to submit'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Textarea')

    await ui.textarea({
      label: 'Build command',
      defaultValue: 'composer install --no-dev --optimize-autoloader && npm ci && npm run build',
      hint: 'Enter starts a new line. Up and down move a row at a time.',
      required: true,
    })
  }
}

export class PlaygroundPassword extends PlaygroundCommand {
  static override description = 'Password — masked input, required, validation'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Password')

    await ui.password({
      label: 'Database password',
      placeholder: 'not shown once typed',
      hint: 'Arrows, ctrl-a/e, ctrl-w all still work.',
      required: true,
      validate: (value) => (value.length < 8 ? 'At least 8 characters.' : undefined),
    })
  }
}

export class PlaygroundNumber extends PlaygroundCommand {
  static override description = 'Number — arrow stepping, min/max, validation'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Number')

    await ui.number({
      label: 'How many instances?',
      defaultValue: 2,
      min: 1,
      max: 8,
      hint: 'Up and down step it. The arrows dim at each bound.',
      required: true,
    })
  }
}

const APPLICATIONS = Array.from({ length: 24 }, (_, index) => [
  `app-${(index + 1).toString().padStart(4, '0')}-4e0b-a720-9c2f1b7d8e3a`,
  `application-${index + 1}`,
  index % 3 === 0 ? 'us-east-2' : 'eu-west-1',
  `joetannenbaum/application-${index + 1}`,
])

export class PlaygroundTable extends PlaygroundCommand {
  static override description = 'Data table — scrolling viewport, search, selection'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Data table')

    await ui.dataTable({
      headers: ['ID', 'Name', 'Region', 'Repository'],
      rows: APPLICATIONS,
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Application' }),
    })
  }
}

/** The rows a paged API would serve, and the delay it would serve them with. */
const PAGED = Array.from({ length: 2500 }, (_, index) => [
  `app-${(index + 1).toString().padStart(5, '0')}`,
  `application-${index + 1}`,
  index % 3 === 0 ? 'us-east-2' : 'eu-west-1',
  `joetannenbaum/application-${index + 1}`,
])

export class PlaygroundPagedTable extends PlaygroundCommand {
  static override description = 'Paged data table — 2,500 rows, loaded as you scroll, searched'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Paged data table')

    let loaded = 100

    await ui.dataTable({
      headers: ['ID', 'Name', 'Region', 'Repository'],
      rows: PAGED.slice(0, loaded),
      feed: {
        total: PAGED.length,
        done: false,
        more: async () => {
          await sleep(600)

          const rows = PAGED.slice(loaded, loaded + 100)

          loaded += rows.length

          return { rows, done: loaded >= PAGED.length }
        },
        // A partial match on the name, the way `filter[name]` answers.
        search: async (query) => {
          await sleep(400)

          return PAGED.filter((row) => (row[1] ?? '').includes(query.toLowerCase())).slice(0, 100)
        },
      },
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Application' }),
    })
  }
}

export class PlaygroundStaticTable extends PlaygroundCommand {
  static override description = 'Static table — multi-line cells, no interaction'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Static table')

    ui.table({
      headers: ['Identifier', 'Type', 'Profile', 'CPU Hours', 'Cost'],
      rows: [
        ['env-a224', 'web', 'Standard\n2 vCPU, 4 GB', '128.40', '$24.18'],
        ['env-b118', 'worker', 'Compact\n1 vCPU, 2 GB', '12.05', '$1.94'],
        ['env-c907', 'scheduler', 'Compact\n1 vCPU, 2 GB', '0.40', '$0.06'],
      ],
    })

    ui.table({
      rows: [
        ['Total', '$26.18'],
        ['Credit Applied', '-$5.00'],
      ],
    })
  }
}

export class PlaygroundNotes extends PlaygroundCommand {
  static override description = 'Notes, the answered box and data lists'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Notes')
    ui.info('An informational note.')
    ui.success('A successful one.')
    ui.warning('A warning.')
    ui.error('And a failure.')

    ui.answered('Application', 'laracon-us-2026-admin', 'app-a2249faa')

    ui.dataList([
      ['Name', 'laracon-us-2026-admin'],
      ['Region', 'us-east-2'],
      ['Environments', [['production', 'env-a224'] as const, ['staging', 'env-b118'] as const]],
      ['Repository', null],
    ])
  }
}

export class PlaygroundCallout extends PlaygroundCommand {
  static override description = 'Callout — headings, lists, key/value pairs and links'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Callout')

    ui.callout('Your application is ready', [
      'Nothing is deployed yet. Push a commit to `main`, or deploy what is already there.',
      heading('Deploy it'),
      numbered([
        'Run `cloud deploy` from the repository root.',
        'Watch it with `cloud deploy:monitor`, which streams until the deployment settles.',
      ]),
      heading('What you got'),
      keyValue({
        Region: 'us-east-2',
        Environment: 'production',
        Repository: 'laravel/laracon-us-2026-admin',
      }),
      link('https://cloud.laravel.com/docs/deploying', 'Deployment docs'),
    ])

    ui.callout(
      'Your plan does not cover this',
      [
        'A dedicated cluster needs the Business plan or above. Everything else here still works.',
        bulleted([
          'Upgrade from the dashboard, then run this again.',
          'Or create a shared cluster instead, which is available on every plan.',
        ]),
      ],
      { type: 'warning', info: 'org-a2249faa' },
    )

    ui.callout(
      'Deployed',
      [
        'Finished in 02:12.',
        link('https://store-production.laravel.cloud'),
        link(
          'https://cloud.laravel.com/joetannenbaum/cloud-js-tinkering/production/deployments',
          'Deployment history',
        ),
      ],
      { type: 'success', info: 'depl-9f2a1c' },
    )

    ui.callout(
      'That did not work',
      'The repository could not be reached. Check the app has access.',
      {
        type: 'error',
      },
    )
  }
}

export class PlaygroundDateTime extends PlaygroundCommand {
  static override description = 'Date and time — a bounded moment, a field at a time'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Point in time')

    const latest = new Date()
    const earliest = new Date(latest.getTime() - 7 * 24 * 60 * 60 * 1000)

    ui.info('Seven days of history, as a database with a week of retention would have.')

    const chosen = await ui.dateTime({ label: 'Restore to', earliest, latest })

    ui.success(chosen.toISOString())
  }
}

export class PlaygroundCodeBlock extends PlaygroundCommand {
  static override description = 'Code block — highlighted source and its result'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Code block')

    ui.codeBlock(
      "$user = User::query()->where('email', 'joe@laravel.com')->firstOrFail();\n$user->subscriptions()->active()->count();",
    )

    ui.codeBlock('= 3', 'result')
  }
}

export class PlaygroundSpinner extends PlaygroundCommand {
  static override description = 'Spinner'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Spinner')

    await ui.spin('Fetching applications...', () => sleep(3000))

    ui.success('Done.')
  }
}

const BUILD_OUTPUT = [
  'npm install',
  'added 412 packages in 6s',
  'vite v7.2.0 building for production...',
  'transforming...',
  '✓ 184 modules transformed.',
  'rendering chunks...',
  'dist/index.html                 0.46 kB',
  'dist/assets/index-C2f9a1.css   12.31 kB',
  'dist/assets/index-9b31fe.js   142.07 kB',
  '✓ built in 3.12s',
  'npm install',
  'added 412 packages in 6s',
  'vite v7.2.0 building for production...',
  'transforming...',
  '✓ 184 modules transformed.',
  'rendering chunks...',
  'dist/index.html                 0.46 kB',
  'dist/assets/index-C2f9a1.css   12.31 kB',
  'dist/assets/index-9b31fe.js   142.07 kB',
  '✓ built in 3.12s',
]

export class PlaygroundSlideIn extends PlaygroundCommand {
  static override description = 'Slide in — the ASCII announcement'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Deploying')

    await ui.slideIn('TO THE *CLOUD*')

    ui.success('Done.')
  }
}

export class PlaygroundTask extends PlaygroundCommand {
  static override description = 'Task — status, messages and a window onto its output'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Task')

    await ui.task({ label: 'Deploying', status: 'Connecting', keepSummary: true }, async (log) => {
      log.status('Installing dependencies')

      for (const line of BUILD_OUTPUT) {
        await sleep(400)
        log.write(`${line}\n`)
      }

      log.success('Dependencies installed')
      log.status('Building assets')
      await sleep(800)

      log.warning('2 peer dependency warnings')
      await sleep(800)

      log.status('Uploading')
      await sleep(800)
      log.success('Deployed to production')
    })

    // A prompt straight after a task, which is the sequence that caught `task` leaking its
    // claim on the screen: every prompt after the first one was refused with "another view is
    // on screen". `ship` hit it for real, between creating the application and asking what to
    // enable.
    await ui.confirm({ label: 'Ask something once the task is done?' })
  }
}

export class PlaygroundMonitor extends PlaygroundCommand {
  static override description = 'Deploy monitor — idle, in flight, and what it leaves behind'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Monitor Application Deployments')

    await ui.slideIn('EYES ON THE *SKY*')

    const startedAt = new Date(Date.now() - 42_000).toISOString()

    const first = { id: 'depl-9f2a1c', title: 'Add the thing', author: 'joe' }
    const second = { id: 'depl-4c81be', title: 'Bump the dependency', author: 'taylor' }

    // Both endings and both idle states, in the order they happen: nothing, a deployment that
    // succeeds, nothing again, then one that fails. Running out of script leaves it idle, so the
    // give-up countdown is watchable too.
    const script: readonly Poll[] = [
      { state: 'idle' },
      { state: 'running', deployment: { ...first, status: 'Build running', startedAt } },
      { state: 'running', deployment: { ...first, status: 'Build succeeded!', startedAt } },
      { state: 'running', deployment: { ...first, status: 'Deployment running', startedAt } },
      {
        state: 'finished',
        deployment: {
          ...first,
          duration: '02:14',
          failureReason: null,
          failedStep: null,
          failed: false,
        },
      },
      { state: 'idle' },
      { state: 'running', deployment: { ...second, status: 'Build running', startedAt } },
      {
        state: 'finished',
        deployment: {
          ...second,
          duration: '00:37',
          failureReason: '`npm run build` exited with code 1',
          failedStep: `Failed at Running build commands. The output is in \`cloud deployment:logs ${second.id}\`.`,
          failed: true,
        },
      },
    ]

    let step = 0

    await ui.deployMonitor({
      poll: () => Promise.resolve(script[step++] ?? { state: 'idle' }),
      // Only there so the `o` hint appears once something has landed; nothing to open with no API.
      onOpen: () => {},
      idleMs: 2500,
      activeMs: 900,
      giveUpMs: 15_000,
    })
  }
}

const LOG_ENTRIES: readonly EnvironmentLog[] = [
  {
    message: '',
    level: 'info',
    type: 'access',
    loggedAt: '2026-09-16T08:49:12.000000Z',
    data: { status: 200, method: 'GET', path: '/checkout', duration_ms: 12 },
  },
  {
    message: '',
    level: 'warning',
    type: 'access',
    loggedAt: '2026-09-16T08:49:14.000000Z',
    data: { status: 404, method: 'GET', path: '/favicon.ico', duration_ms: 3 },
  },
  {
    message: 'User logged in',
    level: 'info',
    type: 'application',
    loggedAt: '2026-09-16T08:49:15.000000Z',
    data: { channel: 'production', context: null, extra: null },
  },
  {
    message: JSON.stringify({ message: 'Order placed', order: 4821, total: '129.00' }),
    level: 'info',
    type: 'application',
    loggedAt: '2026-09-16T08:49:16.000000Z',
    data: { channel: 'orders', context: null, extra: null },
  },
  {
    message: 'Call to a member function format() on null',
    level: 'error',
    type: 'exception',
    loggedAt: '2026-09-16T08:49:17.000000Z',
    data: {
      class: 'RuntimeException',
      code: 500,
      file: 'app/Http/Controllers/OrderController.php',
    },
  },
  {
    message: 'Scaling web from 2 to 4 instances',
    level: 'debug',
    type: 'system',
    loggedAt: '2026-09-16T08:49:20.000000Z',
    data: null,
  },
]

export class PlaygroundLogs extends PlaygroundCommand {
  static override description = 'Log view — the four kinds of entry, printed and then tailed'

  async run(): Promise<void> {
    const ui = await this.start()

    ui.intro('Environment Logs')
    ui.info('Fetching logs since 2026-09-16 07:49:12 UTC.')
    ui.logs(LOG_ENTRIES)

    let step = 0

    // Two arrive, then nothing, then two more — so the footer's countdown is watchable and the
    // static lines can be seen landing above it.
    await ui.logTail({
      everyMs: 2500,
      poll: () => {
        step += 1

        if (step === 1) {
          return Promise.resolve([])
        }

        return Promise.resolve(step % 2 === 0 ? LOG_ENTRIES.slice(0, 2) : [])
      },
    })
  }
}

export class PlaygroundMetrics extends PlaygroundCommand {
  static override description =
    'Metrics — sparklines, a shared and a per-row scale, a gap, a failure'

  async run(): Promise<void> {
    const ui = await this.start()
    const { showMetrics } = await import('../core/metrics.js')

    // A day at twenty-minute intervals, which is roughly what `24h` sends.
    const points = 72
    const at = (index: number): string =>
      new Date(Date.UTC(2026, 8, 23, 0, index * 20)).toISOString()

    const series = (labels: string[], value: (index: number, line: number) => number | null) => {
      const data = Array.from({ length: points }, (_, index) => ({
        x: at(index),
        y: labels.map((_, line) => value(index, line)),
      }))

      return {
        labels,
        data,
        average: labels.map((_, line) => {
          const present = data
            .map((point) => point.y[line])
            .filter((entry): entry is number => typeof entry === 'number')

          return present.reduce((sum, entry) => sum + entry, 0) / present.length
        }),
      }
    }

    const responses = series(
      ['1/2/3XX', '4XX', '5XX'],
      (index, line) =>
        [800 + 400 * Math.sin(index / 5), 30 + (index % 7), index === 50 ? 40 : 0][line] ?? 0,
    )

    // A count's `average` is its sum, as Cloud sends it.
    responses.average = responses.labels.map((_, line) =>
      responses.data.reduce((sum, point) => sum + (point.y[line] ?? 0), 0),
    )

    ui.intro('Metrics')

    showMetrics(
      ui,
      [
        {
          view: { title: 'CPU', unit: 'ratio', summary: 'average', scale: 'shared' },
          series: series(['web', 'queue-worker'], (index, line) =>
            line === 0
              ? Math.max(0, 0.22 + 0.12 * Math.sin(index / 6) + (index === 50 ? 0.55 : 0))
              : 0.03,
          ),
        },
        {
          view: { title: 'Memory', unit: 'ratio', summary: 'average', scale: 'shared' },
          // A stretch with no points, which draws as a gap rather than as zero.
          series: series(['web', 'queue-worker'], (index, line) =>
            index > 30 && index < 36 ? null : line === 0 ? 0.41 + index / 400 : 0.18,
          ),
        },
        {
          view: { title: 'HTTP responses', unit: 'count', summary: 'total', scale: 'row' },
          series: responses,
        },
        {
          view: { title: 'Replicas', unit: 'count', summary: 'average', scale: 'shared' },
          // What Cloud sends for a metric it could not read.
          series: null,
        },
        {
          view: { title: 'Web workers', unit: 'count', summary: 'average', scale: 'shared' },
          series: series(
            ['Active', 'Idle', 'Limit'],
            (index, line) => [4 + (index % 5), 10 - (index % 5), 20][line] ?? 0,
          ),
        },
      ],
      '24h',
    )
  }
}

export class PlaygroundWatchtower extends PlaygroundCommand {
  static override description = 'Watchtower — the full screen, live, with a deployment in flight'

  async run(): Promise<void> {
    const ui = await this.start()
    const { ApplicationModel } = await import('../models/application.js')
    const { EnvironmentModel } = await import('../models/environment.js')
    const { InstanceModel } = await import('../models/instance.js')
    const { DeploymentModel } = await import('../models/deployment.js')
    const { emptyWatch } = await import('../core/watchtower.js')

    ui.intro('Watchtower')

    const ago = (seconds: number): string => new Date(Date.now() - seconds * 1000).toISOString()
    const paths = ['/', '/checkout', '/api/cart', '/products/42', '/login', '/api/search?q=hat']

    // Two minutes of traffic: a steady rate with a burst, the odd 404 and 500, a slow endpoint,
    // health checks on their timer, and a few application logs and one exception among them.
    const window = (): EnvironmentLog[] => {
      const logs: EnvironmentLog[] = []

      for (let second = 120; second > 0; second -= 0.4) {
        const burst = second < 40 && second > 25
        const path = paths[Math.floor(Math.random() * paths.length)] ?? '/'

        if (!burst && Math.random() < 0.4) {
          continue
        }

        logs.push({
          message: '',
          level: 'info',
          type: 'access',
          loggedAt: ago(second),
          data: {
            method: path.startsWith('/api') && Math.random() < 0.3 ? 'POST' : 'GET',
            path,
            status: Math.random() < 0.03 ? 500 : Math.random() < 0.06 ? 404 : 200,
            duration_ms: Math.round((path === '/checkout' ? 350 : 30) + Math.random() * 120),
          },
        })
      }

      for (let second = 118; second > 0; second -= 10) {
        logs.push({
          message: '',
          level: 'info',
          type: 'access',
          loggedAt: ago(second),
          data: {
            method: 'GET',
            path: '/healthz-a1b2',
            status: 200,
            duration_ms: 1,
            user_agent: 'kube-probe/1.30',
          },
        })
      }

      logs.push(
        {
          message: 'Order 1042 placed',
          level: 'info',
          type: 'application',
          loggedAt: ago(14),
          data: { channel: 'orders' },
        },
        {
          message: 'Payment gateway slow to respond',
          level: 'warning',
          type: 'application',
          loggedAt: ago(33),
          data: null,
        },
        {
          message: 'Call to a member function format() on null',
          level: 'error',
          type: 'exception',
          loggedAt: ago(51),
          data: { class: 'Error', code: 500 },
        },
        {
          message: 'Container restarted',
          level: 'info',
          type: 'system',
          loggedAt: ago(90),
          data: null,
        },
      )

      return logs
    }

    const series = (labels: string[], value: (index: number, line: number) => number) => ({
      labels,
      average: labels.map((_, line) => value(0, line)),
      data: Array.from({ length: 18 }, (_, index) => ({
        x: ago((18 - index) * 1200),
        y: labels.map((_, line) => value(index, line)),
      })),
    })

    const application = ApplicationModel.fromResource({
      type: 'applications',
      id: 'app-1',
      attributes: { name: 'storefront', slug: 'storefront', region: 'us-east-2' },
    } as never)

    const environment = EnvironmentModel.fromResource({
      type: 'environments',
      id: 'env-1',
      attributes: {
        name: 'production',
        status: 'running',
        php_major_version: '8.4',
        node_version: '22',
        uses_octane: true,
        vanity_domain: 'storefront-production.laravel.cloud',
      },
    } as never)

    const instance = (id: string, name: string, type: string) =>
      InstanceModel.fromResource({
        type: 'instances',
        id,
        attributes: { name, type, max_replicas: 4, min_replicas: 1 },
      } as never)

    let deployedAt = Date.now()

    const deployment = () =>
      DeploymentModel.fromResource({
        type: 'deployments',
        id: 'depl-7',
        attributes: {
          status: Date.now() - deployedAt < 45_000 ? 'build.running' : 'deployment.succeeded',
          commit_hash: '9f3c2ab41',
          commit_message: 'Cache the product listing for guests',
          commit_author: 'Taylor',
          started_at: new Date(deployedAt).toISOString(),
          finished_at:
            Date.now() - deployedAt < 45_000 ? null : new Date(deployedAt + 45_000).toISOString(),
        },
      } as never)

    const watch = {
      ...emptyWatch(application, environment),
      instances: [instance('inst-1', 'web', 'app'), instance('inst-2', 'jobs', 'managed_queue')],
      deployments: [deployment()],
      metrics: {
        period: '6h',
        availablePeriods: ['6h', '24h', '3d', '7d', '30d'],
        cpuUsage: series(['web', 'worker'], (index, line) =>
          line === 0 ? 0.2 + 0.15 * Math.sin(index / 3) : 0.08,
        ),
        memoryUsage: series(['web', 'worker'], (index, line) =>
          line === 0 ? 0.45 + index / 100 : 0.3,
        ),
        httpResponseCount: {
          ...series(['1/2/3XX', '4XX', '5XX'], (_, line) => [800, 12, 2][line] ?? 0),
          average: [14_400, 216, 36],
        },
        replicaCount: series(['web', 'worker'], (index, line) =>
          line === 0 ? (index > 12 ? 3 : 2) : 1,
        ),
        webWorkersCount: series(
          ['Active', 'Idle', 'Limit'],
          (index, line) => [3 + (index % 3), 5, 8][line] ?? 0,
        ),
      },
      failedJobs: { 'inst-2': 3 },
      logs: { entries: window(), sampled: false },
      usage: {
        currency: 'USD',
        period: 0,
        currentSpendCents: 4_218,
        bandwidth: { costCents: 0, usagePercentage: 18, allowanceBytes: 1e11 },
        credits: { usedCents: 1_000, totalCents: 5_000 },
        alert: null,
        resourcesTotalCostCents: 0,
        addonsTotalCostCents: 0,
        applicationCount: 1,
        applicationsTotalCostCents: 0,
        environmentUsageTotalCostCents: 0,
        lastUpdatedAt: null,
        availablePeriods: [],
        databases: [],
        caches: [],
        buckets: [],
        websockets: [],
        applications: [],
        addonItems: [],
        environmentUsageItems: [],
      },
    }

    // Fast clocks, so a minute in the playground shows every panel change at least once. The
    // deployment starts over every two minutes, and usage fails now and then so the footer shows.
    const { duration } = await import('../core/format.js')
    const started = Date.now()

    await ui.watchtower({
      initial: watch,
      windowSeconds: 120,
      includeProbes: false,
      everyMs: {
        environment: 5000,
        instances: 10_000,
        deployments: 2000,
        metrics: 10_000,
        failedJobs: 7000,
        logs: 2000,
        usage: 10_000,
      },
      read: (source) => {
        if (source === 'logs') {
          return Promise.resolve({ logs: { entries: window(), sampled: false } })
        }

        if (source === 'deployments') {
          return Promise.resolve({ deployments: [deployment()] })
        }

        if (source === 'environment') {
          deployedAt = Date.now() - deployedAt > 120_000 ? Date.now() : deployedAt
        }

        if (source === 'usage' && Math.random() < 0.3) {
          return Promise.reject(new Error('The API took too long to answer.'))
        }

        return Promise.resolve({})
      },
    })

    ui.success(`Environment \`production\` watched for ${duration((Date.now() - started) / 1000)}.`)
  }
}

export const PLAYGROUND_COMMANDS = {
  playground: Playground,
  'playground:select': PlaygroundSelect,
  'playground:confirm': PlaygroundConfirm,
  'playground:multiselect': PlaygroundMultiSelect,
  'playground:text': PlaygroundText,
  'playground:autocomplete': PlaygroundAutoComplete,
  'playground:textarea': PlaygroundTextarea,
  'playground:password': PlaygroundPassword,
  'playground:number': PlaygroundNumber,
  'playground:table': PlaygroundTable,
  'playground:pagedtable': PlaygroundPagedTable,
  'playground:statictable': PlaygroundStaticTable,
  'playground:notes': PlaygroundNotes,
  'playground:callout': PlaygroundCallout,
  'playground:datetime': PlaygroundDateTime,
  'playground:codeblock': PlaygroundCodeBlock,
  'playground:spinner': PlaygroundSpinner,
  'playground:slidein': PlaygroundSlideIn,
  'playground:task': PlaygroundTask,
  'playground:monitor': PlaygroundMonitor,
  'playground:logs': PlaygroundLogs,
  'playground:metrics': PlaygroundMetrics,
  'playground:watchtower': PlaygroundWatchtower,
}
