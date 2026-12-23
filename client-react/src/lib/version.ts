import { forkReleases } from './forkChangelog'

export interface ReleaseInfo {
  name: string
  total: number
  version: string
  major: number
  minor: number
  patch: number
  preRelease: string | null
  forkRev?: number
  pubdate: Date
  changelog: string
  isFork?: boolean
  upstreamBase?: string
  url?: string
}

export interface VersionData {
  hasUpdate: boolean
  latestVersion: string
  githubTagUrl: string
  currentVersion: string
  releasesToShow: ReleaseInfo[]
}

interface GitHubRelease {
  tag_name: string
  published_at: string
  body: string
  draft?: boolean
  prerelease?: boolean
  html_url?: string
}

interface ParsedSemver {
  name: string
  total: number
  version: string
  major: number
  minor: number
  patch: number
  preRelease: string | null
  forkRev: number
}

function parseSemver(ver: string): ParsedSemver | null {
  if (!ver) return null
  const normalized = ver.startsWith('v') ? ver : `v${ver}`
  const groups = normalized.match(/^v((([0-9]+)\.([0-9]+)\.([0-9]+)(?:-([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?)(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?)$/)

  if (groups && groups.length > 6) {
    const major = Number(groups[3])
    const minor = Number(groups[4])
    const patch = Number(groups[5])
    const total = major * 10000 + minor * 100 + patch
    if (isNaN(total)) {
      console.warn('Invalid version total', groups[3], groups[4], groups[5])
      return null
    }

    const buildMeta = groups[7] || ''
    const revMatch = buildMeta.match(/(?:absplus|epub3)\.([0-9]+)/i)
    const forkRev = revMatch ? Number(revMatch[1]) : 0

    return {
      name: normalized,
      total,
      version: buildMeta ? `${groups[2]}+${buildMeta}` : groups[2],
      major,
      minor,
      patch,
      preRelease: groups[6] || null,
      forkRev
    }
  }

  console.warn('Invalid semver string', ver)
  return null
}

function compareVersions(a: { total: number; forkRev?: number }, b: { total: number; forkRev?: number }): number {
  if (a.total !== b.total) return a.total - b.total
  return (a.forkRev ?? 0) - (b.forkRev ?? 0)
}

async function getUpstreamReleases(): Promise<ReleaseInfo[]> {
  try {
    const response = await fetch('https://api.github.com/repos/advplyr/audiobookshelf/releases')
    if (!response.ok) {
      throw new Error(`GitHub API responded with ${response.status}`)
    }

    const data = (await response.json()) as GitHubRelease[]

    return data
      .filter((release) => !release.draft)
      .map<ReleaseInfo | null>((release) => {
        const verObj = parseSemver(release.tag_name)
        if (!verObj) return null

        return {
          ...verObj,
          pubdate: new Date(release.published_at),
          changelog: release.body
        }
      })
      .filter((release): release is ReleaseInfo => release !== null)
  } catch (error) {
    console.error('Failed to get upstream releases', error)
    return []
  }
}

async function getForkReleases(): Promise<ReleaseInfo[]> {
  try {
    const response = await fetch('https://api.github.com/repos/donkevlar/audiobookshelf-plus/releases')
    if (!response.ok) {
      throw new Error(`GitHub API responded with ${response.status}`)
    }

    const data = (await response.json()) as GitHubRelease[]

    return data
      .filter((release) => !release.draft)
      .map<ReleaseInfo | null>((release) => {
        const verObj = parseSemver(release.tag_name)
        if (!verObj) return null

        return {
          ...verObj,
          isFork: true,
          url: release.html_url || `https://github.com/donkevlar/audiobookshelf-plus/releases/tag/${release.tag_name}`,
          pubdate: new Date(release.published_at),
          changelog: release.body
        }
      })
      .filter((release): release is ReleaseInfo => release !== null)
  } catch (error) {
    console.error('Failed to get Audiobookshelf Plus releases', error)
    return []
  }
}

export async function checkForUpdate(currentVersion: string): Promise<VersionData | null> {
  if (!currentVersion || currentVersion === 'Error') {
    return null
  }

  const parsedCurrent = parseSemver(currentVersion)
  const baseVersion = String(currentVersion).split('+')[0]

  const [liveForkReleases, upstreamReleases] = await Promise.all([getForkReleases(), getUpstreamReleases()])

  // Only flag "Update" when a newer release exists on donkevlar/audiobookshelf-plus (never upstream)
  const sortedForkReleases = [...liveForkReleases].sort((a, b) => compareVersions(b, a))
  const latestFork = sortedForkReleases[0] || null
  const hasForkUpdate = Boolean(parsedCurrent && latestFork && compareVersions(latestFork, parsedCurrent) > 0)

  // Merge bundled fork changelog with any newer live releases (deduped by tag name)
  const seenNames = new Set<string>()
  const mergedForkReleases: ReleaseInfo[] = []
  for (const rel of [...forkReleases, ...sortedForkReleases]) {
    if (seenNames.has(rel.name)) continue
    seenNames.add(rel.name)
    mergedForkReleases.push({ ...rel })
  }

  const currentUpstreamRelease = upstreamReleases.find((release) => release.version.split('+')[0] === baseVersion)
  const upstreamReleasesToShow = currentUpstreamRelease
    ? upstreamReleases.filter(
        (release) =>
          release.major === currentUpstreamRelease.major &&
          release.minor === currentUpstreamRelease.minor &&
          release.total <= currentUpstreamRelease.total
      )
    : []

  return {
    hasUpdate: hasForkUpdate,
    latestVersion: latestFork ? latestFork.version : currentVersion,
    githubTagUrl: latestFork?.url || 'https://github.com/donkevlar/audiobookshelf-plus/releases',
    currentVersion,
    releasesToShow: [...mergedForkReleases, ...upstreamReleasesToShow]
  }
}
