import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vite-plus/test'

// Without one, oclif labels a topic with its first command's description: `application  Create a
// new application`.
describe('oclif topics', () => {
  it('describes every command directory', () => {
    const { oclif } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      oclif: { topics: Record<string, { description: string }> }
    }

    const directories = readdirSync('src/commands', { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()

    expect(Object.keys(oclif.topics).sort()).toEqual(directories)
  })
})
