/**
 * Fails if the terminal UI stack is statically imported by the CLI entry point.
 *
 * Ink pulls in React, react-reconciler and yoga's wasm, which is most of the startup cost. Nothing
 * on a `--json` path should touch it, so `src/ui/output.tsx` must only ever be reached through a
 * dynamic `await import(...)`. One stray top-level `import { Box } from 'ink'` in a shared module
 * undoes that, and no test would notice — startup would just quietly get slower.
 *
 * Note this checks *static import statements*, not bundle contents: the build externalizes
 * dependencies, so Ink's own code is never inlined either way. What costs startup is Node
 * resolving and evaluating the module, which is exactly what a static import causes.
 */
import { readFileSync } from 'node:fs'

const BUNDLE = 'dist/index.js'

const FORBIDDEN = new Map([
  ['@laravel/nib', "nib's surface, which loads Ink"],
  ['@laravel/nib/components', "nib's view pieces, which load Ink"],
  ['ink', 'the terminal renderer'],
  ['ink-testing-library', 'a test-only dependency'],
  ['@inkjs/ui', 'Ink prompt components'],
  ['react', 'pulled in by Ink'],
  ['react-dom', 'pulled in by Ink'],
  ['react-reconciler', "Ink's reconciler"],
  ['yoga-layout', "Ink's flexbox engine (wasm)"],
])

let bundle

try {
  bundle = readFileSync(BUNDLE, 'utf8')
} catch {
  console.error(`${BUNDLE} not found — run \`pnpm run build\` first.`)
  process.exit(1)
}

/** Static `import ... from "x"` and bare `import "x"` at the top level of the bundle. */
const imported = new Set(
  [...bundle.matchAll(/^import\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/gm)].map(
    (match) => match[1],
  ),
)

const violations = [...imported].filter((specifier) => FORBIDDEN.has(specifier))

if (violations.length > 0) {
  console.error(`${BUNDLE} statically imports the terminal UI stack:\n`)

  for (const specifier of violations) {
    console.error(`  ${specifier} — ${FORBIDDEN.get(specifier)}`)
  }

  console.error(
    '\nReach the UI layer through a dynamic import instead, so JSON paths never load it:' +
      "\n  const { renderStatic } = await import('../ui/render.js')",
  )
  process.exit(1)
}

console.log(
  `${BUNDLE} keeps the UI stack lazy — ${imported.size} static imports: ${[...imported].join(', ')}`,
)
