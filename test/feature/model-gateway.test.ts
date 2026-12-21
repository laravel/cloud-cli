import { describe, expect, it } from 'vite-plus/test'
import { environment, many, one, ORGANIZATION, res, rels } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

/**
 * Shapes from Cloud's `ModelGatewayKeyResource`, `GatewayModelResource`,
 * `ModelGatewayCreditsResource`, `ModelGatewayLogResource` and `FetchModelGatewayMetrics`. The
 * envelopes (paginator `meta`, `{ data }` around the credits, `y: [n]` in metrics) match
 * production responses recorded on 2026-11-29; that organization had no keys or requests, so the
 * records inside follow the resources.
 */

const KEY_ATTRIBUTES = {
  name: 'production',
  prefix: 'lcai_',
  last_four: 'a1b2',
  access_level: 'external',
  budget_cents: null,
  budget_exhausted_at: null,
  spend_cents: 420,
  budget_remaining_cents: null,
  budget_resets_at: null,
  last_accessed_at: '2026-11-28T10:00:00.000000Z',
  revoked_at: null,
  created_at: '2026-11-01T03:04:05.000000Z',
}

const KEY = res('model_gateway_keys', 'mgk-1', KEY_ATTRIBUTES, {
  environments: rels('environments', ['env-1']),
})

const REVOKED = res('model_gateway_keys', 'mgk-2', {
  ...KEY_ATTRIBUTES,
  name: 'old',
  revoked_at: '2026-11-20T00:00:00.000000Z',
})

const paginated = <T>(data: readonly T[], extra: Record<string, unknown> = {}) => ({
  data,
  meta: { current_page: 1, last_page: 1, per_page: 100, total: data.length, ...extra },
})

const MODEL = {
  id: 'openai/gpt-oss-120b',
  name: 'GPT OSS 120B',
  provider: 'openai',
  provider_label: 'OpenAI',
  type: 'chat',
  format: 'openai',
  endpoint: 'https://gateway.laravel.cloud/v1/chat/completions',
  aliases: ['gpt-oss-120b'],
  context_window: 131072,
  max_output_tokens: 32768,
  description: null,
  info_url: null,
  terms_url: null,
  retention_days: 0,
  retention_label: 'Prompts and responses are not retained',
  pricing: {
    input: '0.15',
    output: '0.6',
    cache_read: null,
    cache_write_5m: null,
    cache_write_1h: null,
    long_context: null,
  },
}

const CREDITS = {
  data: {
    balance_cents: 1250,
    auto_top_up: null,
    minimum_top_up_cents: 1000,
    minimum_threshold_cents: 1000,
  },
}

describe('model-gateway-key:list', () => {
  it('emits the contract shape, with the environments it asked for', async () => {
    const run = await runCloud(['model-gateway-key:list'], {
      ...ORGANIZATION,
      'GET /model-gateway/keys': many([KEY], [environment()]),
    })

    succeeded(run)
    expect(run.to('GET /model-gateway/keys')[0]?.query.get('include')).toBe('environments')
    expect(run.payload).toEqual([
      expect.objectContaining({
        id: 'mgk-1',
        name: 'production',
        key: null,
        prefix: 'lcai_',
        lastFour: 'a1b2',
        accessLevel: 'external',
        budgetCents: null,
        budgetExhaustedAt: null,
        spendCents: 420,
        budgetRemainingCents: null,
        budgetResetsAt: null,
        lastAccessedAt: '2026-11-28T10:00:00.000000Z',
        revokedAt: null,
        createdAt: '2026-11-01T03:04:05.000000Z',
        environmentIds: ['env-1'],
        environments: [expect.objectContaining({ id: 'env-1', name: 'production' })],
      }),
    ])
  })

  it('passes the name filter and sort to the API', async () => {
    const run = await runCloud(['model-gateway-key:list', '--name=prod', '--sort=name'], {
      ...ORGANIZATION,
      'GET /model-gateway/keys': many([KEY]),
    })

    succeeded(run)

    const query = run.to('GET /model-gateway/keys')[0]?.query

    expect(query?.get('filter[name]')).toBe('prod')
    expect(query?.get('sort')).toBe('name')
  })
})

