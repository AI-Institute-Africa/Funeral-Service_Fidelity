import { describe, expect, it } from 'vitest'
import { cemeteries, googleMapsSearchUrl, searchCemeteries, searchGraves } from './data'

describe('cemetery search', () => {
  it('returns everything for an empty query', () => {
    expect(searchCemeteries('', false)).toHaveLength(cemeteries.length)
  })
  it('matches by town, ignoring case and spacing', () => {
    expect(searchCemeteries('  BULAWAYO ', false).map((c) => c.town)).toEqual(['Bulawayo'])
  })
  it('can hide cemeteries with no published plots', () => {
    expect(searchCemeteries('mutare', true)).toHaveLength(0)
  })
})

describe('grave search', () => {
  it('needs a name', () => {
    expect(searchGraves('  ')).toEqual([])
  })
  it('narrows by year of death', () => {
    expect(searchGraves('tendai moyo')).toHaveLength(1)
    expect(searchGraves('tendai moyo', 2021).map((g) => g.plot)).toEqual(['B-114'])
    expect(searchGraves('tendai moyo', 2020)).toEqual([])
  })
  it('preserves verification status for a matching record', () => {
    expect(searchGraves('tendai moyo', 2021)[0].verified).toBe(true)
  })
})

describe('Google Maps links', () => {
  it('encodes the cemetery search without including deceased or plot details', () => {
    const url = new URL(googleMapsSearchUrl('Sample Cemetery, Harare'))
    expect(url.origin).toBe('https://www.google.com')
    expect(url.pathname).toBe('/maps/search/')
    expect(url.searchParams.get('query')).toBe('Sample Cemetery, Harare')
  })

  it('returns a valid empty search URL for an empty query', () => {
    expect(googleMapsSearchUrl('')).toBe('https://www.google.com/maps/search/?api=1&query=')
  })
})
