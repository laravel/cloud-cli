import { describe, expect, it } from 'vite-plus/test'
import { orList } from '../../src/core/format.js'

describe('orList', () => {
  it('takes the Oxford comma from three on', () => {
    expect(orList(['laravel_valkey', 'aws_elasticache_redis', 'aws_elasticache_valkey'])).toBe(
      'laravel_valkey, aws_elasticache_redis, or aws_elasticache_valkey',
    )
  })

  it('has nothing to separate below that', () => {
    expect(orList(['laravel_valkey'])).toBe('laravel_valkey')
    expect(orList(['laravel_valkey', 'aws_elasticache_redis'])).toBe(
      'laravel_valkey or aws_elasticache_redis',
    )
  })

  it('is empty when there is nothing to name', () => {
    expect(orList([])).toBe('')
  })
})
