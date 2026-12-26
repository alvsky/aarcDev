import { describe, expect, it } from 'vitest'
import { continuesAlbum } from '../../src/utils/albums'

const head = {
  author_id: 'a',
  attachment_url: 'p/1.jpg',
  body: 'tri slike',
  created_at: '2026-12-26T12:00:00Z',
}
const next = {
  author_id: 'a',
  attachment_url: 'p/2.jpg',
  body: '',
  album_continuation: true,
  created_at: '2026-12-26T12:00:05Z',
}

describe('continuesAlbum', () => {
  it('spaja sljedeću sliku iz istog slanja', () => {
    expect(continuesAlbum(head, next)).toBe(true)
  })

  it.each([
    ['bez oznake', { album_continuation: false }],
    ['drugi autor', { author_id: 'b' }],
    ['uređena pa ima tekst', { body: 'opis' }],
    ['nestajuća', { destroy_after_read: true }],
    ['prestara prethodna', { created_at: '2026-12-26T12:05:00Z' }],
  ])('ne spaja: %s', (_, change) => {
    expect(continuesAlbum(head, { ...next, ...change })).toBe(false)
  })

  it('ne spaja na poruku bez slike', () => {
    expect(continuesAlbum({ ...head, attachment_url: null }, next)).toBe(false)
  })
})
