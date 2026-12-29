export const REPO_URL = 'https://github.com/muchq/MoonBase'
const RELEASES_API = 'https://api.github.com/repos/muchq/MoonBase/releases'
const PER_PAGE = 100
// GitHub allows an anonymous visitor 60 requests an hour.
const MAX_PAGES = 5

export interface PluginRelease {
  version: string
  beta: boolean
  publishedAt: string
  notesUrl: string
  downloadUrl: string
  checksumUrl?: string
  size: number
}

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

const isBetter = (a: PluginRelease, b: PluginRelease | undefined) =>
  !b || (a.beta === b.beta ? byVersion.compare(a.version, b.version) > 0 : b.beta)

const parse = (release: GitHubRelease): [string, PluginRelease] | null => {
  const tag = TAG.exec(release?.tag_name ?? '')
  const pkg = release?.assets?.find(a => a.name.endsWith('.pkg'))
  if (!tag || !pkg) return null
  return [
    tag[1],
    {
      version: tag[2],
      beta: release.prerelease,
      publishedAt: release.published_at,
      notesUrl: release.html_url,
      downloadUrl: pkg.browser_download_url,
      checksumUrl: release.assets.find(a => a.name === `${pkg.name}.sha256`)?.browser_download_url,
      size: pkg.size,
    },
  ]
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
 * The release to offer for each plug-in: its newest stable one, or its newest
 * beta if none is stable. A plug-in it couldn't find one for is absent.
 * `onPage` gets what is known so far after each page of the list.
 */
export async function fetchReleases(
  ids: string[],
  onPage?: (soFar: Map<string, PluginRelease>) => void
): Promise<Map<string, PluginRelease>> {
  const best = new Map<string, PluginRelease>()
  for (let page = 1; page <= MAX_PAGES; page++) {
    const releases = await fetchPage(page)
    for (const entry of releases) {
      const parsed = parse(entry)
      if (!parsed) continue
      const [id, release] = parsed
      if (ids.includes(id) && isBetter(release, best.get(id))) best.set(id, release)
    }
    onPage?.(new Map(best))
    if (releases.length < PER_PAGE || ids.every(id => best.get(id)?.beta === false)) break
  }
  return best
}
