import { describe, expect, it } from 'vite-plus/test'
import { tokenize, wrapProse } from '../../src/ui/wrap.js'

/**
 * The half of a note that can be wrong. The component only paints the lines this produces.
 */

describe('prose wrapping', () => {
  it('breaks on words, to a measure rather than the terminal', () => {
    expect(wrapProse('the quick brown fox jumps over the lazy dog', 20)).toEqual([
      'the quick brown fox',
      'jumps over the lazy',
      'dog',
    ])
  })

  it('keeps a backticked span whole', () => {
    // Ink would cut this mid-command at `hard: true`, and a command you cannot copy is no help.
    expect(wrapProse('run `php artisan queue:work --tries=3` to start it', 24)).toEqual([
      'run',
      '`php artisan queue:work --tries=3`',
      'to start it',
    ])
  })

  it('keeps a bare URL whole', () => {
    expect(
      wrapProse('open https://cloud.laravel.com/laravel/store/production to see it', 30),
    ).toEqual(['open', 'https://cloud.laravel.com/laravel/store/production', 'to see it'])
  })

  it('puts an atomic span on a line of its own only when it has to', () => {
    // It still packs with its neighbours when there is room; atomic is about breaking, not layout.
    expect(wrapProse('see `cloud auth` first', 30)).toEqual(['see `cloud auth` first'])
  })

  it('honours a newline someone put there', () => {
    expect(wrapProse('first\n\nsecond', 40)).toEqual(['first', '', 'second'])
  })

  it('measures what a character draws, not how many there are', () => {
    // Two columns each, so five of them fill a measure of ten.
    expect(wrapProse('日本語日本語 abc', 10)).toEqual(['日本語日本語', 'abc'])
  })

  it('tokenizes an unterminated backtick as ordinary words', () => {
    expect(tokenize('a `stray tick')).toEqual(['a', '`stray', 'tick'])
  })

  it('keeps punctuation attached to the span it follows', () => {
    // Splitting on the atomic pattern cuts either side of a match, so the comma started a token of
    // its own and rejoining put a space in front of it.
    expect(tokenize('run `cloud deploy`, then watch')).toEqual([
      'run',
      '`cloud deploy`,',
      'then',
      'watch',
    ])
    expect(wrapProse('run `cloud deploy`, then watch', 40)).toEqual([
      'run `cloud deploy`, then watch',
    ])
  })

  it('keeps a word attached in front of a span too', () => {
    expect(tokenize('see cloud`deploy` now')).toEqual(['see', 'cloud`deploy`', 'now'])
  })

  it('keeps a trailing full stop with the URL it follows', () => {
    expect(tokenize('watch it at https://example.com/a/b.')).toEqual([
      'watch',
      'it',
      'at',
      'https://example.com/a/b.',
    ])
  })
})
