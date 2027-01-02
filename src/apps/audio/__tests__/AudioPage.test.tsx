import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Link, MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { JUNGLE, PLUGINS, clipUrl } from '../catalog'
import { installerRelease, offlineRelease, release, serveReleases, studioRelease, withApps, withLinux } from './fakeReleases'

const INSTRUMENTS = ['Moono', 'Polymoon', 'Billionaire', 'Moonquake', 'Trucks', 'Magpie']
const EFFECTS = ['Quokka', 'Squish', 'Panini', 'Toasty', 'Hopscotch', 'Belfry']
const MODULATORS = ['MultiEnvelope']
const NAMES = [...INSTRUMENTS, ...EFFECTS, ...MODULATORS]

const open = (path = '/audio') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  )
const entry = (name: string) => within(screen.getByRole('article', { name }))

const scrollIntoView = vi.fn()
beforeEach(() => {
  scrollIntoView.mockClear()
  Element.prototype.scrollIntoView = scrollIntoView
})
afterEach(() => vi.unstubAllGlobals())

const PACKAGE = (name: string, version = '1.0.0') =>
  `https://github.com/muchq/MoonBase/releases/download/${name.toLowerCase()}-v${version}/${name}-${version}.pkg`
const ON_GITHUB = (name: string) => `https://github.com/muchq/MoonBase/releases?q=%22${name}%22`
const LINUX = (name: string, version = '1.0.1') => PACKAGE(name, version).replace(/\.pkg$/, '-linux-x86_64.tar.gz')
const download = (name: string, system = 'Mac') =>
  entry(name).getByRole('link', { name: `Download ${name} for ${system}` })

const installer = () => within(screen.getByRole('region', { name: 'MuchQ Installer' }))
const installerDownload = () => installer().getByRole('link', { name: 'Download MuchQ Installer' })
const offline = (system: string) => installer().getByRole('link', { name: `Download the offline plug-ins for ${system}` })
const APP = 'https://github.com/muchq/MoonBase/releases/download/installer_mac-v1.0.0/MuchQ-Installer-1.0.0.zip'

