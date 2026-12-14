import { describe, expect, it } from 'vite-plus/test'
import { pickSchema, schemaNameProblem } from '../../src/core/provision.js'
import { DatabaseClusterModel } from '../../src/models/database-cluster.js'
import { rels, res } from '../helpers/fixtures.js'

const cluster = (...names: string[]) =>
  DatabaseClusterModel.fromResource(
    res(
      'databases',
      'db-1',
      { name: 'shared', type: 'laravel_mysql', status: 'running', region: 'us-east-2' },
      {
        databases: rels(
          'databaseSchemas',
          names.map((_, index) => `dbs-${index}`),
        ),
      },
    ) as never,
    names.map((name, index) => res('databaseSchemas', `dbs-${index}`, { name })) as never,
  )

function scriptedUi(choice: string, typed = '') {
  const asked: { select: unknown[]; text: unknown[] } = { select: [], text: [] }

  const ui = {
    select: async (options: unknown) => {
      asked.select.push(options)

      return choice
    },
    text: async (options: unknown) => {
      asked.text.push(options)

      return typed
    },
  } as never

  return { ui, asked }
}

describe('pickSchema', () => {
  it('creates the derived name without asking when the cluster has no database by it', async () => {
    const { ui, asked } = scriptedUi('existing')

    expect(await pickSchema(ui, cluster('reports'), 'my_store')).toBe('my_store')
    expect(asked.select).toEqual([])
    expect(asked.text).toEqual([])
  })

  it('attaches the existing database when asked to', async () => {
    const { ui, asked } = scriptedUi('existing')

    expect(await pickSchema(ui, cluster('reports', 'my_store'), 'my_store')).toMatchObject({
      id: 'dbs-1',
      name: 'my_store',
    })
    expect(asked.text).toEqual([])
  })

  it('asks for a new name, suggesting one the cluster does not have', async () => {
    const { ui, asked } = scriptedUi('new', 'my_store_staging')

    expect(await pickSchema(ui, cluster('my_store', 'my_store_2'), 'my_store')).toBe(
      'my_store_staging',
    )
    expect(asked.text[0]).toMatchObject({ defaultValue: 'my_store_3', required: true })
  })

  it('refuses a name the cluster already has', async () => {
    const { ui, asked } = scriptedUi('new', 'x')

    await pickSchema(ui, cluster('my_store'), 'my_store')

    const { validate } = asked.text[0] as { validate: (value: string) => string | undefined }

    expect(validate('my_store')).toBe('A database named my_store already exists on this cluster')
    expect(validate('my_store_2')).toBeUndefined()
  })
})

describe('schemaNameProblem', () => {
  it.each(['ab', 'my-store_2', 'a'.repeat(40)])('accepts %s', (name) => {
    expect(schemaNameProblem(name, [])).toBeUndefined()
  })

  it.each(['a', 'a'.repeat(41), 'My_Store', 'my store', 'my.store'])('refuses %s', (name) => {
    expect(schemaNameProblem(name, [])).toBeDefined()
  })
})
