import { existsSync, readFileSync } from 'node:fs'
import { readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Compares every ported command against the PHP it was ported from: flags, arguments, the intro,
 * what gets announced, the empty-state warning and the table headers.
 *
 * This is the check that catches a dropped flag or a missing `answered` — the kind of miss that
 * is invisible to `--json` and obvious to anyone running the command. It needs the PHP repo
 * beside this one, so it is not part of `verify`; run it after porting.
 */

const PHP = join(homedir(), 'Dev/cloud-cli/app/Commands')

if (!existsSync(PHP)) {
  console.log(`No PHP CLI at ${PHP} — skipping.`)
  process.exit(0)
}

/**
 * Everything this check is knowingly not going to match, and why.
 *
 * Two kinds live here. Some are real divergences — a gap still to port, or a PHP quirk not worth
 * copying. The rest are the check's own blind spots: it reads source, so a label held in a spec
 * object or a spinner in a shared module is invisible to it however right the output is. Both are
 * written out so the list stays a record rather than a mute allowlist.
 */
const ALLOWED = {
  'application:update': {
    labels:
      'Slack channel is prompted for here; the PHP defines it and silently resends what it already had.',
  },
  'application:list': {
    answered:
      'No Organization box. The PHP announces it in all six list commands; here only the five whose resource has no other owner do.',
  },
  'environment:list': {
    answered: 'One Application box, not one per environment — and ours comes from the resolver.',
  },
  'domain:update': { labels: 'The PHP defines getNewIsPrimary and never calls it.' },
  'command:get': {
    dataList:
      'No Updated At row. The PHP prints one from a property `CodeExecution` does not have, so it is always empty.',
  },
  'auth:token': {
    info: 'The PHP puts the docs URL in an `info` line; ours is a callout with a real link in it.',
  },
  'skills:install': {
    success: 'The PHP joins with PHP_EOL, which does not survive being read out of source.',
  },
  browser: { info: 'Both sides build these by concatenation, from opposite ends.' },
  dashboard: { info: 'Same.' },
  usage: {
    info: 'The section headings go through one helper.',
    dataList: 'The summary is assembled by `summaryOf`, not written out.',
  },
  'background-process:create': {
    labels: 'The worker settings are a table of specs.',
    dataList: 'Same table of specs.',
  },
  'database-cluster:delete': {
    spinners: 'The PHP concatenates the schema name in, so its label reads as bare "...".',
    dataList: 'One line, which the block matcher does not see.',
  },
  'deployment:get': { dataList: 'Built by `describe`, and two of its rows span lines.' },
  'environment:get': { dataList: 'Built by `describe`.' },
  'background-process:update': { labels: 'The worker settings are a table of specs.' },
  'instance:create': { labels: 'Both threshold prompts go through one helper.' },
  'instance:update': { labels: 'The field specs carry the labels.' },
  'managed-queue:create': { labels: 'The number prompts go through one helper.' },
  'secret:create': { labels: 'The value prompt is built once, then shown masked or not.' },
  'secret:update': { labels: 'The value prompt is built once, then shown masked or not.' },
  'websocket-application:update': { labels: 'Both timeout prompts go through one helper.' },
}

/**
 * Commands that are ours rather than ports, so "no PHP counterpart" is the expected answer and
 * not a finding. A command lands here when the endpoint behind it appeared in the spec after the
 * PHP CLI stopped being the reference — see `.github/workflows/spec-drift.yml`.
 */
const NOT_A_PORT = new Set([])

const commands = Object.keys(JSON.parse(readFileSync('oclif.manifest.json', 'utf8')).commands)
  .filter((id) => !id.startsWith('playground'))
  .sort()

const phpFiles = readdirSync(PHP)
  .filter((name) => name.endsWith('.php'))
  .map((name) => [name, readFileSync(join(PHP, name), 'utf8')])

const CONCERNS = join(PHP, '../Concerns')

/**
 * A command's prompts are as likely to live in a trait it uses as in the command itself, so the
 * traits are folded in — but only the ones it calls into. `ApplicationCreate` imports
 * `RequiresRemoteGitRepo` and never touches it, and folding that in would invent a whole flow.
 */
function withConcerns(text) {
  const used = [...text.matchAll(/^\s{4}use ([A-Z]\w+);/gm)]
    .map((match) => join(CONCERNS, `${match[1]}.php`))
    .filter((path) => existsSync(path))
    .map((path) => readFileSync(path, 'utf8'))
    .filter((trait) =>
      all(trait, /protected function (\w+)\(/g).some((method) =>
        new RegExp(`\\$this->${method}\\(`).test(text),
      ),
    )

  return [text, ...used].join('\n')
}

const findPhp = (id) => {
  const text = phpFiles.find(([, body]) =>
    new RegExp(`\\$signature\\s*=\\s*'${id}[\\s'\\n]`).test(body),
  )?.[1]

  return text === undefined ? undefined : withConcerns(text)
}

/**
 * The PHP side folds in `app/Concerns` and nothing else, so this folds in the modules that answer
 * to those and no more. A resolver's strings live in `app/Resolvers` and the base class's in
 * `BaseCommand`, neither of which the PHP side reads, so folding ours in would compare a command
 * against more than the command it was ported from.
 */
const NOT_A_CONCERN = /^(?:cloud-command|resolvers?|resolve-.*|token)$/

/**
 * The mirror of `withConcerns`: our own shared modules hold prompts and spinners too — the region
 * default, the git-repo flow — so a command's `core/` imports are folded in when it calls them.
 */
function withModules(text, seen = new Set()) {
  // `import(...)` as well as `from`: a module that only draws is usually lazily imported, so
  // reading static imports alone would go blind on exactly the ones that hold prompts.
  const imported = [...text.matchAll(/(?:from|import\()\s*'(\.[^']*\/core\/[^']+)\.js'/g)]
    .map((match) => match[1].split('/core/')[1])
    .filter((name) => !NOT_A_CONCERN.test(name))
    .map((name) => join('src/core', `${name}.ts`))
    .filter((path) => existsSync(path) && !seen.has(path))

  let combined = text

  for (const path of imported) {
    seen.add(path)

    const module = readFileSync(path, 'utf8')
    const exported = all(module, /export (?:async )?(?:function|const) (\w+)/g)

    // A module that never touches the UI has no prompt or spinner to contribute, and its string
    // literals are as likely to be a format helper's as anything a person sees.
    const draws = /\bui[.:]/.test(module)

    if (draws && exported.some((name) => new RegExp(`\\b${name}\\(`).test(text))) {
      combined = `${combined}\n${withModules(module, seen)}`
    }
  }

  return combined
}

const findJs = (id) => {
  const [resource, verb] = id.split(':')

  // `usage`, `deploy` and the rest have no topic, so they are a file rather than a directory.
  if (verb === undefined) {
    const single = join('src/commands', `${resource}.ts`)

    return existsSync(single) ? withModules(readFileSync(single, 'utf8')) : null
  }

  const direct = join('src/commands', resource, `${verb}.ts`)

  if (existsSync(direct)) {
    return withModules(readFileSync(direct, 'utf8'))
  }

  const folder = join('src/commands', resource)

  if (!existsSync(folder)) {
    return null
  }

  const file = readdirSync(folder).find((name) => name.replace('.ts', '') === verb)

  return file === undefined ? null : withModules(readFileSync(join(folder, file), 'utf8'))
}

const all = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[1])
const unique = (values) => [...new Set(values)].sort((a, b) => a.localeCompare(b))

/**
 * Interpolation is spelled differently in each language and says the same thing, so both sides
 * collapse to `%` and only the words around it are compared.
 */
const shape = (text) =>
  text
    .replace(/\{\$[^}]*\}|\$\{(?:[^{}]|\{[^}]*\})*\}|\$[A-Za-z_][\w>-]*/g, '%')
    // Symfony's `<comment>`/`<info>` markup is presentation, and nothing here uses it.
    .replace(/<\/?[a-z]+>/g, '')

