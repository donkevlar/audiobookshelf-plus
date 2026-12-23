import type { ReleaseInfo } from './version'

export const UPSTREAM_BASE = {
  version: '3.0.0',
  commit: '6ab988ea',
  url: 'https://github.com/advplyr/audiobookshelf/commit/6ab988ea'
}

export const forkReleases: ReleaseInfo[] = [
  {
    name: 'v3.0.0+absplus.8',
    version: '3.0.0+absplus.8',
    total: 30000,
    major: 3,
    minor: 0,
    patch: 0,
    preRelease: null,
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-23T18:15:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/releases/tag/v3.0.0+absplus.8',
    changelog: `### Fixed
- **EPUB3 Read-Along Auto-Page-Turn:** Fixed \`Auto-Follow Text\` failing to turn pages within a chapter when spoken text advances onto the next page (uses Foliate paginator's exact scroll window and \`scrollToAnchor()\`), and snaps immediately when resuming or re-enabling Auto-Follow.`
  },
  {
    name: 'v3.0.0+absplus.7',
    version: '3.0.0+absplus.7',
    total: 30000,
    major: 3,
    minor: 0,
    patch: 0,
    preRelease: null,
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-23T17:45:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/releases/tag/v3.0.0+absplus.7',
    changelog: `### Fixed
- **Branded Browser Tab Titles & Login Header:** Browser tabs now show the custom server name (\`Login - <Server Name>\`, \`<Page> - <Server Name>\`) and default to \`Login - abs-plus\` instead of \`Login - abs\`. The login page top-left header also displays your custom server title and logo.`
  },
  {
    name: 'v3.0.0+absplus.6',
    version: '3.0.0+absplus.6',
    total: 30000,
    major: 3,
    minor: 0,
    patch: 0,
    preRelease: null,
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-23T05:10:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/releases/tag/v3.0.0+absplus.6',
    changelog: `### Fixed
- **Read-Along Filter & Library Ratings:** Fixed the **Read-Along** library filter (\`read-along\`), added My/Server/Audible rating filters and Audible/Server rating sorts, and fixed collapsed-series SQLite alias crashes on rating filters.
- **Personal Theme & Home Customizer:** Fixed \`PATCH /api/me/branding\` payload keys so personal color themes save cleanly, added \`Read-Along Only\` and sort controls to custom filter shelves, and included \`read-along-books\` in default shelves.
- **Parental Controls, Kid Profiles & Profile PINs:** Fixed \`UserAccountModal\` saving nested \`parentalControls.enabled\` / \`isKidProfile\` + admin PIN & lock controls, fixed \`SwitchProfileModal\` Kid Profile detection, and fixed \`AccountProfilePin\` "Remove PIN" (\`clearPin: true\`).
- **EPUB3 Modals & Read-Along Sessions:** Restored the "Currently Linked" banner & **Unlink** button in \`Epub3LinkModal\`, added status tabs + Unlink + Suggested Matches quick-link to \`Epub3SyncModal\`, and fixed Read-Along session UUIDs & \`epub3-read-along\` stats tracking.
- **Reviews, Ratings, Smart Collections & Notifications:** Fixed \`AudibleReviewsModal\` review fields, \`ItemRatingsBar\` lazy Audible fetch & visibility, \`SmartCollectionBuilderModal\` Exclude Explicit label + Sync Mode + \`CollectionCard\` Smart badge, and Discord notification embed/cover controls & test URLs.`
  },
  {
    name: 'v3.0.0+absplus.5',
    version: '3.0.0+absplus.5',
    total: 30000,
    major: 3,
    minor: 0,
    patch: 0,
    preRelease: null,
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-23T04:35:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/releases/tag/v3.0.0+absplus.5',
    changelog: `### Fixed
- **Update Check & Sidebar Version Wrapping:** The **Update** badge now checks \`donkevlar/audiobookshelf-plus\` releases only (never upstream \`advplyr/audiobookshelf\`), and the sidebar version wraps cleanly onto two lines (\`v3.0.0\` / \`+absplus.5\`) so it never clips.`
  },
  {
    name: 'v3.0.0+absplus.4',
    version: '3.0.0+absplus.4',
    total: 30000,
    major: 3,
    minor: 0,
    patch: 0,
    preRelease: null,
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-23T04:15:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/releases/tag/v3.0.0+absplus.4',
    changelog: `### Added
- **Read-Along Highlight Color & Settings:** Added Highlight Color swatches (\`Yellow\`, \`Blue\`, \`Green\`, \`Orange\`, \`Underline\`), Highlight Spoken Text toggle, Chapter Track toggle, and customizable Speed Presets in E-Reader Settings.

### Fixed
- **Chapter-Change Highlight Reliability:** Re-applies pending spoken-text highlights on chapter iframe load, prunes detached chapter DOMs, resolves SMIL hrefs against spine sections, and syncs TOC chapter clicks with audio.
- **Audio Source Switching & Progress Sync:** Wired \`Audiobook Audio\` mode to the global player, fixed cumulative Read-Along session & progress reporting, and added scrubber preview/commit + \`Space\` play/pause hotkey.`
  },
  {
    name: 'v3.0.0+absplus.3',
    version: '3.0.0+absplus.3',
    total: 30000,
    major: 3,
    minor: 0,
    patch: 0,
    preRelease: null,
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-22T21:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/releases/tag/v3.0.0+absplus.3',
    changelog: `### Added & Improved
- **EPUB3 Read-Along Transport Bar Parity:** Restored Previous/Next Sentence cues, Chapter-scoped timeline with chapter picker popover, Speed popover with \`-0.05\` / \`+0.05\` fine controls, **Highlight** toggle, **Auto-Follow Text** toggle, and **EPUB3 Audio / Audiobook Audio** source switcher.`
  },
  {
    name: 'v3.0.0+absplus.2',
    version: '3.0.0+absplus.2',
    total: 30000,
    major: 3,
    minor: 0,
    patch: 0,
    preRelease: null,
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-22T20:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/releases/tag/v3.0.0+absplus.2',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v3.0.0\` (last merged commit [\`6ab988ea\`](https://github.com/advplyr/audiobookshelf/commit/6ab988ea))

### Added & Fixed
- **Bundled Audiobookshelf Plus React Web Client (\`client-react/\`):** Vendored the full custom React/Next.js web client directly into the repository so Docker & GitHub Actions (GHCR) releases always ship with all Audiobookshelf Plus UI features and custom icons built in.
- **In-App Fork Changelog:** Fixed \`VersionFooter\` / \`ChangelogModal\` to strip \`+absplus.*\` build metadata when matching upstream releases and display Audiobookshelf Plus release notes alongside upstream releases.`
  },
  {
    name: 'v3.0.0+absplus.1',
    version: '3.0.0+absplus.1',
    total: 30000,
    major: 3,
    minor: 0,
    patch: 0,
    preRelease: null,
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-22T18:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/releases/tag/v3.0.0+absplus.1',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v3.0.0\` (last merged commit [\`6ab988ea\`](https://github.com/advplyr/audiobookshelf/commit/6ab988ea))

### Added & Ported to v3 React Client
- **Full v3.0.0 React/Next.js Web Client Port:** Ported all 8 Audiobookshelf Plus UI modules onto the new Next.js/React web client:
  - **Branding & Per-User Color Themes:** 12 curated presets, custom hex palettes, custom icon uploader, and per-user theme overrides.
  - **EPUB3 Read-Along (SMIL 3.0):** Foliate-js Read-Along mode with spoken-text highlighting, embedded HTTP 206 audio streaming, click-to-seek, sync offset controls, top-left \`Read-Along\` cover badges, \`Read-Along\` library filter, and EPUB3 link/sync modals.
  - **Library Home Customizer:** Built-in, collection, all-collections, and dynamic filter shelves with per-user & library-default layouts.
  - **Multi-Profile Switching, Parental Controls & PINs:** Browser profile switcher with PIN unlock, Kid Profiles, and Parental Controls editor.
  - **Audible, Personal & Server Ratings:** 5-star interactive ratings, Audible reviews modal, cover rating pills, and library rating sync.
  - **Smart Collections Builder:** Live preview, Kid-Friendly preset, and auto-sync on scan.
  - **Rich Discord & Webhook Notifications:** Delivery type selector, public server URL for v3 item links, and card badges.`
  },
  {
    name: 'v2.39.0+absplus.6',
    version: '2.39.0+absplus.6',
    total: 23900,
    major: 2,
    minor: 39,
    patch: 0,
    preRelease: null,
    isFork: true,
    upstreamBase: 'v2.39.0 (113bf039)',
    pubdate: new Date('2026-12-21T05:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fixed
- **Kid & Restricted Profile Content Loading:** Fixed Sequelize v6 literal-array crashes and \`book\` vs \`books\` SQL alias errors across personalized shelves, collapsed-series Library grids, Series, Search, and Podcast endpoints.
- **Parental Controls & Cache Reliability:** Always enforce explicit-content blocking on Kid Profiles, stop \`ApiCacheManager\` from caching 500 error responses, and refresh Smart Collection membership caches after commit.`
  },
  {
    name: 'v2.39.0+absplus.5',
    version: '2.39.0+absplus.5',
    total: 23900,
    major: 2,
    minor: 39,
    patch: 0,
    preRelease: null,
    isFork: true,
    upstreamBase: 'v2.39.0 (113bf039)',
    pubdate: new Date('2026-12-17T04:25:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Added
- **Read-Along Cover Badge:** Added a top-left **Read-Along** badge on book covers for items with EPUB3 Read-Along support.`
  },
  {
    name: 'v2.39.0+absplus.4',
    version: '2.39.0+absplus.4',
    total: 23900,
    major: 2,
    minor: 39,
    patch: 0,
    preRelease: null,
    isFork: true,
    upstreamBase: 'v2.39.0 (113bf039)',
    pubdate: new Date('2026-12-16T16:40:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Added
- **Co-located \`readalong/\` Subfolder Support:** Automatically detects, watches, and links valid EPUB3 Read-Along files inside a \`readalong/\` subfolder of any audiobook directory — even in **Audiobooks Only** libraries.

### Improved
- **EPUB3 Auto-Matching & OPF Identifiers:** Parses EPUB 3 \`audible:\`, \`asin:\`, and \`urn:isbn:\` identifiers and improves title/author matching without false-matching sequels.`
  }
]
