/**
 * Fails if the terminal UI stack is statically reachable from the CLI entry point.
 *
 * Ink pulls in React, react-reconciler and yoga's wasm: about 120ms, most of a JSON run's startup.
 * Nothing on a `--json` path should touch it, so `src/ui/output.tsx` must only ever be reached
 * through a dynamic `await import(...)`. One stray top-level `import { Box } from 'ink'` in a
 * shared module undoes that, and no test would notice — startup would just quietly get slower.
 *
 * It walks every chunk the entry imports statically, not just the entry: the bundle splits shared
 * code into chunks, and a static import of Ink in any of them costs the same as one in the entry.
 * Dynamic imports are where the walk stops, which is the whole point of them.
 *
 * What costs startup is Node resolving and evaluating a module, which is exactly what a static
 * import causes; the build externalizes dependencies, so Ink's own code is never inlined.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

const ENTRY = 'dist/index.js'

const FORBIDDEN = new Map([
  ['@laravel/nib', "nib's surface, which loads Ink"],
  ['@laravel/nib/components', "nib's view pieces, which load Ink"],
  ['ink', 'the terminal renderer'],
  ['ink-testing-library', 'a test-only dependency'],
  ['@inkjs/ui', 'Ink prompt components'],
  ['react', 'pulled in by Ink'],
  ['react/jsx-runtime', 'what compiled JSX imports'],
  ['react-dom', 'pulled in by Ink'],
  ['react-reconciler', "Ink's reconciler"],
  ['yoga-layout', "Ink's flexbox engine (wasm)"],
])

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

/** Every file the entry reaches statically, with the chain that reached it. */
const chains = new Map([[ENTRY, [ENTRY]]])
const violations = []
const queue = [ENTRY]

while (queue.length > 0) {
  const file = queue.shift()

  for (const specifier of importsOf(file)) {
    if (FORBIDDEN.has(specifier)) {
      violations.push({ chain: chains.get(file), specifier })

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

if (violations.length > 0) {
  console.error(`${ENTRY} statically reaches the terminal UI stack:\n`)

  for (const { chain, specifier } of violations) {
    console.error(`  ${specifier} — ${FORBIDDEN.get(specifier)}`)
    console.error(`    via ${chain.map((file) => relative('dist', file)).join(' → ')}\n`)
  }

  console.error(
    'Reach the UI layer through a dynamic import instead, so JSON paths never load it:' +
      "\n  const ui = await import('../ui/output.js')",
  )
  process.exit(1)
}

console.log(`${ENTRY} keeps the UI stack lazy across ${chains.size} statically loaded files.`)