describe('model-gateway-key:get', () => {
  it('fetches a key by id', async () => {
    const run = await runCloud(['model-gateway-key:get', 'mgk-1'], {
      ...ORGANIZATION,
      'GET /model-gateway/keys/{modelGatewayKey}': one(KEY, [environment()]),
    })

    succeeded(run)
    expect(run.payload).toEqual(expect.objectContaining({ id: 'mgk-1', environmentIds: ['env-1'] }))
  })

  it('publishes what a budgeted key has spent, has left, and when it resets', async () => {
    const budgeted = res('model_gateway_keys', 'mgk-1', {
      ...KEY_ATTRIBUTES,
      budget_cents: 5000,
      spend_cents: 1234,
      budget_remaining_cents: 3766,
      budget_resets_at: '2026-12-01T00:00:00.000000Z',
    })
    const run = await runCloud(['model-gateway-key:get', 'mgk-1'], {
      ...ORGANIZATION,
      'GET /model-gateway/keys/{modelGatewayKey}': one(budgeted),
    })

    succeeded(run)
    expect(run.payload).toEqual(
      expect.objectContaining({
        budgetCents: 5000,
        spendCents: 1234,
        budgetRemainingCents: 3766,
        budgetResetsAt: '2026-12-01T00:00:00.000000Z',
      }),
    )
  })

  it('finds a key by name through the filter', async () => {
    const run = await runCloud(['model-gateway-key:get', 'production'], {
      ...ORGANIZATION,
      'GET /model-gateway/keys': many([KEY], [environment()]),
    })

    succeeded(run)
    expect(run.to('GET /model-gateway/keys')[0]?.query.get('filter[name]')).toBe('production')
    // The list carries everything the details show, environments included.
    expect(run.payload).toEqual(expect.objectContaining({ id: 'mgk-1', environmentIds: ['env-1'] }))
  })
})

