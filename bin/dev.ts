#!/usr/bin/env -S node --import tsx
import { execute } from '@oclif/core'

// Windows searches the working directory before PATH when resolving a bare command name, so a
// `git.cmd` committed to a cloned repository would run in place of git. execa honors this variable
// and skips that step; every spawn here goes through execa.
if (process.platform === 'win32') {
  process.env.NoDefaultCurrentDirectoryInExePath ??= '1'
}

process.env.NODE_ENV = 'development'

await execute({ development: true, dir: import.meta.url })
