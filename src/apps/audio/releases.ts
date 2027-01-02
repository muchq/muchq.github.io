export const REPO_URL = 'https://github.com/muchq/MoonBase'
const RELEASES_API = 'https://api.github.com/repos/muchq/MoonBase/releases'
const PER_PAGE = 100
// GitHub allows an anonymous visitor 60 requests an hour.
const MAX_PAGES = 5

/** Without a stable release, so there is no use in reading the whole list for one. */
const BETA_ONLY = ['studio']

/** What a file is for: a system's plug-in, or the app of it that needs no DAW. */
export type System = 'mac' | 'linux' | 'macApp' | 'linuxApp'

/** One system's file, and the release it came from. */
export interface Release {
  version: string
  beta: boolean
  publishedAt: string
  notesUrl: string
  downloadUrl: string
  checksumUrl?: string
  size: number
}

export type SystemReleases = Partial<Record<System, Release>>
export type Releases = Map<string, SystemReleases>

interface GitHubAsset {
  name: string
  size: number
  browser_download_url: string
}

interface GitHubRelease {
  tag_name: string
  prerelease: boolean
  published_at: string
  html_url: string
  assets: GitHubAsset[]
}

const TAG = /^(.+)-v(\d+\.\d+\.\d+)$/

const byVersion = new Intl.Collator('en', { numeric: true })

const isBetter = (a: Release, b: Release | undefined) =>
  !b || (a.beta === b.beta ? byVersion.compare(a.version, b.version) > 0 : b.beta)

/** Each system's file name ends in the version, then the first of these a release has. */
const ENDINGS: Record<System, string[]> = {
  mac: ['.pkg', '.dmg', '.zip'],
  linux: ['-linux-x86_64.tar.gz'],
  macApp: ['-app.zip'],
  linuxApp: ['-app-linux-x86_64.tar.gz'],
}

const parse = (release: GitHubRelease, version: string, system: System): Release | null => {
  const download = ENDINGS[system]
    .map(end => release.assets?.find(a => a.name.endsWith(`-${version}${end}`)))
    .find(asset => asset)
  if (!download) return null
  return {
    version,
    beta: release.prerelease,
    publishedAt: release.published_at,
    notesUrl: release.html_url,
    downloadUrl: download.browser_download_url,
    checksumUrl: release.assets.find(a => a.name === `${download.name}.sha256`)?.browser_download_url,
    size: download.size,
  }
}

const fetchPage = async (page: number): Promise<GitHubRelease[]> => {
  try {
    const response = await fetch(`${RELEASES_API}?per_page=${PER_PAGE}&page=${page}`)
    const body: unknown = response.ok ? await response.json() : null
    return Array.isArray(body) ? body : []
  } catch {
    return []
  }
}

/**
 * The release to offer each system, for each plug-in or app in `wanted`: the
 * newest stable one with a file for it, or the newest beta if none is stable.
 * One it couldn't find is absent.
 * `onPage` gets what is known so far after each page of the list.
 */
export async function fetchReleases(
  wanted: Record<string, System[]>,
  onPage?: (soFar: Releases) => void
): Promise<Releases> {
  const best: Releases = new Map()
  for (let page = 1; page <= MAX_PAGES; page++) {
    const releases = await fetchPage(page)
    for (const entry of releases) {
      const [, id = '', version = ''] = TAG.exec(entry?.tag_name ?? '') ?? []
      for (const system of wanted[id] ?? []) {
        const release = parse(entry, version, system)
        const known = best.get(id)
        if (release && isBetter(release, known?.[system])) best.set(id, { ...known, [system]: release })
      }
    }
    onPage?.(new Map(best))
    const settled = Object.entries(wanted).every(([id, systems]) =>
      systems.every(system => {
        const release = best.get(id)?.[system]
        return release && (!release.beta || BETA_ONLY.includes(id))
      })
    )
    if (releases.length < PER_PAGE || settled) break
  }
  return best
}
