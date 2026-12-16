#!/usr/bin/env -S node --import tsx
import { execute, type Interfaces } from '@oclif/core'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Windows searches the working directory before PATH when resolving a bare command name, so a
// `git.cmd` committed to a cloned repository would run in place of git. execa honors this variable
// and skips that step; every spawn here goes through execa.
if (process.platform === 'win32') {
  process.env.NoDefaultCurrentDirectoryInExePath ??= '1'
}

process.env.NODE_ENV = 'development'

// oclif maps `./dist/index.js` back to source only when it can register tsx itself, and otherwise
// runs the last build without a word. This process already runs under tsx, so point every target
// at the source and skip the mapping. The manifest is ignored for the same reason: it lists the
// commands of the last build.
const SOURCES: Record<string, string> = {
  './dist/index.js': './src/index.ts',
  './dist/laravel-cli.js': './src/core/laravel-cli.ts',
}

const pjson = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  (_key, value: unknown) => (typeof value === 'string' ? (SOURCES[value] ?? value) : value),
) as Interfaces.PJSON

await execute({
  development: true,
  loadOptions: { root: fileURLToPath(new URL('..', import.meta.url)), pjson, ignoreManifest: true },
})