/** Every spinner label in both codebases ends in an ellipsis, which is all it takes to find them. */
const SPINNER = /['"`]([^'"`\n]*\.\.\.)['"`]/g

/**
 * A prompt label. Prompts' helpers take the label first, so a PHP call may never spell `label:`
 * out; one pass over both spellings catches either.
 *
 * Compared as a set, not a sequence. Comparing the **order** was tried and does not work here:
 * our house style puts a helper below its caller, so source order is not call order, and every
 * command that asks a question from a function reads as reordered when it is not. The order of
 * the questions still matters — it just has to be checked by reading the two commands.
 */
const PHP_LABEL =
  /(?:label:\s*|\b(?:confirm|text|select|password|number|multiselect|search|textarea)\(\s*)(?:'([^']*)'|"([^"]*)")/g

/** Ours always names the label, and always first in the options object. */
const JS_LABEL = /ui\s*\.\s*\w+\(\{\s*label:\s*(?:'([^']*)'|`([^`]*)`)/g

/** Help text is not output, and `fieldsToChange` asks this once for everybody. */
const NOT_OUTPUT = (value) =>
  !value.includes('config.bin') && value !== 'What do you want to update?'

/** Quoted or backticked, since a JS success line usually interpolates and a PHP one sometimes does. */
const quoted = (text, pattern) =>
  [...text.matchAll(pattern)].map((match) =>
    shape((match[1] ?? match[2] ?? '').replace(/\\"/g, '"')),
  )

function phpBits(text) {
  const signature = /\$signature\s*=\s*'(.*?)';/s.exec(text)?.[1] ?? ''

  return {
    flags: unique(all(signature, /\{--([a-z0-9-]+)/g)),
    args: unique(all(signature, /\{([a-z][A-Za-z0-9]*)\??\*?\s*:/g)),
    intro: all(text, /intro\('([^']*)'\)/g)[0] ?? '',
    answered: all(text, /answered\(\s*(?:label:\s*)?'([^']*)'/g),
    warning: all(text, /warning\(\s*'([^']*)',?\s*\)/g),
    headers: all(text, /(?:headers:\s*|dataTable\(\s*)\[([^\]]*)\]/g).map((row) =>
      unique(all(row, /'([^']*)'/g)),
    ),
    aliases: unique(all(/\$aliases\s*=\s*\[(.*?)\]/s.exec(text)?.[1] ?? '', /'([^']*)'/g)),
    // `success('Attached: '.$names)` — the fragment plus a `%` for whatever follows it.
    success: concatenated(text, /(?<!\w)success\(\s*(?:'([^']*)'|"((?:[^"\\]|\\.)*)")(\s*\.)?/g),
    spinners: unique(quoted(text, SPINNER)).filter(NOT_OUTPUT),
    labels: unique(quoted(text, PHP_LABEL)).filter(NOT_OUTPUT),
    info: unique(concatenated(text, /(?<!\w)info\(\s*(?:'([^']*)'|"((?:[^"\\]|\\.)*)")(\s*\.)?/g)),
    dataList: dataListKeys(
      text,
      /dataList\(\s*(?:array_filter\(\s*)?\[([\s\S]*?)\n\s*\]\)/g,
      /^\s*'([^']*)'\s*=>/gm,
    ),
  }
}

/** A PHP line built by concatenation still starts with a quoted fragment; the rest becomes `%`. */
const concatenated = (text, pattern) =>
  [...text.matchAll(pattern)].map((match) =>
    shape(
      ((match[1] ?? match[2] ?? '') + (match[3] === undefined ? '' : '%')).replace(/\\"/g, '"'),
    ),
  )

/** The keys of every `dataList` in the file, flattened — a get command's whole human output. */
const dataListKeys = (text, block, key) =>
  [...text.matchAll(block)].flatMap((match) => [...match[1].matchAll(key)].map((m) => m[1]))

function jsBits(text) {
  const announced = all(text, /\bui\.answered\(\s*'([^']*)'/g)

  if (/announceOrganization\(/.test(text)) {
    announced.push('Organization')
  }

  return {
    flags: unique(all(text, /^\s{4}'?([a-z0-9-]+)'?:\s*Flags\./gm)),
    args: unique(all(text, /^\s{4}([a-zA-Z][A-Za-z0-9]*):\s*Args\./gm)),
    intro: all(text, /ui\.intro\('([^']*)'\)/g)[0] ?? '',
    answered: announced,
    warning: all(text, /ui\.warning\(\s*'([^']*)',?\s*\)/g),
    headers: all(text, /headers:\s*\[([^\]]*)\]/g).map((row) => unique(all(row, /'([^']*)'/g))),
    aliases: unique(
      all(/static override aliases = \[(.*?)\]/s.exec(text)?.[1] ?? '', /'([^']*)'/g),
    ),
    // `destroy()`'s `done:` is the success line for every delete command.
    success: quoted(text, /ui\.success\((?:'([^']*)'|`([^`]*)`)\)/g).concat(
      quoted(text, /done:\s*(?:'([^']*)'|`([^`]*)`)/g),
    ),
    spinners: unique(quoted(text, SPINNER)).filter(NOT_OUTPUT),
    // Anchored to the prompt call: a bare `label:` is as likely to be one option among many.
    labels: unique(quoted(text, JS_LABEL)).filter(NOT_OUTPUT),
    info: unique(quoted(text, /ui\.info\(\s*(?:'([^']*)'|`([^`]*)`)/g)),
    dataList: dataListKeys(text, /ui\.dataList\(\s*\[([\s\S]*?)\n\s*\]\)/g, /^\s*\[\s*'([^']*)'/gm),
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const findings = []

for (const id of commands) {
  const php = findPhp(id)
  const js = findJs(id)

  if (php === undefined && NOT_A_PORT.has(id)) {
    continue
  }

  if (php === undefined || js === null) {
    findings.push([id, 'missing', php === undefined ? 'no PHP counterpart' : 'no JS file'])
    continue
  }

  const a = phpBits(php)
  const b = jsBits(js)
  const allowed = ALLOWED[id] ?? {}

  for (const key of [
    'flags',
    'args',
    'answered',
    'warning',
    'headers',
    'aliases',
    'success',
    'spinners',
    'labels',
    'info',
    'dataList',
  ]) {
    if (allowed[key] === undefined && !same(a[key], b[key])) {
      findings.push([id, key, `php=${JSON.stringify(a[key])} js=${JSON.stringify(b[key])}`])
    }
  }

  if (allowed.intro === undefined && a.intro !== '' && b.intro !== '' && a.intro !== b.intro) {
    findings.push([id, 'intro', `php=${a.intro} js=${b.intro}`])
  }
}

for (const [id, key, detail] of findings) {
  console.log(`${id.padEnd(30)} ${key.padEnd(9)} ${detail}`)
}

console.log(
  findings.length === 0
    ? `${commands.length} commands match the PHP (allowing ${Object.keys(ALLOWED).length} recorded divergences).`
    : `\n${findings.length} findings across ${commands.length} commands.`,
)

process.exit(findings.length === 0 ? 0 : 1)
