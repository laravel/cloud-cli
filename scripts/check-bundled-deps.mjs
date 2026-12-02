/**
 * Fails if `dist` imports a package that isn't in `dependencies`.
 *
 * Baton is inlined, so its own imports resolve from Cloud's install, not Baton's. A dependency
 * Baton adds and Cloud doesn't would crash the published CLI, and no test would notice: tests run
 * source, which reaches the real Baton package and its dependencies.
 */
import { builtinModules } from 'node:module'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8'))

const packageOf = (specifier) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/')

const isBuiltin = (specifier) =>
  specifier.startsWith('node:') || builtinModules.includes(packageOf(specifier))

const missing = new Map()

for (const name of readdirSync('dist').filter((name) => name.endsWith('.js'))) {
  const source = readFileSync(join('dist', name), 'utf8')
  const specifiers = [
    ...source.matchAll(/^(?:import|export)\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/gm),
    ...source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g),
  ].map((match) => match[1])

  for (const specifier of specifiers) {
    if (specifier.startsWith('.') || isBuiltin(specifier)) {
      continue
    }

    const pkg = packageOf(specifier)

    if (!(pkg in dependencies)) {
      missing.set(pkg, [...(missing.get(pkg) ?? []), name])
    }
  }
}

if (missing.size > 0) {
  console.error('dist imports packages missing from `dependencies`:\n')

  for (const [pkg, files] of missing) {
    console.error(`  ${pkg} — in ${[...new Set(files)].join(', ')}`)
  }

  process.exit(1)
}

console.log('Every package dist imports is in `dependencies`.')
