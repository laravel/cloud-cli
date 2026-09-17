import { describe, expect, it } from 'vite-plus/test'
import { artisanSuggestions } from '../../src/core/artisan.js'

const COMMANDS = {
  migrate: ['--force', '--path=', '--pretend'],
  'migrate:fresh': ['--seed'],
  'queue:work': ['--queue=', '--tries='],
}

describe('artisanSuggestions', () => {
  it('offers nothing until the prefix is there', () => {
    expect(artisanSuggestions('', COMMANDS)).toEqual([])
    expect(artisanSuggestions('php art', COMMANDS)).toEqual([])
    expect(artisanSuggestions('npm run build', COMMANDS)).toEqual([])
  })

  it('completes command names, whole list included', () => {
    expect(artisanSuggestions('php artisan ', COMMANDS)).toEqual([
      'php artisan migrate',
      'php artisan migrate:fresh',
      'php artisan queue:work',
    ])

    expect(artisanSuggestions('php artisan migrate', COMMANDS)).toEqual([
      'php artisan migrate',
      'php artisan migrate:fresh',
    ])
  })

  it('switches to that command’s own options once the name is settled', () => {
    expect(artisanSuggestions('php artisan migrate ', COMMANDS)).toEqual([
      'php artisan migrate --force',
      'php artisan migrate --path=',
      'php artisan migrate --pretend',
    ])

    expect(artisanSuggestions('php artisan migrate --p', COMMANDS)).toEqual([
      'php artisan migrate --path=',
      'php artisan migrate --pretend',
    ])
  })

  it('keeps the options already typed in front of the one being completed', () => {
    expect(artisanSuggestions('php artisan queue:work --tries=3 --q', COMMANDS)).toEqual([
      'php artisan queue:work --tries=3 --queue=',
    ])
  })

  it('offers nothing for a command the local project does not have', () => {
    expect(artisanSuggestions('php artisan nope --f', COMMANDS)).toEqual([])
  })
})
