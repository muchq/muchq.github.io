import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchReleases } from '../releases'
import { installerRelease, release, serveReleases, studioRelease, withApps, withDiskImage, withLinux } from './fakeReleases'

afterEach(() => vi.unstubAllGlobals())

const filler = (n: number) => Array.from({ length: n }, (_, i) => release(`podcasts-ios-v1.0.${i}`))

describe('fetchReleases', () => {
  it('reads a plug-in, its version and its package from a release', async () => {
    serveReleases([[release('moono-v1.0.0', { prerelease: true })]])
    expect((await fetchReleases({ moono: ['mac'] })).get('moono')?.mac).toEqual({
      version: '1.0.0',
      beta: true,
      publishedAt: '2026-12-29T00:22:52Z',
      notesUrl: 'https://github.com/muchq/MoonBase/releases/tag/moono-v1.0.0',
      downloadUrl: 'https://github.com/muchq/MoonBase/releases/download/moono-v1.0.0/Moono-1.0.0.pkg',
      checksumUrl: 'https://github.com/muchq/MoonBase/releases/download/moono-v1.0.0/Moono-1.0.0.pkg.sha256',
      size: 6918676,
    })
  })

  it('reads the installer app, which comes as a .zip', async () => {
    serveReleases([[installerRelease(), release('moono-v1.0.0')]])
    const found = await fetchReleases({ installer_mac: ['mac'], moono: ['mac'] })
    const url = 'https://github.com/muchq/MoonBase/releases/download/installer_mac-v1.0.0/MuchQ-Installer-1.0.0.zip'
    expect(found.get('installer_mac')?.mac).toMatchObject({ downloadUrl: url, checksumUrl: `${url}.sha256`, size: 2611074 })
    expect(found.get('moono')?.mac?.downloadUrl).toMatch(/Moono-1\.0\.0\.pkg$/)
  })

  it("offers the installer's disk image over its .zip", async () => {
    serveReleases([[withDiskImage(installerRelease('1.4.1')), installerRelease('1.3.0')]])
    const url = 'https://github.com/muchq/MoonBase/releases/download/installer_mac-v1.4.1/MuchQ-Installer-1.4.1.dmg'
    expect((await fetchReleases({ installer_mac: ['mac'] })).get('installer_mac')?.mac).toMatchObject({
      downloadUrl: url,
      checksumUrl: `${url}.sha256`,
      size: 4247718,
    })
  })

  it("offers a stable installer's .zip over a beta's disk image", async () => {
    serveReleases([[withDiskImage(installerRelease('1.4.1', { prerelease: true })), installerRelease('1.3.0')]])
    const found = (await fetchReleases({ installer_mac: ['mac'] })).get('installer_mac')
    expect(found?.mac?.downloadUrl).toMatch(/MuchQ-Installer-1\.3\.0\.zip$/)
  })

  it.each(['Moono-1.0.1-linux-x86_64.tar.gz', 'Moono-1.0.1.zip'])('offers the package of a release that also has %s', async name => {
    const moono = release('moono-v1.0.1')
    const other = { name, size: 1, browser_download_url: 'https://github.com/other' }
    serveReleases([[{ ...moono, assets: [other, ...moono.assets] }]])
    expect((await fetchReleases({ moono: ['mac'] })).get('moono')?.mac?.downloadUrl).toMatch(/Moono-1\.0\.1\.pkg$/)
  })

  it('reads the Linux file beside the Mac one', async () => {
    serveReleases([[withLinux(release('moono-v1.0.1', { prerelease: true }))]])
    const moono = (await fetchReleases({ moono: ['mac', 'linux'] })).get('moono')
    const url = 'https://github.com/muchq/MoonBase/releases/download/moono-v1.0.1/Moono-1.0.1-linux-x86_64.tar.gz'
    expect(moono?.linux).toMatchObject({
      version: '1.0.1',
      beta: true,
      downloadUrl: url,
      checksumUrl: `${url}.sha256`,
      size: 3982745,
    })
    expect(moono?.mac?.downloadUrl).toMatch(/Moono-1\.0\.1\.pkg$/)
  })

  it('takes the x86_64 file when there is one for another processor', async () => {
    const moono = withLinux(release('moono-v1.0.1'))
    const arm = { name: 'Moono-1.0.1-linux-aarch64.tar.gz', size: 1, browser_download_url: 'https://github.com/arm' }
    serveReleases([[{ ...moono, assets: [arm, ...moono.assets] }]])
    const found = (await fetchReleases({ moono: ['linux'] })).get('moono')
    expect(found?.linux?.downloadUrl).toMatch(/Moono-1\.0\.1-linux-x86_64\.tar\.gz$/)
  })

  it('tells a plug-in from the app that comes with it', async () => {
    serveReleases([[withApps(withLinux(release('moono-v1.1.0')))]])
    const found = (await fetchReleases({ moono: ['mac', 'linux', 'macApp', 'linuxApp'] })).get('moono')
    expect(found?.mac?.downloadUrl).toMatch(/\/Moono-1\.1\.0\.pkg$/)
    expect(found?.linux?.downloadUrl).toMatch(/\/Moono-1\.1\.0-linux-x86_64\.tar\.gz$/)
    expect(found?.macApp?.downloadUrl).toMatch(/\/Moono-1\.1\.0-app\.zip$/)
    expect(found?.linuxApp?.downloadUrl).toMatch(/\/Moono-1\.1\.0-app-linux-x86_64\.tar\.gz$/)
  })

  it('offers Linux a beta while the only stable release is for Mac', async () => {
    serveReleases([[withLinux(release('moono-v1.0.1', { prerelease: true })), release('moono-v1.0.0')]])
    const moono = (await fetchReleases({ moono: ['mac', 'linux'] })).get('moono')
    expect(moono?.mac).toMatchObject({ version: '1.0.0', beta: false })
    expect(moono?.linux).toMatchObject({ version: '1.0.1', beta: true })
  })

  it('looks further for a Linux file, but not for one nobody asked for', async () => {
    const pages = [[release('moono-v1.0.2'), ...filler(99)], [withLinux(release('moono-v1.0.1'))]]
    let fetch = serveReleases(pages)
    expect((await fetchReleases({ moono: ['mac', 'linux'] })).get('moono')?.linux?.version).toBe('1.0.1')
    expect(fetch).toHaveBeenCalledTimes(2)
    fetch = serveReleases(pages)
    await fetchReleases({ moono: ['mac'] })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('offers the newest version by number, not by order or spelling', async () => {
    serveReleases([[release('moono-v1.9.0'), release('moono-v1.10.0'), release('moono-v1.2.0')]])
    expect((await fetchReleases({ moono: ['mac'] })).get('moono')?.mac?.version).toBe('1.10.0')
  })

  it.each([
    ['first', [release('moono-v1.1.0', { prerelease: true }), release('moono-v1.0.0')]],
    ['last', [release('moono-v1.0.0'), release('moono-v1.1.0', { prerelease: true })]],
  ])('offers a stable release over a newer beta listed %s', async (_, page) => {
    serveReleases([page])
    const moono = (await fetchReleases({ moono: ['mac'] })).get('moono')?.mac
    expect(moono).toMatchObject({ version: '1.0.0', beta: false })
  })

  it('keeps moono and polymoon apart', async () => {
    serveReleases([[release('polymoon-v2.0.0'), release('moono-v1.0.0')]])
    const found = await fetchReleases({ moono: ['mac'], polymoon: ['mac'] })
    expect(found.get('moono')?.mac?.version).toBe('1.0.0')
    expect(found.get('polymoon')?.mac?.version).toBe('2.0.0')
  })

  it('skips a release with no package', async () => {
    serveReleases([[release('moono-v1.1.0', { assets: [] }), release('moono-v1.0.0')]])
    expect((await fetchReleases({ moono: ['mac'] })).get('moono')?.mac?.version).toBe('1.0.0')
  })

  it('finds a plug-in pushed off the first page by other releases', async () => {
    const fetch = serveReleases([filler(100), [release('moono-v1.0.0')]])
    expect((await fetchReleases({ moono: ['mac'] })).get('moono')?.mac?.version).toBe('1.0.0')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('looks past a beta for a stable release, reporting the beta meanwhile', async () => {
    serveReleases([[release('moono-v1.1.0', { prerelease: true }), ...filler(99)], [release('moono-v1.0.0')]])
    const seen: Array<string | undefined> = []
    await fetchReleases({ moono: ['mac'] }, found => seen.push(found.get('moono')?.mac?.version))
    expect(seen).toEqual(['1.1.0', '1.0.0'])
  })

  it('ignores a tag that is not a plain version', async () => {
    serveReleases([[release('moono-v1.1.0-rc.1'), release('moono-v1.0.0')]])
    expect((await fetchReleases({ moono: ['mac'] })).get('moono')?.mac?.version).toBe('1.0.0')
  })

  it('stops once every plug-in has a stable release', async () => {
    const fetch = serveReleases([[release('moono-v1.0.0'), ...filler(99)], filler(100)])
    await fetchReleases({ moono: ['mac'] })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("doesn't look past Studio's newest beta for a stable one, which it has never had", async () => {
    const fetch = serveReleases([[studioRelease('0.9.0'), studioRelease('0.12.0'), ...filler(98)], filler(100)])
    const found = (await fetchReleases({ studio: ['mac', 'linux'] })).get('studio')
    expect(found?.mac).toMatchObject({ version: '0.12.0', beta: true })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('offers a stable Studio over a newer beta', async () => {
    serveReleases([[studioRelease('1.1.0'), studioRelease('1.0.0', { prerelease: false })]])
    expect((await fetchReleases({ studio: ['mac'] })).get('studio')?.mac).toMatchObject({ version: '1.0.0', beta: false })
  })

  it('gives up after five pages', async () => {
    const fetch = serveReleases(Array.from({ length: 9 }, () => filler(100)))
    expect((await fetchReleases({ moono: ['mac'] })).size).toBe(0)
    expect(fetch).toHaveBeenCalledTimes(5)
  })

  it('keeps what it found when a later page fails', async () => {
    const fetch = serveReleases([[release('moono-v1.0.0', { prerelease: true }), ...filler(99)], 'rate limited'])
    expect((await fetchReleases({ moono: ['mac'] })).get('moono')?.mac?.version).toBe('1.0.0')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['refuses', () => Promise.resolve(new Response('{}', { status: 403 }))],
    ['is unreachable', () => Promise.reject(new TypeError('offline'))],
    ['answers with something else', () => Promise.resolve(Response.json({ message: 'hi' }))],
    ['answers with odd entries', () => Promise.resolve(Response.json([null, {}, { tag_name: 'moono-v1.0.0' }]))],
  ])('finds nothing when GitHub %s', async (_, answer) => {
    vi.stubGlobal('fetch', vi.fn(answer))
    expect((await fetchReleases({ moono: ['mac'] })).size).toBe(0)
  })
})
