/**
 * Fails if the terminal UI stack is statically reachable from the CLI entry point.
 *
 * Baton's timeline — every prompt and view, and the Unicode width tables they measure with — takes
 * about 35ms to load, a large share of a JSON run's startup. Nothing on a `--json` path should
 * touch it, so `src/ui/output.ts` must only ever be reached through a dynamic `await import(...)`.
 * One stray top-level `import { block } from '@laravel/baton'` in a shared module undoes that, and no
 * test would notice — startup would just quietly get slower.
 *
 * It walks every chunk the entry imports statically, not just the entry: the bundle splits shared
 * code into chunks, and a static import of the timeline in any of them costs the same as one in the
 * entry. Dynamic imports are where the walk stops, which is the whole point of them.
 *
 * What costs startup is Node resolving and evaluating a module, which is exactly what a static
 * import causes. The build inlines Baton, so its entry points show up as the `// <path>` comment
 * Rolldown writes above each module, not as import specifiers.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

const ENTRY = 'dist/index.js'

const FORBIDDEN = new Map([
  ['index.js', "Baton's surface: every prompt and view"],
  ['components.js', "Baton's view pieces, which load the same"],
  ['testing.js', 'a test-only entry'],
])

const BATON_MODULE = /^\/\/ \S*\/@laravel\/baton\/dist\/(\S+)$/gm

if (!existsSync(ENTRY)) {
  console.error(`${ENTRY} not found — run \`pnpm run build\` first.`)
  process.exit(1)
}

/** Static `import … from "x"`, bare `import "x"` and `export … from "x"` at the top of a file. */
const importsOf = (file) =>
  [
    ...readFileSync(file, 'utf8').matchAll(
      /^(?:import|export)\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/gm,
    ),
  ].map((match) => match[1])

const batonModulesIn = (file) =>
  [...readFileSync(file, 'utf8').matchAll(BATON_MODULE)].map((match) => match[1])

/** Every file the entry reaches statically, with the chain that reached it. */
const chains = new Map([[ENTRY, [ENTRY]]])
const violations = []
const queue = [ENTRY]

while (queue.length > 0) {
  const file = queue.shift()

  for (const module of batonModulesIn(file)) {
    if (FORBIDDEN.has(module)) {
      violations.push({ chain: chains.get(file), module })
    }
  }

  for (const specifier of importsOf(file)) {
    if (specifier.startsWith('@laravel/baton')) {
      violations.push({ chain: chains.get(file), module: specifier, external: true })

      continue
    }

    if (!specifier.startsWith('.')) {
      continue
    }

    const next = join(dirname(file), specifier)

    if (!chains.has(next)) {
      chains.set(next, [...chains.get(file), next])
      queue.push(next)
    }
  }
}

// Without Rolldown's module comments the walk sees nothing and would pass every build.
const anyBatonEntry = readdirSync('dist')
  .filter((name) => name.endsWith('.js'))
  .some((name) => batonModulesIn(join('dist', name)).includes('index.js'))

if (!anyBatonEntry) {
  console.error("No chunk in dist names Baton's entry module, so this check can't see Baton.")
  process.exit(1)
}

if (violations.length > 0) {
  console.error(`${ENTRY} statically reaches the terminal UI stack:\n`)

  for (const { chain, module, external } of violations) {
    const reason = external
      ? 'Baton left external; the build should inline it'
      : FORBIDDEN.get(module)

    console.error(`  ${external ? module : `@laravel/baton/dist/${module}`} — ${reason}`)
    console.error(`    via ${chain.map((file) => relative('dist', file)).join(' → ')}\n`)
  }

  console.error(
    'Reach the UI layer through a dynamic import instead, so JSON paths never load it:' +
      "\n  const ui = await import('../ui/output.js')",
  )
  process.exit(1)
}

console.log(`${ENTRY} keeps the UI stack lazy across ${chains.size} statically loaded files.`)
