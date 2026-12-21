import { describe, expect, it } from 'vite-plus/test'
import { many, one, ORGANIZATION, rels, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const MAIN = res('databaseSchemas', '4021', { name: 'main', status: 'available' })
const REPORTS = res('databaseSchemas', '4022', { name: 'reports', status: 'available' })

const CLUSTER = res(
  'databases',
  'db-1',
  { name: 'primary', type: 'laravel_mysql', status: 'running', region: 'us-east-2' },
  { databases: rels('databaseSchemas', ['4021', '4022']) },
)

const SUPERUSER = res(
  'databaseUsers',
  'dbu-super',
  {
    username: 'laravel',
    type: 'superuser',
    status: 'available',
    created_at: '2026-01-02T03:04:05.000000Z',
  },
  { databases: rels('databaseSchemas', ['4021', '4022']) },
)

const READER = res(
  'databaseUsers',
  'dbu-1',
  {
    username: 'app_reader',
    type: 'read_only',
    status: 'available',
    created_at: '2026-01-02T03:04:05.000000Z',
  },
  { databases: rels('databaseSchemas', ['4022']) },
)

const READ = {
  ...ORGANIZATION,
  'GET /databases/clusters': many([CLUSTER], [MAIN, REPORTS]),
  'GET /databases/clusters/{database}': one(CLUSTER, [MAIN, REPORTS]),
  'GET /databases/clusters/{database}/users': many([SUPERUSER, READER], [MAIN, REPORTS]),
  'GET /databases/clusters/{database}/users/{databaseUser}': one(READER, [REPORTS]),
}

describe('database-user:list and :get', () => {
  it('ties each user to its own databases, which a list sends side by side', async () => {
    const run = await runCloud(['database-user:list', 'db-1'], READ)

    succeeded(run)
    expect(run.to('GET /databases/clusters/{database}/users')[0]?.query.get('include')).toBe(
      'databases',
    )
    expect(run.payload).toEqual([
      expect.objectContaining({
        id: 'dbu-super',
        type: 'superuser',
        databases: [
          expect.objectContaining({ id: '4021', name: 'main' }),
          expect.objectContaining({ id: '4022', name: 'reports' }),
        ],
      }),
      expect.objectContaining({
        id: 'dbu-1',
        username: 'app_reader',
        databases: [expect.objectContaining({ id: '4022', name: 'reports' })],
      }),
    ])
  })

  it('finds a user by username', async () => {
    const run = await runCloud(['database-user:get', 'db-1', 'app_reader'], READ)

    succeeded(run)
    expect(run.payload).toMatchObject({ id: 'dbu-1', username: 'app_reader', type: 'read_only' })
  })

  it('fetches a user by id under its cluster', async () => {
    const run = await runCloud(['database-user:get', 'db-1', 'dbu-1'], READ)

    succeeded(run)
    expect(run.to('GET /databases/clusters/{database}/users/{databaseUser}')[0]?.path).toBe(
      '/databases/clusters/db-1/users/dbu-1',
    )
  })
})

describe('database-user:create', () => {
  const created = res('databaseUsers', 'dbu-2', {
    username: 'app_writer',
    type: 'read_write',
    status: 'creating',
    created_at: '2026-01-02T03:04:05.000000Z',
    password: 'one-time-password',
  })
  const routes = { ...READ, 'POST /databases/clusters/{database}/users': one(created) }

  it('sends read_write and no databases when nothing else was asked for', async () => {
    const run = await runCloud(['database-user:create', 'db-1', '--username=app_writer'], routes)

    succeeded(run)
    expect(run.to('POST /databases/clusters/{database}/users')[0]?.body).toEqual({
      username: 'app_writer',
      type: 'read_write',
      databases: [],
    })
  })

  it('sends databases named by id or by name as ids', async () => {
    const run = await runCloud(
      [
        'database-user:create',
        'db-1',
        '--username=app_writer',
        '--type=read_only',
        '--database=main',
        '--database=4022',
      ],
      routes,
    )

    succeeded(run)
    expect(run.to('POST /databases/clusters/{database}/users')[0]?.body).toEqual({
      username: 'app_writer',
      type: 'read_only',
      databases: ['4021', '4022'],
    })
    expect(run.payload).toMatchObject({
      databases: [
        expect.objectContaining({ name: 'main' }),
        expect.objectContaining({ name: 'reports' }),
      ],
    })
  })

  it('masks the one-time password, and says so, unless --show-sensitive', async () => {
    const masked = await runCloud(['database-user:create', 'db-1', '--username=app_writer'], routes)
    const shown = await runCloud(
      ['database-user:create', 'db-1', '--username=app_writer', '--show-sensitive'],
      routes,
    )

    succeeded(masked)
    succeeded(shown)
    expect(masked.payload).toMatchObject({ password: expect.not.stringContaining('one-time') })
    expect(masked.stderr).toContain('--show-sensitive')
    expect(shown.payload).toMatchObject({ password: 'one-time-password' })
    expect(shown.stderr).not.toContain('"warning":true')
  })

  it('refuses a database the cluster does not have, before sending anything', async () => {
    const run = await runCloud(
      ['database-user:create', 'db-1', '--username=app_writer', '--database=missing'],
      routes,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('Unknown database [missing]')
    expect(run.to('POST /databases/clusters/{database}/users')).toHaveLength(0)
  })

  it('refuses a permission that cannot be given', async () => {
    const run = await runCloud(
      ['database-user:create', 'db-1', '--username=app_writer', '--type=superuser'],
      routes,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /databases/clusters/{database}/users')).toHaveLength(0)
  })
})

describe('database-user:update', () => {
  const routes = {
    ...READ,
    'PATCH /databases/clusters/{database}/users/{databaseUser}': one(READER),
  }

  it('sends the current databases beside a new permission, since the API replaces both', async () => {
    const run = await runCloud(
      ['database-user:update', 'db-1', 'app_reader', '--type=read_write', '--force'],
      routes,
    )

    succeeded(run)
    expect(run.to('PATCH /databases/clusters/{database}/users/{databaseUser}')[0]?.body).toEqual({
      type: 'read_write',
      databases: ['4022'],
    })
  })

  it('replaces the databases and keeps the permission', async () => {
    const run = await runCloud(
      ['database-user:update', 'db-1', 'app_reader', '--database=main', '--force'],
      routes,
    )

    succeeded(run)
    expect(run.to('PATCH /databases/clusters/{database}/users/{databaseUser}')[0]?.body).toEqual({
      type: 'read_only',
      databases: ['4021'],
    })
  })

  it('takes away every database with --no-databases', async () => {
    const run = await runCloud(
      ['database-user:update', 'db-1', 'app_reader', '--no-databases', '--force'],
      routes,
    )

    succeeded(run)
    expect(run.to('PATCH /databases/clusters/{database}/users/{databaseUser}')[0]?.body).toEqual({
      type: 'read_only',
      databases: [],
    })
  })

  it('refuses --database beside --no-databases', async () => {
    const run = await runCloud(
      ['database-user:update', 'db-1', 'app_reader', '--database=main', '--no-databases'],
      routes,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('PATCH /databases/clusters/{database}/users/{databaseUser}')).toHaveLength(0)
  })

  it('refuses the superuser by name', async () => {
    const run = await runCloud(
      ['database-user:update', 'db-1', 'laravel', '--type=read_only', '--force'],
      routes,
    )

    expect(run.exitCode).not.toBe(0)
    // By name, and before the permission is checked: the superuser's own type is not one that
    // can be given, so that refusal would fire too and also say `superuser`.
    expect(run.error?.message).toContain("laravel is the cluster's superuser")
    expect(run.to('PATCH /databases/clusters/{database}/users/{databaseUser}')).toHaveLength(0)
  })
})

describe('database-user:delete', () => {
  const routes = {
    ...READ,
    'DELETE /databases/clusters/{database}/users/{databaseUser}': { status: 204 },
  }

  it('deletes a user once --force is given', async () => {
    const run = await runCloud(['database-user:delete', 'db-1', 'app_reader', '--force'], routes)

    succeeded(run)
    expect(run.to('DELETE /databases/clusters/{database}/users/{databaseUser}')[0]?.path).toBe(
      '/databases/clusters/db-1/users/dbu-1',
    )
  })

  it('refuses the superuser, which Cloud manages', async () => {
    const run = await runCloud(['database-user:delete', 'db-1', 'laravel', '--force'], routes)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain("laravel is the cluster's superuser")
    expect(run.to('DELETE /databases/clusters/{database}/users/{databaseUser}')).toHaveLength(0)
  })

  it('picks the only user that is not the superuser, rather than asking', async () => {
    const run = await runCloud(['database-user:delete', 'db-1', '--force'], routes)

    succeeded(run)
    expect(run.to('DELETE /databases/clusters/{database}/users/{databaseUser}')[0]?.path).toBe(
      '/databases/clusters/db-1/users/dbu-1',
    )
  })
})