describe('model-gateway-key:create', () => {
  const CREATED = one(res('model_gateway_keys', 'mgk-1', { ...KEY_ATTRIBUTES, key: 'lcai_secret' }))

  it('sends the name and defaults the access level to external', async () => {
    const run = await runCloud(['model-gateway-key:create', '--name=production'], {
      ...ORGANIZATION,
      'POST /model-gateway/keys': CREATED,
    })

    succeeded(run)
    expect(run.to('POST /model-gateway/keys')[0]?.body).toEqual({
      name: 'production',
      access_level: 'external',
    })
  })

  it('masks the key and warns unless --show-sensitive is passed', async () => {
    const masked = await runCloud(
      ['model-gateway-key:create', '--name=production', '--access-level=internal'],
      { ...ORGANIZATION, 'POST /model-gateway/keys': CREATED },
    )

    succeeded(masked)
    expect(masked.to('POST /model-gateway/keys')[0]?.body).toEqual({
      name: 'production',
      access_level: 'internal',
    })
    expect((masked.payload as { key: string }).key).not.toContain('secret')
    expect(masked.stderr).toContain('--show-sensitive')

    const shown = await runCloud(
      ['model-gateway-key:create', '--name=production', '--show-sensitive'],
      { ...ORGANIZATION, 'POST /model-gateway/keys': CREATED },
    )

    succeeded(shown)
    expect((shown.payload as { key: string }).key).toBe('lcai_secret')
  })

  it('saves the key to .env in place, keeping it out of the JSON', async () => {
    const run = await runCloud(
      ['model-gateway-key:create', '--name=production', '--save-env'],
      { ...ORGANIZATION, 'POST /model-gateway/keys': CREATED },
      {
        files: {
          '.env': 'APP_NAME=Local\nexport LARAVEL_CLOUD_MODEL_GATEWAY_API_KEY=lcai_old\nDEBUG=1',
        },
      },
    )

    succeeded(run)
    expect(run.text('.env')).toBe(
      'APP_NAME=Local\nexport LARAVEL_CLOUD_MODEL_GATEWAY_API_KEY=lcai_secret\nDEBUG=1',
    )
    expect((run.payload as { key: string }).key).not.toContain('secret')
    expect(run.stderr).not.toContain('cannot be fetched again')
  })

  it('appends to .env.local where the framework loads it over .env', async () => {
    const run = await runCloud(
      ['model-gateway-key:create', '--name=production', '--save-env'],
      { ...ORGANIZATION, 'POST /model-gateway/keys': CREATED },
      {
        files: {
          'package.json': JSON.stringify({ dependencies: { next: '15.0.0' } }),
          '.env': 'NEXT_PUBLIC_NAME=Local\n',
          '.env.local': 'SECRET=1',
        },
      },
    )

    succeeded(run)
    expect(run.text('.env')).toBe('NEXT_PUBLIC_NAME=Local\n')
    expect(run.text('.env.local')).toBe(
      'SECRET=1\nLARAVEL_CLOUD_MODEL_GATEWAY_API_KEY=lcai_secret\n',
    )
  })

  it('warns when the env file is not ignored by Git', async () => {
    const run = await runCloud(
      ['model-gateway-key:create', '--name=production', '--save-env'],
      { ...ORGANIZATION, 'POST /model-gateway/keys': CREATED },
      { git: true },
    )

    succeeded(run)
    expect(run.text('.env')).toBe('LARAVEL_CLOUD_MODEL_GATEWAY_API_KEY=lcai_secret\n')
    expect(run.stderr).toContain('not ignored by Git')

    const ignored = await runCloud(
      ['model-gateway-key:create', '--name=production', '--save-env'],
      { ...ORGANIZATION, 'POST /model-gateway/keys': CREATED },
      { git: true, files: { '.gitignore': '.env\n' } },
    )

    succeeded(ignored)
    expect(ignored.stderr).not.toContain('not ignored by Git')
  })

  it('warns that an internal key saved to the env file will not work locally', async () => {
    const run = await runCloud(
      ['model-gateway-key:create', '--name=production', '--access-level=internal', '--save-env'],
      { ...ORGANIZATION, 'POST /model-gateway/keys': CREATED },
    )

    succeeded(run)
    expect(run.to('POST /model-gateway/keys')[0]?.body).toMatchObject({ access_level: 'internal' })
    expect(run.text('.env')).toBe('LARAVEL_CLOUD_MODEL_GATEWAY_API_KEY=lcai_secret\n')
    expect(run.stderr).toContain('accepted only from attached environments on Laravel Cloud')

    const external = await runCloud(
      ['model-gateway-key:create', '--name=production', '--save-env'],
      { ...ORGANIZATION, 'POST /model-gateway/keys': CREATED },
    )

    succeeded(external)
    expect(external.stderr).not.toContain(
      'accepted only from attached environments on Laravel Cloud',
    )

    const unsaved = await runCloud(
      ['model-gateway-key:create', '--name=production', '--access-level=internal'],
      { ...ORGANIZATION, 'POST /model-gateway/keys': CREATED },
    )

    succeeded(unsaved)
    expect(unsaved.stderr).not.toContain(
      'accepted only from attached environments on Laravel Cloud',
    )
  })

  it('sends a budget given in dollars as cents', async () => {
    const run = await runCloud(['model-gateway-key:create', '--name=staging', '--budget=25.50'], {
      ...ORGANIZATION,
      'POST /model-gateway/keys': one(
        res('model_gateway_keys', 'mgk-1', {
          ...KEY_ATTRIBUTES,
          key: 'lcai_secret',
          budget_cents: 2550,
        }),
      ),
    })

    succeeded(run)
    expect(run.to('POST /model-gateway/keys')[0]?.body).toEqual({
      name: 'staging',
      access_level: 'external',
      budget_cents: 2550,
    })
    expect(run.payload).toEqual(expect.objectContaining({ budgetCents: 2550 }))
  })

  it('refuses a budget that is not an amount before sending anything', async () => {
    const run = await runCloud(['model-gateway-key:create', '--name=staging', '--budget=ten'], {
      ...ORGANIZATION,
      'POST /model-gateway/keys': CREATED,
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('amount in dollars')
    expect(run.to('POST /model-gateway/keys')).toHaveLength(0)
  })

  it('refuses an unknown access level before sending anything', async () => {
    const run = await runCloud(
      ['model-gateway-key:create', '--name=production', '--access-level=public'],
      { ...ORGANIZATION, 'POST /model-gateway/keys': CREATED },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /model-gateway/keys')).toHaveLength(0)
  })
})

describe('model-gateway-key:update', () => {
  it('sends only what the flags named', async () => {
    const run = await runCloud(
      ['model-gateway-key:update', 'mgk-1', '--access-level=internal', '--force'],
      {
        ...ORGANIZATION,
        'GET /model-gateway/keys/{modelGatewayKey}': one(KEY),
        'PATCH /model-gateway/keys/{modelGatewayKey}': one(
          res('model_gateway_keys', 'mgk-1', { ...KEY_ATTRIBUTES, access_level: 'internal' }),
        ),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /model-gateway/keys/{modelGatewayKey}')[0]?.body).toEqual({
      access_level: 'internal',
    })
    expect(run.payload).toEqual(expect.objectContaining({ accessLevel: 'internal' }))
  })

  it('sets a budget in cents and removes one with null', async () => {
    const routes = {
      ...ORGANIZATION,
      'GET /model-gateway/keys/{modelGatewayKey}': one(
        res('model_gateway_keys', 'mgk-1', { ...KEY_ATTRIBUTES, budget_cents: 10000 }),
      ),
      'PATCH /model-gateway/keys/{modelGatewayKey}': one(KEY),
    }

    const set = await runCloud(
      ['model-gateway-key:update', 'mgk-1', '--budget=$12.34', '--force'],
      routes,
    )

    succeeded(set)
    expect(set.to('PATCH /model-gateway/keys/{modelGatewayKey}')[0]?.body).toEqual({
      budget_cents: 1234,
    })

    const removed = await runCloud(
      ['model-gateway-key:update', 'mgk-1', '--no-budget', '--force'],
      routes,
    )

    succeeded(removed)
    expect(removed.to('PATCH /model-gateway/keys/{modelGatewayKey}')[0]?.body).toEqual({
      budget_cents: null,
    })
  })

  it('refuses --budget beside --no-budget', async () => {
    const run = await runCloud(
      ['model-gateway-key:update', 'mgk-1', '--budget=5', '--no-budget', '--force'],
      { ...ORGANIZATION, 'GET /model-gateway/keys/{modelGatewayKey}': one(KEY) },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('PATCH /model-gateway/keys/{modelGatewayKey}')).toHaveLength(0)
  })

  it('refuses a revoked key', async () => {
    const run = await runCloud(['model-gateway-key:update', 'mgk-2', '--name=new', '--force'], {
      ...ORGANIZATION,
      'GET /model-gateway/keys/{modelGatewayKey}': one(REVOKED),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.to('PATCH /model-gateway/keys/{modelGatewayKey}')).toHaveLength(0)
  })
})

describe('model-gateway-key:revoke', () => {
  const ROUTES = {
    ...ORGANIZATION,
    'GET /model-gateway/keys/{modelGatewayKey}': one(KEY),
    'DELETE /model-gateway/keys/{modelGatewayKey}': { status: 204 },
  }

  it('revokes once --force is given', async () => {
    const run = await runCloud(['model-gateway-key:revoke', 'mgk-1', '--force'], ROUTES)

    succeeded(run)
    expect(run.to('DELETE /model-gateway/keys/{modelGatewayKey}')).toHaveLength(1)
  })

  it('will not revoke headlessly without --force', async () => {
    const run = await runCloud(['model-gateway-key:revoke', 'mgk-1'], ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.to('DELETE /model-gateway/keys/{modelGatewayKey}')).toHaveLength(0)
  })
})

describe('model-gateway-model:list', () => {
  it('emits the contract shape and passes the filters', async () => {
    const run = await runCloud(
      ['model-gateway-model:list', '--provider=openai,anthropic', '--format=openai'],
      { ...ORGANIZATION, 'GET /model-gateway/models': paginated([MODEL]) },
    )

    succeeded(run)

    const query = run.to('GET /model-gateway/models')[0]?.query

    expect(query?.get('filter[provider]')).toBe('openai,anthropic')
    expect(query?.get('filter[format]')).toBe('openai')
    expect(run.payload).toEqual([
      {
        id: 'openai/gpt-oss-120b',
        name: 'GPT OSS 120B',
        provider: 'openai',
        providerLabel: 'OpenAI',
        type: 'chat',
        format: 'openai',
        endpoint: 'https://gateway.laravel.cloud/v1/chat/completions',
        aliases: ['gpt-oss-120b'],
        contextWindow: 131072,
        maxOutputTokens: 32768,
        description: null,
        infoUrl: null,
        termsUrl: null,
        retentionDays: 0,
        retentionLabel: 'Prompts and responses are not retained',
        pricing: {
          input: '0.15',
          output: '0.6',
          cacheRead: null,
          cacheWrite5m: null,
          cacheWrite1h: null,
          longContext: null,
        },
      },
    ])
  })

  it('refuses an unknown provider before asking', async () => {
    const run = await runCloud(['model-gateway-model:list', '--provider=openai,skynet'], {
      ...ORGANIZATION,
      'GET /model-gateway/models': paginated([MODEL]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.to('GET /model-gateway/models')).toHaveLength(0)
  })
})

describe('model-gateway-model:get', () => {
  it('fetches a model by an id with a slash in it', async () => {
    const run = await runCloud(['model-gateway-model:get', 'openai/gpt-oss-120b'], {
      ...ORGANIZATION,
      'GET /model-gateway/models/{model}': { data: MODEL },
    })

    succeeded(run)
    expect(run.payload).toEqual(expect.objectContaining({ id: 'openai/gpt-oss-120b' }))
  })

  it('emits what the model does, so an embedding model can be told from a chat one', async () => {
    const run = await runCloud(['model-gateway-model:get', 'openai/text-embedding-3-small'], {
      ...ORGANIZATION,
      'GET /model-gateway/models/{model}': {
        data: {
          ...MODEL,
          id: 'openai/text-embedding-3-small',
          type: 'embedding',
          endpoint: 'https://gateway.laravel.cloud/v1/embeddings',
        },
      },
    })

    succeeded(run)
    expect(run.payload).toEqual(expect.objectContaining({ type: 'embedding', format: 'openai' }))
  })

  it('emits every rate, long context included, as the decimal strings the API sent', async () => {
    const run = await runCloud(['model-gateway-model:get', 'anthropic/claude-sonnet'], {
      ...ORGANIZATION,
      'GET /model-gateway/models/{model}': {
        data: {
          ...MODEL,
          id: 'anthropic/claude-sonnet',
          pricing: {
            input: '3',
            output: '15',
            cache_read: '0.3',
            cache_write_5m: '3.75',
            cache_write_1h: '6',
            long_context: {
              above: 200000,
              input: '6',
              output: '22.5',
              cache_read: '0.6',
              cache_write_5m: '7.5',
              cache_write_1h: '12',
            },
          },
        },
      },
    })

    succeeded(run)
    expect(run.payload).toEqual(
      expect.objectContaining({
        pricing: {
          input: '3',
          output: '15',
          cacheRead: '0.3',
          cacheWrite5m: '3.75',
          cacheWrite1h: '6',
          longContext: {
            above: 200000,
            input: '6',
            output: '22.5',
            cacheRead: '0.6',
            cacheWrite5m: '7.5',
            cacheWrite1h: '12',
          },
        },
      }),
    )
  })

  it('emits null pricing when the gateway publishes no price', async () => {
    const run = await runCloud(['model-gateway-model:get', 'openai/gpt-oss-120b'], {
      ...ORGANIZATION,
      'GET /model-gateway/models/{model}': { data: { ...MODEL, pricing: null } },
    })

    succeeded(run)
    expect(run.payload).toEqual(expect.objectContaining({ pricing: null }))
  })

  it('finds a model by name through the filter', async () => {
    const run = await runCloud(['model-gateway-model:get', 'GPT OSS 120B'], {
      ...ORGANIZATION,
      'GET /model-gateway/models': paginated([MODEL]),
    })

    succeeded(run)
    expect(run.to('GET /model-gateway/models')[0]?.query.get('filter[name]')).toBe('GPT OSS 120B')
  })
})

describe('model-gateway:credits', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['model-gateway:credits'], {
      ...ORGANIZATION,
      'GET /model-gateway/credits': {
        data: { ...CREDITS.data, auto_top_up: { threshold_cents: 1000, amount_cents: 2500 } },
      },
    })

    succeeded(run)
    expect(run.payload).toEqual({
      balanceCents: 1250,
      autoTopUp: { thresholdCents: 1000, amountCents: 2500 },
      minimumTopUpCents: 1000,
      minimumThresholdCents: 1000,
    })
  })
})

describe('model-gateway:top-up', () => {
  const ROUTES = {
    ...ORGANIZATION,
    'GET /model-gateway/credits': CREDITS,
    'POST /model-gateway/credits/top-ups': { status: 202, body: CREDITS },
  }

  it('sends dollars as cents and leaves automatic top-up off when it was off', async () => {
    const run = await runCloud(['model-gateway:top-up', '--amount=25.50', '--force'], ROUTES)

    succeeded(run)
    expect(run.to('POST /model-gateway/credits/top-ups')[0]?.body).toEqual({
      amount_cents: 2550,
      auto_top_up: false,
    })
  })

  it('turns automatic top-up on at the threshold given', async () => {
    const run = await runCloud(
      ['model-gateway:top-up', '--amount=50', '--auto-top-up=true', '--threshold=$10', '--force'],
      ROUTES,
    )

    succeeded(run)
    expect(run.to('POST /model-gateway/credits/top-ups')[0]?.body).toEqual({
      amount_cents: 5000,
      auto_top_up: true,
      threshold_cents: 1000,
    })
  })

  it('reads a threshold alone as turning automatic top-up on', async () => {
    const run = await runCloud(
      ['model-gateway:top-up', '--amount=25', '--threshold=10', '--force'],
      ROUTES,
    )

    succeeded(run)
    expect(run.to('POST /model-gateway/credits/top-ups')[0]?.body).toEqual({
      amount_cents: 2500,
      auto_top_up: true,
      threshold_cents: 1000,
    })
  })

  it('keeps automatic top-up on at its threshold when no flag says otherwise', async () => {
    const run = await runCloud(['model-gateway:top-up', '--amount=25', '--force'], {
      ...ROUTES,
      'GET /model-gateway/credits': {
        data: { ...CREDITS.data, auto_top_up: { threshold_cents: 1500, amount_cents: 2500 } },
      },
    })

    succeeded(run)
    expect(run.to('POST /model-gateway/credits/top-ups')[0]?.body).toEqual({
      amount_cents: 2500,
      auto_top_up: true,
      threshold_cents: 1500,
    })
  })

  it('asks for a threshold rather than charging, when turning automatic top-up on with none stored', async () => {
    // The API requires one with `auto_top_up`, and with none stored there is nothing to keep.
    const run = await runCloud(
      ['model-gateway:top-up', '--amount=25', '--auto-top-up=true', '--force'],
      ROUTES,
    )

    expect(run.exitCode).toBe(5)
    expect(run.error).toMatchObject({
      code: 'validation_failed',
      message: expect.stringContaining('Provide --threshold'),
    })
    expect(run.to('POST /model-gateway/credits/top-ups')).toEqual([])
  })

  it('will not charge the card headlessly without --force', async () => {
    const run = await runCloud(['model-gateway:top-up', '--amount=25'], ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /model-gateway/credits/top-ups')).toHaveLength(0)
  })

  it('refuses an amount that is not money', async () => {
    const run = await runCloud(['model-gateway:top-up', '--amount=lots', '--force'], ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /model-gateway/credits/top-ups')).toHaveLength(0)
  })
})

describe('model-gateway:logs', () => {
  const LOG = {
    id: '0193a1b2-0000-7000-8000-000000000001',
    created_at: '2026-11-28T10:00:00.000000Z',
    model: 'openai/gpt-oss-120b',
    model_name: 'gpt-oss-120b',
    model_provider: 'openai',
    key_id: 'mgk-1',
    path: '/v1/chat/completions',
    status_code: 200,
    error: null,
    success: true,
    client_cancelled: false,
    duration_ms: 812,
    input_tokens: 120,
    output_tokens: 48,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    cost: 0.000214,
  }

  it('emits the contract shape and passes the period', async () => {
    const run = await runCloud(['model-gateway:logs', '--period=7d'], {
      ...ORGANIZATION,
      'GET /model-gateway/logs': paginated([LOG], { period: '7d' }),
    })

    succeeded(run)
    expect(run.to('GET /model-gateway/logs')[0]?.query.get('period')).toBe('7d')
    expect(run.payload).toEqual([
      {
        id: LOG.id,
        createdAt: '2026-11-28T10:00:00.000000Z',
        model: 'openai/gpt-oss-120b',
        modelName: 'gpt-oss-120b',
        modelProvider: 'openai',
        keyId: 'mgk-1',
        path: '/v1/chat/completions',
        statusCode: 200,
        error: null,
        success: true,
        clientCancelled: false,
        durationMs: 812,
        inputTokens: 120,
        outputTokens: 48,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        cost: 0.000214,
      },
    ])
  })

  it('passes the sort, and leaves it to the API when none is given', async () => {
    const routes = { ...ORGANIZATION, 'GET /model-gateway/logs': paginated([LOG]) }

    const sorted = await runCloud(['model-gateway:logs', '--sort=-model'], routes)
    const plain = await runCloud(['model-gateway:logs'], routes)

    succeeded(sorted)
    succeeded(plain)
    expect(sorted.to('GET /model-gateway/logs')[0]?.query.get('sort')).toBe('-model')
    expect(plain.to('GET /model-gateway/logs')[0]?.query.has('sort')).toBe(false)
  })

  it('refuses a period the gateway does not offer', async () => {
    // `6h` is a resource-metrics period, not one of the gateway's.
    const run = await runCloud(['model-gateway:logs', '--period=6h'], {
      ...ORGANIZATION,
      'GET /model-gateway/logs': paginated([LOG]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.to('GET /model-gateway/logs')).toHaveLength(0)
  })
})

describe('model-gateway:metrics', () => {
  it('reads each one-element point into a line', async () => {
    const run = await runCloud(['model-gateway:metrics', '--period=24h'], {
      ...ORGANIZATION,
      'GET /model-gateway/metrics': {
        data: {
          requests: { total: 3, data: [{ x: '2026-11-28T10:00:00+00:00', y: [3] }] },
          tokens: { total: 504, data: [{ x: '2026-11-28T10:00:00+00:00', y: [504] }] },
          cost: { total: 0.0006, data: [{ x: '2026-11-28T10:00:00+00:00', y: [0.0006] }] },
        },
        meta: { period: '24h', available_periods: ['1h', '24h', '7d', '30d'] },
      },
    })

    succeeded(run)
    expect(run.to('GET /model-gateway/metrics')[0]?.query.get('period')).toBe('24h')
    expect(run.payload).toEqual({
      period: '24h',
      availablePeriods: ['1h', '24h', '7d', '30d'],
      requests: {
        labels: ['All keys'],
        average: [3],
        data: [{ x: '2026-11-28T10:00:00+00:00', y: [3] }],
      },
      tokens: {
        labels: ['All keys'],
        average: [504],
        data: [{ x: '2026-11-28T10:00:00+00:00', y: [504] }],
      },
      cost: {
        labels: ['All keys'],
        average: [0.0006],
        data: [{ x: '2026-11-28T10:00:00+00:00', y: [0.0006] }],
      },
    })
  })

  it('reads an empty period as empty lines, not missing ones', async () => {
    // Recorded from production: an organization with no requests in the period.
    const run = await runCloud(['model-gateway:metrics'], {
      ...ORGANIZATION,
      'GET /model-gateway/metrics': {
        data: {
          requests: { total: 0, data: [] },
          tokens: { total: 0, data: [] },
          cost: { total: 0, data: [] },
        },
        meta: { period: '7d', available_periods: ['1h', '24h', '7d', '30d'] },
      },
    })

    succeeded(run)
    expect(run.payload).toEqual(
      expect.objectContaining({
        requests: { labels: ['All keys'], average: [0], data: [] },
      }),
    )
  })
})

describe('environment:update --model-gateway-key-id', () => {
  it('sends the key id', async () => {
    const run = await runCloud(
      ['environment:update', 'env-1', '--model-gateway-key-id=mgk-1', '--force'],
      {
        ...ORGANIZATION,
        'GET /environments/{environment}': one(environment()),
        'PATCH /environments/{environment}': one(environment()),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}')[0]?.body).toEqual({
      model_gateway_key_id: 'mgk-1',
    })
  })
})
