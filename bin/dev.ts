#!/usr/bin/env -S node --import tsx
import { execute } from '@oclif/core'

process.env.NODE_ENV = 'development'

await execute({ development: true, dir: import.meta.url })
