import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchReleases } from '../releases'
import { installerRelease, release, serveReleases } from './fakeReleases'

afterEach(() => vi.unstubAllGlobals())

const filler = (n: number) => Array.from({ length: n }, (_, i) => release(`podcasts-ios-v1.0.${i}`))

describe('fetchReleases', () => {
  it('reads a plug-in, its version and its package from a release', async () => {
    serveReleases([[release('moono-v1.0.0', { prerelease: true })]])
    expect((await fetchReleases(['moono'])).get('moono')).toEqual({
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
    const found = await fetchReleases(['installer_mac', 'moono'])
    const url = 'https://github.com/muchq/MoonBase/releases/download/installer_mac-v1.0.0/MuchQ-Installer-1.0.0.zip'
    expect(found.get('installer_mac')).toMatchObject({ downloadUrl: url, checksumUrl: `${url}.sha256`, size: 2611074 })
    expect(found.get('moono')?.downloadUrl).toMatch(/Moono-1\.0\.0\.pkg$/)
  })

  it.each(['Moono-1.0.1-linux-x86_64.tar.gz', 'Moono-1.0.1.zip'])('offers the package of a release that also has %s', async name => {
    const moono = release('moono-v1.0.1')
    const other = { name, size: 1, browser_download_url: 'https://github.com/other' }
    serveReleases([[{ ...moono, assets: [other, ...moono.assets] }]])
    expect((await fetchReleases(['moono'])).get('moono')?.downloadUrl).toMatch(/Moono-1\.0\.1\.pkg$/)
  })

  it('offers the newest version by number, not by order or spelling', async () => {
    serveReleases([[release('moono-v1.9.0'), release('moono-v1.10.0'), release('moono-v1.2.0')]])
    expect((await fetchReleases(['moono'])).get('moono')?.version).toBe('1.10.0')
  })

  it.each([
    ['first', [release('moono-v1.1.0', { prerelease: true }), release('moono-v1.0.0')]],
    ['last', [release('moono-v1.0.0'), release('moono-v1.1.0', { prerelease: true })]],
  ])('offers a stable release over a newer beta listed %s', async (_, page) => {
    serveReleases([page])
    const moono = (await fetchReleases(['moono'])).get('moono')
    expect(moono).toMatchObject({ version: '1.0.0', beta: false })
  })

  it('keeps moono and polymoon apart', async () => {
    serveReleases([[release('polymoon-v2.0.0'), release('moono-v1.0.0')]])
    const found = await fetchReleases(['moono', 'polymoon'])
    expect(found.get('moono')?.version).toBe('1.0.0')
    expect(found.get('polymoon')?.version).toBe('2.0.0')
  })

  it('skips a release with no package', async () => {
    serveReleases([[release('moono-v1.1.0', { assets: [] }), release('moono-v1.0.0')]])
    expect((await fetchReleases(['moono'])).get('moono')?.version).toBe('1.0.0')
  })

  it('finds a plug-in pushed off the first page by other releases', async () => {
    const fetch = serveReleases([filler(100), [release('moono-v1.0.0')]])
    expect((await fetchReleases(['moono'])).get('moono')?.version).toBe('1.0.0')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('looks past a beta for a stable release, reporting the beta meanwhile', async () => {
    serveReleases([[release('moono-v1.1.0', { prerelease: true }), ...filler(99)], [release('moono-v1.0.0')]])
    const seen: Array<string | undefined> = []
    await fetchReleases(['moono'], found => seen.push(found.get('moono')?.version))
    expect(seen).toEqual(['1.1.0', '1.0.0'])
  })

  it('ignores a tag that is not a plain version', async () => {
    serveReleases([[release('moono-v1.1.0-rc.1'), release('moono-v1.0.0')]])
    expect((await fetchReleases(['moono'])).get('moono')?.version).toBe('1.0.0')
  })

  it('stops once every plug-in has a stable release', async () => {
    const fetch = serveReleases([[release('moono-v1.0.0'), ...filler(99)], filler(100)])
    await fetchReleases(['moono'])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('gives up after five pages', async () => {
    const fetch = serveReleases(Array.from({ length: 9 }, () => filler(100)))
    expect((await fetchReleases(['moono'])).size).toBe(0)
    expect(fetch).toHaveBeenCalledTimes(5)
  })

  it('keeps what it found when a later page fails', async () => {
    const fetch = serveReleases([[release('moono-v1.0.0', { prerelease: true }), ...filler(99)], 'rate limited'])
    expect((await fetchReleases(['moono'])).get('moono')?.version).toBe('1.0.0')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['refuses', () => Promise.resolve(new Response('{}', { status: 403 }))],
    ['is unreachable', () => Promise.reject(new TypeError('offline'))],
    ['answers with something else', () => Promise.resolve(Response.json({ message: 'hi' }))],
    ['answers with odd entries', () => Promise.resolve(Response.json([null, {}, { tag_name: 'moono-v1.0.0' }]))],
  ])('finds nothing when GitHub %s', async (_, answer) => {
    vi.stubGlobal('fetch', vi.fn(answer))
    expect((await fetchReleases(['moono'])).size).toBe(0)
  })
})
