import React from 'react'
import { render, screen as testingScreen, within } from '@testing-library/react'
import { BrowserRouter, MemoryRouter } from 'react-router-dom'
import { describe, it, expect } from 'vitest'
import Navigation from '../Navigation'

const renderWithRouter = (component: React.ReactElement) => {
  return render(
    <BrowserRouter>
      {component}
    </BrowserRouter>
  )
}

describe('Navigation', () => {
  it('renders navigation logo', () => {
    renderWithRouter(<Navigation />)
    expect(testingScreen.getByText('MuchQ')).toBeDefined()
  })

  it('renders navigation links', () => {
    renderWithRouter(<Navigation />)
    expect(testingScreen.getByText('Yep')).toBeDefined()
    expect(testingScreen.getByText('Ohh')).toBeDefined()
    expect(testingScreen.getByText('Wee')).toBeDefined()
    expect(testingScreen.getByText('Hmm')).toBeDefined()
    expect(testingScreen.queryByText('Code')).toBeNull()
    expect(testingScreen.queryByText('Projects')).toBeNull()
    expect(testingScreen.queryByText('Data')).toBeNull()
    expect(testingScreen.queryByText('Games')).toBeNull()
    expect(testingScreen.queryByText('Elsewhere')).toBeNull()
    expect(testingScreen.getByText('Metrics')).toBeDefined()
  })

  // The accessible-name regexes are anchored and include "(external site)" on
  // purpose: they pin that the srOnly text is part of the name AND that the
  // aria-hidden ↗ is excluded from it (its presence would break the anchor).
  it('links each Hmm app to its URL, with its description inside the link', () => {
    renderWithRouter(<Navigation />)
    const groupEl = testingScreen.getByText('Hmm').closest('li')
    if (!groupEl) throw new Error('Hmm nav group not found')
    const group = within(groupEl)
    const expected: Array<[RegExp, string, string]> = [
      [/^Snowbonk\s?\(external site\)/, 'https://snowbonk.com', 'N-body simulation viewer'],
      [/^1d4\s?\(external site\)/, 'https://1d4.net', 'Chess game indexer'],
      [/^HoverCrap\s?\(external site\)/, 'https://hovercrap.com', 'ASCII hovercraft'],
      [/^3xe\s?\(external site\)/, 'https://3xe.org', 'Madrid-style cheesecake'],
      [/^BitFear\s?\(external site\)/, 'https://bitfear.net', 'Text-to-binary converter'],
      [/^2n-1\s?\(external site\)/, 'https://2n-1.org', 'Odd-number mathematics'],
      [/^tty1\s?\(external site\)/, 'https://tty1.uk', 'Web terminal'],
      [/^里に春が来ました\s?\(external site\)/, 'https://sato-ni-haru-ga-kimashita.uk', 'Japanese sentence breakdown'],
      [/^p2bx\s?\(external site\)/, 'https://p2bx.uk', 'Čech-Stone compactification'],
      [/^iili\.uk\s?\(external site\)/, 'https://iili.uk', 'The shortener on its own domain'],
      [/^ast\.lol\s?\(external site\)/, 'https://ast.lol', 'Abstract syntax trees'],
    ]
    for (const [name, href, description] of expected) {
      const link = group.getByRole('link', { name })
      expect(link.getAttribute('href')).toBe(href)
      expect(within(link).getByText(description)).toBeDefined()
    }
  })

  it('opens every Hmm link in a new tab without leaking the opener', () => {
    renderWithRouter(<Navigation />)
    const groupEl = testingScreen.getByText('Hmm').closest('li')
    if (!groupEl) throw new Error('Hmm nav group not found')
    const dropdown = groupEl.querySelector('div')
    if (!dropdown) throw new Error('Hmm dropdown not found')
    const links = within(dropdown).getAllByRole('link')
    expect(links).toHaveLength(11)
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank')
      const rel = (link.getAttribute('rel') ?? '').split(/\s+/)
      expect(rel).toContain('noopener')
      expect(rel).toContain('noreferrer')
    }
  })

  it('keeps internal links in the same tab', () => {
    renderWithRouter(<Navigation />)
    for (const name of ['Lobby', 'Tracy', 'Stats']) {
      const link = testingScreen.getByRole('link', { name })
      expect(link.getAttribute('target')).toBeNull()
      expect(link.getAttribute('rel')).toBeNull()
    }
  })

  it('lists the Yep apps in their order, as plain internal links without subtitles', () => {
    renderWithRouter(<Navigation />)
    const groupEl = testingScreen.getByText('Yep').closest('li')
    if (!groupEl) throw new Error('Yep nav group not found')
    // The dropdown, not the group's own header anchor.
    const dropdown = groupEl.querySelector('div')
    if (!dropdown) throw new Error('Yep dropdown not found')
    const links = within(dropdown).getAllByRole('link')
    expect(links.map(link => link.textContent)).toEqual([
      'Beeps',
      'Tracy',
      'Posterize',
      'Wordchains',
      'iili',
    ])
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '/audio',
      '/tracy',
      '/posterize',
      '/wordchains',
      '/iili',
    ])
    for (const link of links) {
      expect(link.textContent).not.toContain('(external site)')
      expect(link.querySelector('span')).toBeNull()
    }
  })

  it('lists Stats, Deja, Metrics, and Topology under Ohh', () => {
    renderWithRouter(<Navigation />)
    const groupEl = testingScreen.getByText('Ohh').closest('li')
    if (!groupEl) throw new Error('Ohh nav group not found')
    const dropdown = groupEl.querySelector('div')
    if (!dropdown) throw new Error('Ohh dropdown not found')
    const links = within(dropdown).getAllByRole('link')
    expect(links.map(link => link.textContent)).toEqual(['Stats', 'Deja', 'Metrics', 'Topology'])
    expect(links.map(link => link.getAttribute('href'))).toEqual(['/stats', '/deja', '/metrics', '/topology'])
    for (const link of links) {
      expect(link.textContent).not.toContain('(external site)')
      expect(link.querySelector('span')).toBeNull()
    }
  })

  it('lists the Wee apps in their order', () => {
    renderWithRouter(<Navigation />)
    const groupEl = testingScreen.getByText('Wee').closest('li')
    if (!groupEl) throw new Error('Wee nav group not found')
    const dropdown = groupEl.querySelector('div')
    if (!dropdown) throw new Error('Wee dropdown not found')
    const links = within(dropdown).getAllByRole('link')
    expect(links.map(link => link.textContent)).toEqual(['Lobby', 'Party', 'Resilience', 'Smallcat'])
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '/games',
      '/party',
      '/resilience',
      '/smallcat',
    ])
  })

  it('marks external links with a visible ↗ kept out of the accessible name', () => {
    renderWithRouter(<Navigation />)
    const external = testingScreen.getByRole('link', {
      name: /^Snowbonk\s?\(external site\)/,
    })
    expect(external.textContent).toContain('↗')
  })

  it('visually hides the screen-reader-only external marker text', () => {
    renderWithRouter(<Navigation />)
    const external = testingScreen.getByRole('link', {
      name: /^Snowbonk\s?\(external site\)/,
    })
    const srSpan = Array.from(external.querySelectorAll('span')).find(s =>
      s.textContent?.includes('(external site)')
    )
    expect(srSpan?.className).toContain('srOnly')
  })

  it('leaves internal links unmarked', () => {
    renderWithRouter(<Navigation />)
    const internal = testingScreen.getByRole('link', { name: 'Lobby' })
    expect(internal.getAttribute('href')).toBe('/games')
    expect(internal.textContent).not.toContain('↗')
    expect(internal.textContent).not.toContain('(external site)')
  })

  it('renders the app name in the brand link', () => {
    renderWithRouter(<Navigation appName="Golf" />)
    expect(testingScreen.getByText('MuchQ : Golf')).toBeDefined()
  })

  it('renders site menu links on app pages too', () => {
    renderWithRouter(<Navigation appName="Golf" />)
    expect(testingScreen.getByText('Party')).toBeDefined()
    expect(testingScreen.getByText('Tracy')).toBeDefined()
  })

  it('renders per-page context content', () => {
    renderWithRouter(<Navigation appName="Golf" context={<span>Room: abc123</span>} />)
    expect(testingScreen.getByText('Room: abc123')).toBeDefined()
  })

  it('applies the floating class only when requested', () => {
    const { container, unmount } = renderWithRouter(<Navigation floating />)
    expect(container.querySelector('nav')?.className).toContain('homepage-nav')
    unmount()

    const { container: staticContainer } = renderWithRouter(<Navigation appName="Golf" />)
    expect(staticContainer.querySelector('nav')?.className).not.toContain('homepage-nav')
  })

  it('highlights the current route in the menu', () => {
    render(
      <MemoryRouter initialEntries={['/games/room/xyz']}>
        <Navigation appName="Lobby" />
      </MemoryRouter>
    )
    const lobbyLink = testingScreen.getByText('Lobby', { selector: 'a' })
    expect(lobbyLink.className).toContain('currentItem')
    const partyLink = testingScreen.getByText('Party')
    expect(partyLink.className).not.toContain('currentItem')
  })
})
