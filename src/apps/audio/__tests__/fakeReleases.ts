import { vi } from 'vitest'
import { PLUGINS } from '../catalog'

/** What a release's files are named after. */
const nameOf = (id: string) => PLUGINS.find(plugin => plugin.id === id)?.name ?? id

/** A GitHub release as its REST API sends it, cut to the fields around the ones we read. */
export const release = (tag: string, over: Record<string, unknown> = {}) => {
  const [id, version] = tag.split('-v')
  const pkg = `${nameOf(id)}-${version}.pkg`
  const url = `https://github.com/muchq/MoonBase/releases/download/${tag}/${pkg}`
  return {
    tag_name: tag,
    draft: false,
    prerelease: false,
    published_at: '2026-12-29T00:22:52Z',
    html_url: `https://github.com/muchq/MoonBase/releases/tag/${tag}`,
    assets: [
      { name: `${pkg}.sha256`, size: 82, browser_download_url: `${url}.sha256` },
      { name: pkg, size: 6918676, browser_download_url: url },
    ],
    ...over,
  }
}

/** Adds a plug-in release's Linux file, which releases have had since 1.0.1. */
export const withLinux = (mac: ReturnType<typeof release>) => {
  const url = mac.assets[1].browser_download_url.replace(/\.pkg$/, '-linux-x86_64.tar.gz')
  const name = url.split('/').at(-1)!
  return {
    ...mac,
    assets: [
      { name, size: 3982745, browser_download_url: url },
      { name: `${name}.sha256`, size: 98, browser_download_url: `${url}.sha256` },
      ...mac.assets,
    ],
  }
}

/** Adds the apps, which an instrument's releases have had since 1.1.0. */
export const withApps = (plugin: ReturnType<typeof release>) => {
  const url = plugin.html_url.replace('/tag/', '/download/')
  const [, id, version] = /([^/]+)-v([^/]+)$/.exec(url)!
  const app = (end: string) => {
    const name = `${nameOf(id)}-${version}-app${end}`
    return { name, size: 5000000, browser_download_url: `${url}/${name}` }
  }
  return { ...plugin, assets: [app('-linux-x86_64.tar.gz'), app('.zip'), ...plugin.assets] }
}

/** The installer app's release, which has a .zip where a plug-in has a .pkg. */
export const installerRelease = (version = '1.0.0', over: Record<string, unknown> = {}) => {
  const tag = `installer_mac-v${version}`
  const zip = `MuchQ-Installer-${version}.zip`
  const url = `https://github.com/muchq/MoonBase/releases/download/${tag}/${zip}`
  return release(tag, {
    assets: [
      { name: `${zip}.sha256`, size: 92, browser_download_url: `${url}.sha256` },
      { name: zip, size: 2611074, browser_download_url: url },
    ],
    ...over,
  })
}

/** Adds the disk image, which the installer's releases have had since 1.4.1. */
export const withDiskImage = (installer: ReturnType<typeof release>) => {
  const [sum, zip] = installer.assets
  const image = (asset: typeof zip, size: number) => ({
    name: asset.name.replace('.zip', '.dmg'),
    size,
    browser_download_url: asset.browser_download_url.replace('.zip', '.dmg'),
  })
  return { ...installer, assets: [...installer.assets, image(zip, 4247718), image(sum, 92)] }
}

/** MuchQ Studio's, an app with no plug-in and so no .pkg, and only ever a beta so far. */
export const studioRelease = (version: string, over: Record<string, unknown> = {}) => {
  const tag = `studio-v${version}`
  const file = (end: string, size: number) => {
    const name = `MuchQ-Studio-${version}${end}`
    return { name, size, browser_download_url: `https://github.com/muchq/MoonBase/releases/download/${tag}/${name}` }
  }
  return release(tag, {
    prerelease: true,
    assets: [
      file('-linux-x86_64.tar.gz', 4253972),
      file('-linux-x86_64.tar.gz.sha256', 106),
      file('.zip', 3567056),
      file('.zip.sha256', 90),
    ],
    ...over,
  })
}

/** The plug-ins in one download, versioned by its date. */
export const offlineRelease = (version: string) => {
  const tag = `offline-v${version}`
  const file = (end: string, size: number) => {
    const name = `MuchQ-Plug-Ins-${version}${end}`
    return { name, size, browser_download_url: `https://github.com/muchq/MoonBase/releases/download/${tag}/${name}` }
  }
  return release(tag, {
    assets: [
      file('-linux-x86_64.tar.gz', 41910215),
      file('-linux-x86_64.tar.gz.sha256', 112),
      file('.pkg', 68245502),
      file('.pkg.sha256', 96),
    ],
  })
}

/** Serves each entry as one full-size page of MoonBase's list; a string is a refusal. */
export const serveReleases = (pages: Array<unknown[] | string>) => {
  const fetch = vi.fn(async (input: string) => {
    const url = new URL(input)
    if (url.origin + url.pathname !== 'https://api.github.com/repos/muchq/MoonBase/releases') {
      return new Response('{}', { status: 404 })
    }
    const page = pages[Number(url.searchParams.get('page')) - 1] ?? []
    if (typeof page === 'string') return new Response(page, { status: 403 })
    return Response.json(page.slice(0, Number(url.searchParams.get('per_page') ?? 30)))
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}