describe('AudioPage', () => {
  it('offers the installer first, as a beta until it is promoted', async () => {
    serveReleases([[installerRelease('1.0.0', { prerelease: true }), release('moono-v1.0.0')]])
    open()
    expect(await installer().findByText(/1\.0\.0/)).toHaveTextContent(/^1\.0\.0 beta · .*2026.* · 2\.6 MB$/)
    expect(installerDownload()).toHaveAttribute('href', APP)
    expect(installer().getByRole('link', { name: 'MuchQ Installer checksum' })).toHaveAttribute('href', `${APP}.sha256`)
    expect(installer().getByRole('link', { name: 'MuchQ Installer release notes' })).toHaveAttribute(
      'href',
      'https://github.com/muchq/MoonBase/releases/tag/installer_mac-v1.0.0'
    )
    expect(installer().getByRole('link', { name: 'MuchQ Installer source' })).toHaveAttribute(
      'href',
      'https://github.com/muchq/MoonBase/tree/main/domains/media/apps/installer_mac'
    )
    expect(screen.getAllByRole('link', { name: /^Download/ })[0]).toBe(installerDownload())
    expect(screen.getAllByRole('article')).toHaveLength(NAMES.length + 1)
  })

  it('offers a stable installer over a newer beta', async () => {
    serveReleases([[installerRelease('1.1.0', { prerelease: true }), installerRelease()]])
    open()
    expect(await installer().findByText(/1\.0\.0/)).not.toHaveTextContent('beta')
    expect(installerDownload()).toHaveAttribute('href', APP)
  })

  it('sends the installer to GitHub when it has no release', async () => {
    serveReleases([[release('moono-v1.0.0')]])
    open()
    await waitFor(() => expect(download('Moono')).toHaveAttribute('href', PACKAGE('Moono')))
    expect(installerDownload()).toHaveAttribute('href', 'https://github.com/muchq/MoonBase/releases?q=%22MuchQ%20Installer%22')
  })

  it('offers the newest offline download for each system, with its sizes and what is in it', async () => {
    serveReleases([[offlineRelease('2026.12.31'), offlineRelease('2027.01.15'), offlineRelease('2027.01.02')]])
    open()
    const at = 'https://github.com/muchq/MoonBase/releases/download/offline-v2027.01.15/MuchQ-Plug-Ins-2027.01.15'
    await waitFor(() => expect(offline('Mac')).toHaveAttribute('href', `${at}.pkg`))
    expect(offline('Linux')).toHaveAttribute('href', `${at}-linux-x86_64.tar.gz`)
    for (const system of ['Mac', 'Linux']) expect(offline(system)).toHaveTextContent(system)
    const notes = installer().getByRole('link', { name: '2027.01.15 offline download release notes' })
    expect(notes).toHaveAttribute('href', 'https://github.com/muchq/MoonBase/releases/tag/offline-v2027.01.15')
    expect(notes.parentElement).toHaveTextContent(/^2027\.01\.15 · 68\.2 MB or 41\.9 MB$/)
  })

  it('leaves it to the offline download to say which plug-ins it has', () => {
    serveReleases([])
    open()
    expect(screen.getByRole('main')).not.toHaveTextContent(/(every|all the) plug-ins? in one download|download with every plug-in/)
  })

  it('sends the offline download to GitHub until its release is known', () => {
    serveReleases([])
    open()
    const found = 'https://github.com/muchq/MoonBase/releases?q=%22MuchQ%20plug-ins%2C%20offline%20installer%22'
    expect(offline('Mac')).toHaveAttribute('href', found)
    expect(offline('Linux')).toHaveAttribute('href', found)
  })

  it.each(['Installing on a Mac', 'Removing on a Mac'])('explains %s with the app and then without, each up to the restart', heading => {
    serveReleases([])
    open()
    const withApp = screen.getByRole('heading', { name: heading }).nextElementSibling!
    const without = withApp.nextElementSibling!
    expect(withApp).toHaveTextContent(/MuchQ Installer.*restart your DAW/)
    expect(without).toHaveTextContent(/restart your DAW/)
    expect(without).not.toHaveTextContent('MuchQ Installer')
  })

  it('explains installing the app in words that suit a disk image and a .zip', () => {
    serveReleases([])
    open()
    const steps = screen.getByRole('heading', { name: 'Installing on a Mac' }).nextElementSibling!
    expect(steps).toHaveTextContent(/^Open the download, drag MuchQ Installer to your Applications folder and open it from there\./)
    expect(steps).not.toHaveTextContent(/unzip|disk image/i)
  })

  it('shows each plug-in with a picture, its source and its download', async () => {
    serveReleases([NAMES.map(name => release(`${name.toLowerCase()}-v1.0.0`))])
    open()
    expect(screen.getAllByRole('article')).toHaveLength(NAMES.length + 1)
    for (const name of NAMES) {
      await waitFor(() => expect(download(name)).toHaveAttribute('href', PACKAGE(name)))
      expect(entry(name).getByRole('img', { name: new RegExp(name) })).toBeInTheDocument()
      expect(entry(name).getByRole('link', { name: `${name} source` })).toHaveAttribute(
        'href',
        `https://github.com/muchq/MoonBase/tree/main/domains/media/apps/${name.toLowerCase()}`
      )
    }
  })

  it('offers each system its own release, described apart', async () => {
    serveReleases([[withLinux(release('moono-v1.0.1', { prerelease: true })), release('moono-v1.0.0')]])
    open()
    await waitFor(() => expect(download('Moono', 'Linux')).toHaveAttribute('href', LINUX('Moono')))
    expect(download('Moono')).toHaveAttribute('href', PACKAGE('Moono'))
    expect(entry('Moono').getByText(/^1\.0\.1 beta · .* · 4\.0 MB$/)).toBeInTheDocument()
    expect(entry('Moono').getByText(/^1\.0\.0 · .* · 6\.9 MB$/)).toBeInTheDocument()
    expect(entry('Moono').getByRole('link', { name: 'Moono for Linux checksum' })).toHaveAttribute(
      'href',
      `${LINUX('Moono')}.sha256`
    )
    expect(entry('Moono').getByRole('link', { name: 'Moono for Linux release notes' })).toHaveAttribute(
      'href',
      'https://github.com/muchq/MoonBase/releases/tag/moono-v1.0.1'
    )
  })

  it('sends Linux to GitHub while a plug-in has only a Mac package', async () => {
    serveReleases([[release('moono-v1.0.0')]])
    open()
    await waitFor(() => expect(download('Moono')).toHaveAttribute('href', PACKAGE('Moono')))
    expect(download('Moono', 'Linux')).toHaveAttribute('href', ON_GITHUB('Moono'))
    expect(entry('Moono').getByRole('link', { name: 'Moono for Mac checksum' })).toBeInTheDocument()
    expect(entry('Moono').queryByRole('link', { name: /for Linux (checksum|release notes)/ })).toBeNull()
  })

  it('needs one page of the list once everything on it is stable', async () => {
    const stable = (name: string) => withLinux(release(`${name.toLowerCase()}-v1.0.1`))
    const page = [studioRelease('1.0.0', { prerelease: false }), installerRelease(), offlineRelease('2026.12.31'), ...INSTRUMENTS.map(name => withApps(stable(name))), ...[...EFFECTS, ...MODULATORS].map(stable)]
    const fetch = serveReleases([[...page, ...Array.from({ length: 100 - page.length }, () => ({}))], []])
    open()
    await waitFor(() => expect(download('Quokka', 'Linux')).toHaveAttribute('href', LINUX('Quokka')))
    await act(async () => {})
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['Instruments', INSTRUMENTS],
    ['Effects', EFFECTS],
    ['Modulators', MODULATORS],
    ['Workstation', ['MuchQ Studio']],
  ])('groups the %s', (heading, names) => {
    serveReleases([])
    open()
    const group = within(screen.getByRole('region', { name: heading }))
    expect(group.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(names)
  })

  it('offers each instrument as an app, while its plug-in stays on the stable release', async () => {
    serveReleases([[withApps(withLinux(release('moono-v1.1.0', { prerelease: true }))), withLinux(release('moono-v1.0.1'))]])
    open()
    const app = (name: string, system: string) => entry(name).queryByRole('link', { name: `Download ${name} app for ${system}` })
    const at = 'https://github.com/muchq/MoonBase/releases/download/moono-v1.1.0/Moono-1.1.0-app'
    await waitFor(() => expect(app('Moono', 'Mac')).toHaveAttribute('href', `${at}.zip`))
    expect(app('Moono', 'Linux')).toHaveAttribute('href', `${at}-linux-x86_64.tar.gz`)
    expect(entry('Moono').getByText(/^1\.1\.0 beta · [^·]*$/)).toBeInTheDocument()
    expect(download('Moono')).toHaveAttribute('href', PACKAGE('Moono', '1.0.1'))
    expect(download('Moono', 'Linux')).toHaveAttribute('href', LINUX('Moono'))
    for (const name of INSTRUMENTS.slice(1)) {
      expect(app(name, 'Mac')).toHaveAttribute('href', ON_GITHUB(name))
      expect(app(name, 'Linux')).toHaveAttribute('href', ON_GITHUB(name))
    }
    for (const name of [...EFFECTS, ...MODULATORS]) expect(app(name, 'Mac')).toBeNull()
  })

  it('offers Studio for each system as a beta, with nothing to hear', async () => {
    serveReleases([[studioRelease('0.12.0')]])
    open()
    const studio = entry('MuchQ Studio')
    const at = 'https://github.com/muchq/MoonBase/releases/download/studio-v0.12.0/MuchQ-Studio-0.12.0'
    expect(download('MuchQ Studio')).toHaveAttribute('href', ON_GITHUB('MuchQ%20Studio'))
    await waitFor(() => expect(download('MuchQ Studio')).toHaveAttribute('href', `${at}.zip`))
    expect(download('MuchQ Studio', 'Linux')).toHaveAttribute('href', `${at}-linux-x86_64.tar.gz`)
    expect(studio.getAllByText(/^0\.12\.0 beta · /)).toHaveLength(2)
    expect(studio.getByRole('link', { name: 'MuchQ Studio for Mac checksum' })).toHaveAttribute('href', `${at}.zip.sha256`)
    expect(studio.getByRole('link', { name: 'MuchQ Studio source' })).toHaveAttribute(
      'href',
      'https://github.com/muchq/MoonBase/tree/main/domains/media/apps/studio'
    )
    expect(studio.queryByRole('group')).toBeNull()
    expect(studio.queryByText(/No DAW/)).toBeNull()
  })

  it('says how to install and remove Studio, where it runs, and that the offline download lacks it', () => {
    serveReleases([])
    open()
    const how = screen.getByRole('heading', { name: 'Installing MuchQ Studio' }).nextElementSibling
    expect(how).toHaveTextContent(/same systems as the plug-ins.*under Apps in MuchQ Installer.*On Linux.*no plug-in called studio.*again/)
    expect(how?.nextElementSibling).toHaveTextContent('muchq-plugins install studio')
    expect(screen.getByText(/offline download doesn’t have it/)).toBeInTheDocument()
    expect(screen.getByText(/^Or download it above/)).toHaveTextContent(/On a Mac, unzip.*On Linux, unpack.*MuchQ-Studio/)
    expect(screen.getByText(/Zenity or KDialog/)).toHaveTextContent(/^On Linux, either way/)
    expect(screen.getByText(/songs and settings stay/)).toHaveTextContent(/MuchQ Installer.*muchq-plugins remove studio.*yourself/)
  })

  it('opens by naming every group', () => {
    serveReleases([])
    open()
    const intro = screen.getByRole('heading', { level: 1 }).nextElementSibling as HTMLElement
    expect(intro).toHaveTextContent(/^Free instruments, effects and modulators/)
    const link = within(intro).getByRole('link', { name: 'MuchQ Studio' })
    expect(document.getElementById(link.getAttribute('href')!.slice(1))).toBe(screen.getByRole('article', { name: 'MuchQ Studio' }))
  })

  it('puts the instruments first, then the effects, then the modulators, then what hosts them', () => {
    serveReleases([])
    open()
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual([...NAMES, 'MuchQ Studio'])
  })

  it('says how to play without a DAW, and how each installer gets a beta', () => {
    serveReleases([])
    open()
    const after = (heading: string) => screen.getByRole('heading', { name: heading }).nextElementSibling
    expect(after('Playing without a DAW')).toHaveTextContent(/On a Mac, .*Applications.* On Linux, .*such as Moono.*ALSA/)
    expect(after('Installing on a Mac')).toHaveTextContent('choose Beta in MuchQ Installer')
    const linux = screen.getByText(/still a beta, add/)
    expect(linux).toHaveTextContent('--beta')
    expect(screen.getByRole('heading', { name: 'Installing on Linux' }).compareDocumentPosition(linux)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    expect(screen.getByRole('heading', { name: 'Playing without a DAW' }).compareDocumentPosition(linux)).toBe(
      Node.DOCUMENT_POSITION_PRECEDING
    )
  })

  it('says what each system needs, and how to install and remove there', () => {
    serveReleases([])
    open()
    const main = screen.getByRole('main')
    expect(main).toHaveTextContent(/macOS 26 or later/)
    expect(main).toHaveTextContent(/Ubuntu 22\.04 or Debian 12/)
    expect(Array.from(main.querySelectorAll('pre'), pre => pre.textContent)).toEqual([
      [
        'mkdir -p ~/.local/bin',
        'wget -nv -O ~/.local/bin/muchq-plugins https://raw.githubusercontent.com/muchq/MoonBase/main/domains/media/apps/installer_linux/muchq-plugins',
        'chmod +x ~/.local/bin/muchq-plugins',
      ].join('\n'),
      'muchq-plugins install moono trucks',
      'muchq-plugins update',
      'mkdir -p ~/.vst3 && tar -xzf FILE -C ~/.vst3',
      'python3 muchq-plugins install --all',
      'muchq-plugins install studio',
      'muchq-plugins remove moono',
    ])
    expect(screen.getByRole('heading', { name: 'Installing without internet' }).nextElementSibling).toHaveTextContent(
      /no betas.*newest plug-ins may not be in it yet.*release notes.*On a Mac, .*restart your DAW.* On Linux, .*its folder/
    )
    expect(screen.getByText(/installed without internet/)).toHaveTextContent('python3 muchq-plugins remove moono')
  })

  it('leads from the top of the page to the Linux instructions', () => {
    serveReleases([[]])
    open()
    const link = installer().getByRole('link', { name: 'muchq-plugins' })
    const target = document.getElementById(link.getAttribute('href')!.slice(1))
    expect(target).toHaveTextContent('Installing on Linux')
  })

  it('says which version, when, how big, and that a beta is a beta', async () => {
    serveReleases([[release('moono-v1.0.0', { prerelease: true }), release('quokka-v1.2.0')]])
    open()
    const beta = await entry('Moono').findByText(/1\.0\.0/)
    expect(beta).toHaveTextContent(/^1\.0\.0 beta · .*2026.* · 6\.9 MB$/)
    expect(entry('Quokka').getByText(/1\.2\.0/)).not.toHaveTextContent('beta')
    expect(entry('Moono').getByRole('link', { name: 'Moono for Mac checksum' })).toHaveAttribute(
      'href',
      `${PACKAGE('Moono')}.sha256`
    )
    expect(entry('Moono').getByRole('link', { name: 'Moono for Mac release notes' })).toHaveAttribute(
      'href',
      'https://github.com/muchq/MoonBase/releases/tag/moono-v1.0.0'
    )
  })

  it('sends a plug-in with no release to GitHub, beside one that has a package', async () => {
    serveReleases([[release('moono-v1.0.0')]])
    open()
    await waitFor(() => expect(download('Moono')).toHaveAttribute('href', PACKAGE('Moono')))
    expect(download('Trucks')).toHaveAttribute('href', ON_GITHUB('Trucks'))
    expect(entry('Trucks').queryByRole('link', { name: /checksum|release notes/ })).toBeNull()
  })

  it('still shows the catalog when the release list is unavailable', async () => {
    const fetch = serveReleases(['rate limited'])
    open()
    await act(async () => {
      await fetch.mock.results[0].value
    })
    for (const name of NAMES) {
      expect(download(name)).toHaveAttribute('href', ON_GITHUB(name))
      expect(download(name, 'Linux')).toHaveAttribute('href', ON_GITHUB(name))
    }
    expect(installerDownload()).toHaveAttribute('href', 'https://github.com/muchq/MoonBase/releases?q=%22MuchQ%20Installer%22')
  })

  it('keeps the same download link, and focus on it, when the package is found', async () => {
    serveReleases([[release('moono-v1.0.0')]])
    open()
    download('Moono').focus()
    await waitFor(() => expect(download('Moono')).toHaveAttribute('href', PACKAGE('Moono')))
    expect(download('Moono')).toHaveFocus()
  })

  it('offers what the first page had while a later one is still loading', async () => {
    const page = [release('moono-v1.0.0', { prerelease: true }), ...Array.from({ length: 99 }, () => ({}))]
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(Response.json(page)).mockReturnValue(new Promise(() => {}))
    )
    open()
    await waitFor(() => expect(download('Moono')).toHaveAttribute('href', PACKAGE('Moono')))
  })

  describe('the clips', () => {
    /** Every sound asked for, in order. The tests end or fail them by hand. */
    let sounds: FakeAudio[]
    class FakeAudio {
      onplay: (() => void) | null = null
      onpause: (() => void) | null = null
      onerror: (() => void) | null = null
      paused = false
      refuse = () => {}
      constructor(public src: string) {
        sounds.push(this)
      }
      play = () => new Promise<void>((_, reject) => (this.refuse = () => reject(new Error('refused'))))
      pause = () => {
        this.paused = true
        // Browsers say so later, by when another clip can have started.
        queueMicrotask(() => this.onpause?.())
      }
    }
    beforeEach(() => {
      sounds = []
      vi.stubGlobal('Audio', FakeAudio)
      serveReleases([])
    })
    const button = (name: string) => screen.getByRole('button', { name })
    const sounding = () => sounds.filter(s => !s.paused).map(s => s.src)

    it('offers every one, and fetches none until asked', () => {
      open()
      for (const { id, name, clips } of PLUGINS) {
        const group = within(entry(name).getByRole('group', { name: `Hear ${name}` }))
        expect(group.getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(
          clips.map(clip => `Play ${name} ${clip}`)
        )
        expect(clips.map(clip => clipUrl(id, clip))).not.toContain(undefined)
      }
      expect(sounds).toEqual([])
    })

    it('plays a tune from the top of the page, or one plug-in in it, a sound at a time', async () => {
      open()
      fireEvent.click(button('Play some jungle'))
      expect(sounding()).toEqual([clipUrl('jungle', 'tune')])
      for (const { id, label } of JUNGLE) {
        const { name, image } = PLUGINS.find(plugin => plugin.id === id)!
        const window = button(`Play ${name}: ${label}`)
        expect(window.querySelector('img')).toHaveAttribute('src', image.src)
        expect(window).toHaveTextContent(label)
        const icon = () => window.querySelector('path')!.getAttribute('d')
        const play = icon()
        fireEvent.click(window)
        expect(icon()).not.toBe(play)
        expect(document.querySelectorAll('[data-on=true]')).toHaveLength(1)
        expect(window).toHaveAttribute('data-on', 'true')
        expect(sounding()).toEqual([clipUrl('jungle', id)])
        expect(button(`Stop ${name}: ${label}`)).toBeInTheDocument()
      }
      expect(button('Play some jungle')).toBeInTheDocument()
      expect(sounds.map(s => s.src)).not.toContain(undefined)
      fireEvent.click(button('Play some jungle'))
      fireEvent.click(button('Stop the jungle'))
      expect(sounding()).toEqual([])
    })

    it('plays one, and stops it when pressed again', async () => {
      open()
      fireEvent.click(button('Play Moono Acid Bass'))
      expect(sounding()).toEqual([clipUrl('moono', 'Acid Bass')])
      fireEvent.click(button('Stop Moono Acid Bass'))
      expect(sounding()).toEqual([])
      await act(async () => {})
      expect(button('Play Moono Acid Bass')).toBeInTheDocument()
    })

    it('stops one to play another', async () => {
      open()
      fireEvent.click(button('Play Squish Before'))
      fireEvent.click(button('Play Squish Drum Snap'))
      expect(sounding()).toEqual([clipUrl('squish', 'Drum Snap')])
      // The browser refuses the first when it is cut off while loading.
      await act(async () => sounds[0].refuse())
      expect(button('Play Squish Before')).toBeInTheDocument()
      expect(button('Stop Squish Drum Snap')).toBeInTheDocument()
    })

    it.each([
      ['ends', () => sounds[0].pause()],
      ['cannot play', () => sounds[0].refuse()],
      ['breaks off', () => sounds[0].onerror?.()],
    ])('can be played again when it %s', async (_, happen) => {
      open()
      fireEvent.click(button('Play Trucks 808 Kit'))
      await act(async () => happen())
      fireEvent.click(button('Play Trucks 808 Kit'))
      expect(sounds).toHaveLength(2)
    })

    it('can still be stopped when it is resumed from outside the page', async () => {
      open()
      fireEvent.click(button('Play Moono Acid Bass'))
      await act(async () => sounds[0].pause())
      act(() => {
        sounds[0].paused = false
        sounds[0].onplay?.()
      })
      fireEvent.click(button('Stop Moono Acid Bass'))
      expect(sounds).toHaveLength(1)
      expect(sounding()).toEqual([])
    })

    it('goes quiet when the page is left', () => {
      const { unmount } = open()
      fireEvent.click(button('Play Polymoon Warm Pad'))
      unmount()
      expect(sounding()).toEqual([])
    })
  })

  it('scrolls again when the address names another plug-in', async () => {
    serveReleases([])
    render(
      <MemoryRouter initialEntries={['/audio#moono']}>
        <Link to="/audio#trucks">to Trucks</Link>
        <App />
      </MemoryRouter>
    )
    fireEvent.click(screen.getByRole('link', { name: 'to Trucks' }))
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(screen.getByRole('article', { name: 'Trucks' }))
  })

  it('scrolls to the plug-in a link names, and nowhere without one', () => {
    serveReleases([])
    open('/audio#quokka')
    expect(scrollIntoView.mock.contexts).toEqual([screen.getByRole('article', { name: 'Quokka' })])
    scrollIntoView.mockClear()
    open('/audio#nothing')
    open('/audio')
    expect(scrollIntoView).not.toHaveBeenCalled()
  })
})
