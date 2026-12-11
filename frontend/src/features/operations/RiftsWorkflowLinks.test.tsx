import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import RiftsWorkflowLinks from './RiftsWorkflowLinks'

describe('ZRP Rifts workflow links', () => {
  it('links to the supported asset and inventory workflows in a separate tab', () => {
    const markup = renderToStaticMarkup(<RiftsWorkflowLinks />)
    const links = Array.from(markup.matchAll(/<a\b([^>]*)>(.*?)<\/a>/g))
    const paths = links.map(([, attributes]) => new URL(attributes.match(/href="([^"]+)"/)?.[1] ?? '').pathname)

    expect(paths).toEqual([
      '/assets/',
      '/assets/goods-received/',
      '/assets/issues-register/',
      '/assets/form27/',
      '/assets/form216/',
      '/assets/board-of-survey/',
    ])
    expect(links).toHaveLength(6)
    expect(links.every(([, attributes]) => attributes.includes('target="_blank"') && attributes.includes('rel="noopener noreferrer"'))).toBe(true)
    expect(markup).toContain('no data is synchronized')
  })
})
