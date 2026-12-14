import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'

const MODELS = 'src/models'

type Loaded = { name: string; file: string; masks: boolean }

async function loadModels(): Promise<Loaded[]> {
  const files = readdirSync(MODELS).filter((file) => file.endsWith('.ts'))
  const loaded: Loaded[] = []

  for (const file of files) {
    const module = (await import(`../../${MODELS}/${file}`)) as Record<string, unknown>

    for (const [name, value] of Object.entries(module)) {
      if (typeof value === 'object' && value !== null && 'fromResource' in value) {
        loaded.push({ name, file, masks: (value as { masks?: boolean }).masks === true })
      }
    }
  }

  return loaded
}

// Loaded at collection, not inside the test: Stryker counts module code a test imports as that
// test's coverage, so `ignoreStatic` would keep every model's top-level mutants and run them here.
const models = await loadModels()

// A model without its own `mask` prints whatever it nests as is, which is how `instance:get`
// came to print its environment's variables in the clear.
describe('a model that nests a masked model', () => {
  it('passes the nested value through that model’s mask', () => {
    const masked = models.filter((model) => model.masks).map((model) => model.name)
    const files = [...new Set(models.map((model) => model.file))]

    const missing = files.flatMap((file) => {
      const source = readFileSync(join(MODELS, file), 'utf8')
      const nested = [...source.matchAll(/\b(\w+Model)\.fromResource\(/g)].map(
        (match) => match[1] ?? '',
      )

      return [...new Set(nested)]
        .filter((name) => masked.includes(name) && !source.includes(`${name}.mask(`))
        .map((name) => `${file} builds ${name} but never calls ${name}.mask`)
    })

    expect(masked).toContain('EnvironmentModel')
    expect(missing).toEqual([])
  })
})
